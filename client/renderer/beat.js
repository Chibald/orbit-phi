// Turns a sound spectrum into what the visuals move to: levels, beats, tempo, bars, build-ups and drops.
// Separate from the DOM so it can be tested. Nothing is allocated per frame.
(function (root) {
  const SLOT_MS = 20; // the onset history is sampled at 50 slots a second
  const SLOTS = 400; // eight seconds
  const MIN_LAG = 17, MAX_LAG = 46; // 176 down to 65 beats a minute
  const MIN_BEAT_MS = 280;
  const DROP_COOLDOWN_MS = 8000;
  const SILENCE = 0.02;
  // The loud parts are remembered for about this long, with a floor so hiss never counts as loud.
  const LOUD_SECONDS = 40;
  const LOUD_FLOOR = 0.06;
  const SIMULATION_BPM = 124;
  const SIMULATION_BEATS = 64; // 48 beats of groove, then 16 of breakdown and build-up

  const follow = (value, target, dt, seconds) => value + (target - value) * Math.min(1, dt / seconds);

  function bandAverage(spectrum, from, to, binHz) {
    const first = Math.max(1, Math.round(from / binHz));
    const last = Math.min(spectrum.length - 1, Math.max(first, Math.round(to / binHz)));
    let sum = 0;
    for (let i = first; i <= last; i++) sum += spectrum[i];
    return sum / ((last - first + 1) * 255);
  }

  // The spectrum is in decibels, where soft noise looks almost as big as a kick drum.
  // Raising it to a power brings out how much low end there really is.
  function lowWeight(spectrum, binHz) {
    const last = Math.min(spectrum.length - 1, Math.max(2, Math.round(160 / binHz)));
    let sum = 0;
    for (let i = 1; i <= last; i++) {
      const value = spectrum[i] / 255;
      sum += value * value * value * value;
    }
    return sum / last;
  }

  function createBeatDetector() {
    const state = {
      bass: 0, mid: 0, high: 0, energy: 0, // 0..1, relative to how loud it has been lately
      power: 0, // 0..1, how much low end there is compared with the loud parts: low in quiet passages
      isBeat: false, isDrop: false, isQuiet: true,
      kick: 0, // how hard a kick landed in this frame, 0..1
      tempo: 120, confidence: 0, phase: 0, beatCount: 0, build: 0
    };

    const onsets = new Float32Array(SLOTS), smooth = new Float32Array(SLOTS);
    const scores = new Float32Array(MAX_LAG * 2 + 2);
    const previous = new Float32Array(32);
    let head = 0, slotTime, lastTime, lastTempoCheck = 0, lastBeat = -10000, lastOnset = -10000, lastDrop = -10000;
    let fluxMean = 0, fluxDeviation = 0, peak = 0.35, position = 0, offBeats = 0, candidate = 0;
    let lowFast = 0, lowReference = 0, highSlow = 0, breakSeconds = 0, loudest = LOUD_FLOOR;

    // The tempo is the lag at which the onset history looks most like itself.
    function estimateTempo() {
      let mean = 0;
      for (let i = 0; i < SLOTS; i++) {
        const at = head + 1 + i; // oldest first
        smooth[i] = onsets[at % SLOTS] + 0.5 * (onsets[(at + SLOTS - 1) % SLOTS] + onsets[(at + 1) % SLOTS]);
        mean += smooth[i];
      }
      mean /= SLOTS;
      let power = 0;
      for (let i = 0; i < SLOTS; i++) { smooth[i] -= mean; power += smooth[i] * smooth[i]; }
      power /= SLOTS;
      if (power < 1e-6) { state.confidence = 0; return; }

      for (let lag = MIN_LAG - 1; lag <= MAX_LAG * 2 + 1; lag++) {
        let sum = 0;
        for (let i = lag; i < SLOTS; i++) sum += smooth[i] * smooth[i - lag];
        scores[lag] = sum / ((SLOTS - lag) * power);
      }
      let best = 0, bestScore = 0;
      for (let lag = MIN_LAG; lag <= MAX_LAG; lag++) {
        const octaves = Math.log2(3000 / lag / 120);
        // Prefer tempos people dance to, and count the double lag as support.
        const double = Math.max(scores[lag * 2 - 1], scores[lag * 2], scores[lag * 2 + 1]);
        const score = (scores[lag] + 0.5 * double) * Math.exp(-0.9 * octaves * octaves);
        if (score > bestScore) { bestScore = score; best = lag; }
      }
      if (!best) { state.confidence = 0; return; }
      state.confidence = Math.max(0, Math.min(1, scores[best]));

      // The peak around twice the lag gives a finer estimate than the lag itself.
      let wide = best * 2;
      for (let lag = best * 2 - 1; lag <= best * 2 + 1; lag++) if (scores[lag] > scores[wide]) wide = lag;
      const left = scores[wide - 1], mid = scores[wide], right = scores[wide + 1] || 0;
      const curve = left - 2 * mid + right;
      const shift = curve < 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (left - right) / curve)) : 0;
      const tempo = 6000 / (wide + shift);

      if (Math.abs(tempo - state.tempo) < state.tempo * 0.05) state.tempo += (tempo - state.tempo) * 0.3;
      else if (Math.abs(tempo - candidate) < tempo * 0.05) state.tempo = tempo; // seen twice: a new tempo
      candidate = tempo;
    }

    function recordOnset(time, value) {
      if (slotTime === undefined || time - slotTime > SLOTS * SLOT_MS) { onsets.fill(0); slotTime = time; }
      while (time - slotTime >= SLOT_MS) {
        slotTime += SLOT_MS;
        head = (head + 1) % SLOTS;
        onsets[head] = 0;
      }
      if (value > onsets[head]) onsets[head] = value;
    }

    function beat(time) {
      if (time - lastBeat < MIN_BEAT_MS) return;
      lastBeat = time;
      state.isBeat = true;
      state.beatCount++;
    }

    // spectrum: byte values as from AnalyserNode.getByteFrequencyData; binHz: width of one value.
    function update(spectrum, time, binHz, isPlaying = true) {
      const dt = lastTime === undefined ? 1 / 60 : Math.min(0.1, Math.max(0, (time - lastTime) / 1000));
      lastTime = time;
      state.isBeat = false;
      state.isDrop = false;
      state.kick = 0;

      const low = bandAverage(spectrum, 30, 180, binHz);
      const mid = bandAverage(spectrum, 250, 2000, binHz);
      const high = bandAverage(spectrum, 4000, 12000, binHz);
      const energy = (low + mid + high) / 3;
      state.isQuiet = !isPlaying || energy < SILENCE;

      peak = Math.max(0.25, Math.max(low, mid, high), peak - dt * 0.04);
      state.bass = isPlaying ? Math.min(1, low / peak) : 0;
      state.mid = isPlaying ? Math.min(1, mid / peak) : 0;
      state.high = isPlaying ? Math.min(1, high / peak) : 0;
      state.energy = follow(state.energy, isPlaying ? Math.min(1, energy / peak) : 0, dt, 0.25);

      // Onset: how much the low end rose since the previous frame.
      let flux = 0, count = 0;
      const last = Math.min(previous.length - 1, spectrum.length - 1, Math.max(2, Math.round(180 / binHz)));
      for (let i = 1; i <= last; i++) {
        const value = spectrum[i] / 255;
        flux += Math.max(0, value - previous[i]);
        previous[i] = value;
        count++;
      }
      flux /= count;
      const isOnset = !state.isQuiet && low > 0.1 && time - lastOnset > MIN_BEAT_MS
        && flux > fluxMean + Math.max(0.03, fluxDeviation * 1.6);
      recordOnset(time, state.isQuiet ? 0 : flux);
      if (isOnset) state.kick = Math.min(1, flux / (fluxMean + 3 * fluxDeviation + 0.02));
      const excess = flux - fluxMean;
      fluxMean = follow(fluxMean, flux, dt, 1);
      fluxDeviation = follow(fluxDeviation, Math.abs(excess), dt, 1.5);

      if (time - lastTempoCheck > 500) {
        lastTempoCheck = time;
        estimateTempo();
      }

      // A clock at the estimated tempo, nudged towards the onsets, so beats keep coming between hits.
      const isLocked = state.confidence > 0.25 && !state.isQuiet && time - lastOnset < 2500;
      const before = Math.floor(position);
      position += dt * state.tempo / 60;
      if (isOnset) {
        lastOnset = time;
        const error = position - Math.round(position);
        if (Math.abs(error) < 0.22) {
          position -= error * 0.4;
          offBeats = 0;
        } else if (++offBeats > 3) {
          position = Math.round(position);
          offBeats = 0;
          if (isLocked) beat(time);
        }
        if (!isLocked) { position = Math.round(position); beat(time); }
      }
      if (isLocked && Math.floor(position) > before) beat(time);
      state.phase = position - Math.floor(position);

      // A breakdown is music without its low end; the drop is the low end coming back.
      lowFast = follow(lowFast, lowWeight(spectrum, binHz), dt, 0.35);
      highSlow = follow(highSlow, high, dt, 3);
      loudest = Math.max(LOUD_FLOOR, lowFast, loudest * Math.exp(-dt / LOUD_SECONDS));
      state.power = state.isQuiet ? 0 : lowFast / loudest;
      // Once in a breakdown, only a real hit (or a clearly louder low end) ends it: a swelling riser does not.
      const isReturning = lowFast > lowReference * 0.75 && (time - lastOnset < 200 || lowFast > lowReference * 1.1);
      const isBreak = !state.isQuiet && lowReference > 0.02 && (breakSeconds > 0 ? !isReturning : lowFast < lowReference * 0.6);
      if (isBreak) {
        breakSeconds += dt;
        if (breakSeconds > 16) lowReference = follow(lowReference, lowFast, dt, 4); // simply a quiet song
      } else {
        if (!state.isQuiet && breakSeconds > 2 && time - lastDrop > DROP_COOLDOWN_MS) {
          lastDrop = time;
          state.isDrop = true;
          state.beatCount = 0; // bars are counted from the drop
          position = 0;
        }
        breakSeconds = 0;
        if (!state.isQuiet) lowReference = follow(lowReference, lowFast, dt, 3);
      }
      const rising = Math.max(0, Math.min(1, (high - highSlow) * 4));
      const build = isBreak ? Math.min(1, Math.max(0, breakSeconds - 0.5) / 6 + rising * 0.3) : 0;
      state.build = follow(state.build, build, dt, state.isDrop ? 0.001 : 0.4);
      return state;
    }

    return { state, update };
  }

  const noise = (x) => {
    const value = Math.sin(x * 12.9898) * 43758.5453;
    return value - Math.floor(value);
  };

  // A made-up song for when there is no audio: a groove, a build-up and a drop, over and over.
  function fillSimulation(spectrum, time, binHz, isPlaying = true) {
    const beats = (time / 60000) * SIMULATION_BPM;
    const inBeat = beats - Math.floor(beats);
    const inSong = beats % SIMULATION_BEATS;
    const isBuild = inSong >= 48;
    const rise = isBuild ? (inSong - 48) / 16 : 0;
    const kick = isBuild ? 0 : Math.exp(-inBeat * 7);
    const roll = isBuild ? Math.exp(-((beats * (rise < 0.5 ? 1 : rise < 0.75 ? 2 : 4)) % 1) * 5) : 0;
    const snare = !isBuild && Math.floor(beats) % 2 ? Math.exp(-inBeat * 9) : 0;
    const hat = Math.exp(-((beats + 0.5) % 1) * 12);
    for (let i = 0; i < spectrum.length; i++) {
      const hz = i * binHz;
      const flicker = 0.75 + 0.25 * Math.sin(i * 1.7 + time / 230) * Math.sin(i * 0.61 - time / 410);
      let value;
      if (!isPlaying) value = 0.004;
      else if (hz < 200) value = isBuild ? 0.14 * flicker : 0.22 * flicker + 0.68 * kick;
      else if (hz < 2500) value = (0.3 + 0.12 * Math.sin(beats * 0.4 + i * 0.3)) * flicker + 0.3 * snare + 0.35 * roll * rise;
      else value = (0.1 + 0.4 * rise) * flicker + 0.3 * hat * (0.6 + 0.4 * noise(i)) + 0.25 * roll;
      spectrum[i] = Math.min(255, value * 255);
    }
  }

  // A capture can deliver nothing but zeros, for instance without permission on a Mac.
  // Tells whether that has lasted so long, while music should be playing, that the simulation is better.
  function createSilenceWatch(limitMs = 3000) {
    let since = null;
    return (spectrum, time, isPlaying) => {
      if (!isPlaying || spectrum.some((value) => value > 0)) since = null;
      else if (since === null) since = time;
      return since !== null && time - since >= limitMs;
    };
  }

  const api = { createBeatDetector, createSilenceWatch, fillSimulation, SIMULATION_BPM, SIMULATION_BEATS };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.beat = api;
})(typeof window === 'object' ? window : this);
