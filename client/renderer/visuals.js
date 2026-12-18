// Tunnels and lasers in five moods that move to the sound. This file listens and choreographs;
// visuals-gl.js (or visuals-2d.js without WebGL) does the drawing beat.js finds the beat
// and drum-hits.js hears the kick and the snare.
(function () {
  const TAU = Math.PI * 2;
  const RADIANS = Math.PI / 180;
  const BEAMS = 8;
  const FFT_SIZE = 1024;
  const SIMULATED_BIN_HZ = 48000 / FFT_SIZE;
  const FADE_SECONDS = 1;
  const MIN_FRAME_MS = 15; // faster screens do not need more than 60 frames a second; 30 is chosen in the settings
  const MIN_FLASH_MS = 340; // never more than three brightness pulses a second
  const MIN_PUNCH_MS = 160; // the punch moves things, so it may follow a fast beat
  const MIN_SNARE_MS = 340; // the snare brightens, so it follows the same limit as a flash
  const TRAVEL_WRAP = 960; // every pattern repeats within this distance
  const TIME_WRAP = 200 * Math.PI; // and within this many seconds
  const MIN_QUALITY = 0.5;
  const EMBER = [0.918, 0.298, 0.212];

  // Per mood: how fast the tunnel flies, how hard a beat pushes it, how fast it turns, and its lasers.
  // Laser group: x, y, angle, count, degrees between them, sweep degrees, beats per sweep, light, tone (0 ember, 1 ink), width.
  const MOODS = {
    wave: { speed: 0.25, kick: 2, spin: 0.05, step: 0, lasers: [
      [-20, 740, -50, 2, 20, 15, 16, 0.45, 0, 2.2], [1300, 740, -130, 2, 20, 15, 16, 0.45, 0, 2.2], [640, -40, 90, 2, 76, 24, 32, 0.2, 1, 2]] },
    pulse: { speed: 0.4, kick: 4.5, spin: 0.1, step: 0, lasers: [
      [640, 770, -90, 4, 33, 22, 8, 0.62, 0, 2.4], [-20, -20, 34, 2, 13, 20, 8, 0.48, 1, 1.5], [1300, -20, 146, 2, 13, 20, 8, 0.48, 1, 1.5]] },
    spark: { speed: 0.9, kick: 5, spin: 0.22, step: 0, lasers: [
      [-20, 740, -40, 2, 14, 32, 4, 0.65, 0, 1.3], [1300, 740, -140, 2, 14, 32, 4, 0.65, 0, 1.3],
      [-20, -20, 36, 2, 20, 28, 6, 0.5, 1, 1], [1300, -20, 144, 2, 20, 28, 6, 0.5, 1, 1]] },
    mist: { speed: 0.1, kick: 0.5, spin: 0.02, step: 0, lasers: [
      [200, -60, 78, 1, 0, 16, 32, 0.24, 1, 24], [760, -60, 96, 1, 0, 22, 48, 0.26, 0, 34], [1220, -60, 108, 1, 0, 16, 40, 0.2, 1, 24]] },
    block: { speed: 0.2, kick: 3.5, spin: 0.04, step: 3, lasers: [
      [110, 770, -90, 2, 13, 24, 8, 0.45, 0, 7], [640, 770, -90, 2, 66, 18, 8, 0.3, 1, 4], [1170, 770, -90, 2, 13, 24, 8, 0.45, 0, 7]] }
  };
  const MOOD_NAMES = Object.keys(MOODS);
  // What changes on every new bar.
  const FAN_PATTERNS = [1, 0.35, 1.6, 0.7];

  // All per-frame state is allocated once, because the screen runs for hours.
  const states = {};
  for (const name of MOOD_NAMES) {
    const count = MOODS[name].lasers.reduce((sum, group) => sum + group[3], 0);
    if (count > BEAMS) throw new Error(`too many lasers in ${name}`);
    states[name] = {
      weight: name === 'wave' ? 1 : 0, travel: 0, spin: 0,
      angles: new Float32Array(BEAMS).fill(-Math.PI / 2),
      beams: { rays: new Float32Array(BEAMS * 4), styles: new Float32Array(BEAMS * 4) }
    };
  }
  const frame = { x: 300, y: 330, scale: 1, focus: 0, time: 0, travel: 0, spin: 0, warp: 0, bass: 0, mid: 0, high: 0, energy: 0, flash: 0, punch: 0, snare: 0, build: 0, rim: 1, shock: 10, dim: 0.55, color: [...EMBER] };
  let clipColor = null; // from the clip, for the ambilight setting
  const target = { x: 300, y: 330, scale: 1, focus: 0 };
  const EASED = Object.keys(target);
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  let canvas = document.getElementById('visuals');
  let renderer = window.createGlRenderer(canvas);
  if (!renderer) {
    // A canvas that has had a WebGL context cannot be drawn on in 2D, so take a fresh one.
    const fresh = canvas.cloneNode();
    canvas.replaceWith(fresh);
    canvas = fresh;
    renderer = window.create2dRenderer(canvas);
  }

  // The spectrum ring has its own canvas, so it stays sharp however few pixels the tunnels get.
  const ringCanvas = document.getElementById('ring');
  const ringContext = ringCanvas.getContext('2d');
  const RING_POINTS = 96, RING_BANDS = 48;
  const ringLevels = window.spectrumRing.createLevels(RING_BANDS);
  const ringShape = window.spectrumRing.createLayout(RING_POINTS);
  let ringOptions = window.visualSettings.VISUAL_DEFAULTS.ring;
  const RING_SHOWN_MS = 12000, RING_REST_MS = 25000;
  let ringShownUntil = 0, isTextShown = false, sceneQuiet = 1;
  let ringSpin = 0, ringAlpha = 0, ringScale = 1, isRingDrawn = false;

  // The scenes next to the tunnel have their own canvas, like the ring.
  const sceneCanvas = document.getElementById('scene');
  const sceneContext = sceneCanvas.getContext('2d');
  const sceneLevels = window.spectrumRing.createLevels(48);
  const scenePainter = window.scenes.createScenes();
  const rotation = window.sceneRotation.createRotation(window.scenes.SCENE_NAMES);
  const sceneWeight = Object.fromEntries(window.scenes.SCENE_NAMES.map((name) => [name, 0]));
  const sceneInput = { time: 0, dt: 0, levels: sceneLevels.levels, wave: null, bass: 0, punch: 0, flash: 0, snare: 0, high: 0, energy: 0, x: 300, y: 330, scale: 1, color: null };
  let sceneOptions = window.visualSettings.VISUAL_DEFAULTS.scene;
  let isSplash = true, isSceneDrawn = false;

  let analyser, drumAnalyser, stream, context, binHz = SIMULATED_BIN_HZ;
  let options = window.visualSettings.VISUAL_DEFAULTS.orbit;
  let auto = window.visualSettings.VISUAL_DEFAULTS.auto;
  const alternator = window.visualAlternator.createAlternator();
  const SOLO_BOOST = 1.7; // on its own MilkDrop may be brighter than as a background
  const MIX_SECONDS = 1.5;
  let mix = 0; // automatic mode: 0 shows orbit, 1 shows MilkDrop
  let isNewTrack = false, hasDrop = false;
  let isClipShown = false, beside = 0; // beside: 0..1, how far the orbit visualiser has come back next to a clip
  const samples = new Uint8Array(FFT_SIZE);
  let hasSound = false;
  // The sound of the last half second, so the picture can wait for speakers that play later than the computer.
  const DELAY_SLOTS = 48;
  const delayLine = Array.from({ length: DELAY_SLOTS }, () => ({ time: 0, spectrum: new Uint8Array(FFT_SIZE / 2), drums: new Uint8Array(FFT_SIZE / 2), wave: new Uint8Array(FFT_SIZE) }));
  let delayHead = 0, delayFilled = 0, delayMs = 0;
  let data = new Uint8Array(FFT_SIZE / 2);
  const drumData = new Uint8Array(FFT_SIZE / 2);
  let drums = window.drumHits.createDrumDetector();
  let lastSnare = -1000, kickCount = 0, snareCount = 0;
  let detector = window.beat.createBeatDetector();
  let isSilent = window.beat.createSilenceWatch();
  let mood = 'wave', isPlaying = true, isListening = false;
  let lastTime = 0, beatClock = 0, surge = 0, lastFlash = -1000, lastPunch = -1000, flashAge = 10;
  let power = 0; // 0 in a quiet passage, 1 when the bass is fully there
  let view = { x0: 0, y0: 0, w: 1280, h: 720 }; // the part of the stage that is drawn: all of it, or the whole window
  let pixelScale = 1, quality = 1, slowFrames = 0, frameCount = 0, lastQualityChange = 0;
  let workMs = 0, intervalMs = 1000 / 60;
  let performance_ = { resolution: 100, fps: '60', adapt: true }, minFrameMs = MIN_FRAME_MS;

  // source: 'auto' (Windows and macOS: system audio), 'mic' or 'fake'. Resolves to what is actually used.
  async function listen(source, given) {
    stream?.getTracks().forEach((track) => track.stop());
    await context?.close();
    analyser = drumAnalyser = stream = context = undefined;
    drums = window.drumHits.createDrumDetector();
    detector = window.beat.createBeatDetector();
    isSilent = window.beat.createSilenceWatch();
    data = new Uint8Array(FFT_SIZE / 2);
    binHz = SIMULATED_BIN_HZ;
    isListening = true;
    delayFilled = 0;
    try {
      if (source === 'auto' && ['win32', 'darwin'].includes(window.orbit.platform)) {
        stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
        stream.getVideoTracks().forEach((track) => track.stop()); // only the sound is used
      } else if (source === 'stream') {
        stream = given; // for measuring: a made-up sound instead of the computer's
      } else if (source === 'mic') {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      }
      if (!stream?.getAudioTracks().length) return 'fake';
      context = new AudioContext();
      analyser = context.createAnalyser();
      analyser.fftSize = FFT_SIZE;
      analyser.smoothingTimeConstant = 0.5;
      const input = context.createMediaStreamSource(stream);
      input.connect(analyser);
      // Drum hits are sharp, so they are heard without smoothing and without loud music hitting the ceiling.
      drumAnalyser = context.createAnalyser();
      drumAnalyser.fftSize = FFT_SIZE;
      drumAnalyser.smoothingTimeConstant = 0;
      drumAnalyser.maxDecibels = -10;
      input.connect(drumAnalyser);
      binHz = context.sampleRate / FFT_SIZE;
      return source === 'mic' ? 'mic' : 'loopback';
    } catch (error) {
      console.warn('No audio for the visuals:', error.message);
      return 'fake';
    }
  }

  function choreographLasers(name, dt, isReduced) {
    const { lasers, step } = MOODS[name];
    const { angles, beams } = states[name];
    const bar = Math.floor(detector.state.beatCount / 4);
    const opening = 1 + Math.exp(-frame.shock * 2);
    const fanScale = isReduced ? 1 : FAN_PATTERNS[bar % FAN_PATTERNS.length] * (1 - 0.8 * frame.build) * opening;
    const direction = Math.floor(bar / 2) % 2 ? -1 : 1;
    const loudness = (isReduced ? 0.45 : (0.4 + 0.6 * frame.energy) * (1 + 0.3 * frame.flash + 0.35 * frame.build)) * 1.3 * options.lasers / 100;
    let index = 0;
    for (let g = 0; g < lasers.length; g++) {
      const group = lasers[g];
      const count = group[3];
      // Groups on the right move as the mirror image of those on the left.
      const side = group[0] > 640 ? -1 : 1;
      let swing = Math.sin((beatClock / group[6]) * TAU + (group[0] === 640 ? g * 2 : 0));
      if (step) swing = Math.round(swing * step) / step; // heavy moods move in steps
      for (let n = 0; n < count; n++, index++) {
        const offset = n - (count - 1) / 2;
        const reach = isReduced ? 1 : 0.35 + 0.65 * power; // small sweeps when it is quiet
        const goal = (group[2] + offset * group[4] * fanScale + side * direction * group[5] * swing * reach) * RADIANS;
        angles[index] += (goal - angles[index]) * (isReduced ? 1 : Math.min(1, dt * 16)); // snappy
        const at = index * 4;
        beams.rays[at] = group[0];
        beams.rays[at + 1] = group[1];
        beams.rays[at + 2] = Math.cos(angles[index]);
        beams.rays[at + 3] = Math.sin(angles[index]);
        // Every other bar one half of the fan steps back.
        const gate = !isReduced && bar % 4 === 1 && n % 2 ? 0.35 : 1;
        beams.styles[at] = group[7] * loudness * gate * (1 - frame.focus);
        beams.styles[at + 1] = group[8];
        beams.styles[at + 2] = group[9];
      }
    }
  }

  // Reads the sound of this moment, or of `delayMs` ago.
  function hear(time) {
    if (!analyser) return;
    analyser.getByteFrequencyData(data);
    drumAnalyser.getByteFrequencyData(drumData);
    analyser.getByteTimeDomainData(samples);
    if (!delayMs) {
      delayFilled = 0;
      return;
    }
    const slot = delayLine[delayHead];
    slot.time = time;
    slot.spectrum.set(data);
    slot.drums.set(drumData);
    slot.wave.set(samples);
    delayHead = (delayHead + 1) % DELAY_SLOTS;
    delayFilled = Math.min(DELAY_SLOTS, delayFilled + 1);
    let pick = null;
    for (let n = 1; n <= delayFilled && !pick; n++) {
      const old = delayLine[(delayHead - n + DELAY_SLOTS) % DELAY_SLOTS];
      if (time - old.time >= delayMs) pick = old;
    }
    pick ||= delayLine[(delayHead - delayFilled + DELAY_SLOTS) % DELAY_SLOTS]; // not yet that much sound: the oldest
    data.set(pick.spectrum);
    drumData.set(pick.drums);
    samples.set(pick.wave);
  }

  // Follows the sound and moves everything that the moods share.
  function update(time, dt) {
    const isReduced = reducedMotion.matches;
    hear(time);
    hasSound = Boolean(analyser) && !isSilent(data, time, isPlaying);
    if (!hasSound) window.beat.fillSimulation(data, time, binHz, isPlaying);
    const sound = detector.update(data, time, binHz, isPlaying);
    const hits = drums.update(hasSound ? drumData : data, time, binHz, isPlaying);
    if (hits.kick) kickCount++;
    if (hits.snare) snareCount++;

    // The accent colour glides to the colour of the clip, and back to ember without one.
    const color = (options.ambilight && isClipShown && clipColor) || EMBER;
    for (let i = 0; i < 3; i++) frame.color[i] += (color[i] - frame.color[i]) * Math.min(1, dt * 2.5);
    window.milkdrop.setColor(frame.color);
    for (let i = 0; i < EASED.length; i++) frame[EASED[i]] += (target[EASED[i]] - frame[EASED[i]]) * (isReduced ? 1 : Math.min(1, dt * 5));
    const dim = !isListening ? 0.55 : !isPlaying ? 0.7 : 1;
    frame.dim += (dim * (1 - 0.3 * frame.focus) - frame.dim) * Math.min(1, dt * 3);

    // Fast up, slow down; with reduced motion everything changes gently.
    const up = Math.min(1, dt * (isReduced ? 1 : 30)), down = Math.min(1, dt * (isReduced ? 1 : 7));
    frame.bass += (sound.bass - frame.bass) * (sound.bass > frame.bass ? up : down);
    frame.mid += (sound.mid - frame.mid) * (sound.mid > frame.mid ? up : down);
    frame.high += (sound.high - frame.high) * (sound.high > frame.high ? up : down);
    frame.energy += (sound.energy - frame.energy) * down;
    const wanted = Math.min(1, Math.max(0, (sound.power - 0.2) / 0.6));
    power += (wanted - power) * Math.min(1, dt * (wanted > power ? 12 : 2.5));

    if (isReduced) {
      frame.flash = frame.punch = frame.snare = frame.build = frame.warp = surge = 0;
      frame.shock = 10;
      return;
    }
    frame.build = sound.build;
    frame.shock = sound.isDrop && frame.focus < 0.5 ? 0 : Math.min(10, frame.shock + dt);
    if (sound.isDrop) beatClock = 0;
    hasDrop = sound.isDrop;
    surge *= Math.exp(-dt * 6);
    // The kick drum leads. A beat of the clock alone only nudges, and only while no kicks come.
    frame.punch *= Math.exp(-dt * 7);
    if (hits.kick && time - lastPunch >= MIN_PUNCH_MS) {
      lastPunch = time;
      const hit = (0.55 + 0.45 * hits.kick) * (0.35 + 0.65 * power);
      frame.punch = Math.max(frame.punch, hit);
      surge = Math.max(surge, power);
    } else if (sound.isBeat && time - lastPunch > 700) {
      frame.punch = Math.max(frame.punch, 0.25 * power);
      surge = Math.max(surge, 0.3 * power);
    }
    // The snare has its own picture: a white blade across the middle and whiter lasers.
    frame.snare *= Math.exp(-dt * 9);
    if (hits.snare && time - lastSnare >= MIN_SNARE_MS) {
      lastSnare = time;
      frame.snare = (0.6 + 0.4 * hits.snare) * options.flashes / 100;
    }
    flashAge += dt;
    // The flash follows the kick that is heard; the clock only takes over while no kicks come.
    if ((hits.kick || (sound.isBeat && time - lastPunch > 700)) && time - lastFlash >= MIN_FLASH_MS) {
      lastFlash = time;
      flashAge = 0;
    }
    frame.flash = Math.min(1, flashAge / 0.025) * Math.exp(-Math.max(0, flashAge - 0.025) * 6) * options.flashes / 100 * power;
    frame.time = (frame.time + dt) % TIME_WRAP;
    if (!sound.isQuiet) {
      beatClock = (beatClock + dt * sound.tempo / 60) % 960;
      const off = sound.phase - (beatClock % 1); // pull towards the beat that is heard
      beatClock = (beatClock + (off - Math.round(off)) * Math.min(1, dt * 4) + 960) % 960;
    }
  }

  function moveTunnel(name, dt) {
    const { speed, kick, spin } = MOODS[name];
    const state = states[name];
    const calm = 1 - 0.75 * frame.focus;
    const drive = (1.6 * speed * (0.35 + frame.energy) * (0.3 + 0.7 * power) + kick * 2.8 * surge * (0.4 + 0.6 * frame.bass) + 1.6 * frame.build + 5 * Math.exp(-frame.shock * 2.5)) * calm;
    const movement = options.movement / 100;
    state.travel = (state.travel + dt * drive * movement) % TRAVEL_WRAP;
    state.spin = (state.spin + dt * 1.6 * spin * (0.35 + 0.65 * power + 3 * frame.build) * calm * movement) % TAU;
    frame.travel = state.travel;
    frame.spin = state.spin;
    frame.warp = Math.min(4, drive * movement);
  }

  // Follows the sound of this moment: unsmoothed, so the ring moves with the music and not after it.
  // The ring is not there all the time: it comes with a new song and with a drop, and goes after a while.
  function isRingWanted(time) {
    if (ringOptions.presence === 'always') return true;
    if (isTextShown) return false; // not over the lyrics
    if (isNewTrack || hasDrop) {
      if (time > ringShownUntil + RING_REST_MS) ringShownUntil = time + RING_SHOWN_MS;
      else if (isNewTrack) ringShownUntil = Math.max(ringShownUntil, time + RING_SHOWN_MS);
    }
    return time < ringShownUntil;
  }

  function drawRing(time, dt, isReduced) {
    const wanted = ringOptions.enabled && !isReduced && isRingWanted(time) ? 1 : 0;
    ringAlpha += (wanted - ringAlpha) * Math.min(1, dt * 6);
    frame.rim = 1 - ringAlpha; // the ring replaces the rippling rim of the tunnel
    if (ringAlpha < 0.01) {
      if (isRingDrawn) ringContext.clearRect(0, 0, ringCanvas.width, ringCanvas.height);
      isRingDrawn = false;
      return;
    }
    isRingDrawn = true;
    ringLevels.update(hasSound ? drumData : data, binHz, dt, ringOptions.strength / 100, ringOptions.smoothing / 100);
    ringSpin = (ringSpin + dt * ringOptions.spin / 100 * 0.4) % TAU;
    const radius = window.spectrumRing.BASE_RADIUS * ringOptions.size / 100 * frame.scale;
    window.spectrumRing.layout(ringLevels.levels, { points: RING_POINTS, mirror: ringOptions.mirror, radius, spin: ringSpin }, ringShape);
    ringContext.setTransform(ringScale, 0, 0, ringScale, -view.x0 * ringScale, -view.y0 * ringScale);
    ringContext.clearRect(view.x0, view.y0, view.w, view.h);
    window.spectrumRing.draw(ringContext, ringShape, ringOptions, { x: frame.x, y: frame.y, radius, ember: frame.color, alpha: ringAlpha * frame.dim * (1 - 0.6 * frame.focus) });
  }

  // Fades the scenes in and out and draws them; what is left of the tunnel is returned.
  function drawScenes(time, dt, isReduced, layerShare) {
    // On the start screen and with reduced motion the tunnel stays, which is the picture of orbit.
    const wanted = isSplash || isReduced ? 'tunnel'
      : rotation.update(time, { choice: sceneOptions.choice, canSwitch: hasSound, isNewTrack, isDrop: hasDrop, minSeconds: sceneOptions.seconds });
    let total = 0;
    for (const name of window.scenes.SCENE_NAMES) {
      sceneWeight[name] = name === wanted ? Math.min(1, sceneWeight[name] + dt / FADE_SECONDS) : Math.max(0, sceneWeight[name] - dt / FADE_SECONDS);
      total += sceneWeight[name];
    }
    total = Math.min(1, total);
    if (total <= 0 || layerShare <= 0) {
      if (isSceneDrawn) sceneContext.clearRect(0, 0, sceneCanvas.width, sceneCanvas.height);
      isSceneDrawn = false;
      return layerShare;
    }
    isSceneDrawn = true;
    sceneLevels.update(hasSound ? drumData : data, binHz, dt, 1, 0.45);
    Object.assign(sceneInput, { time: time / 1000, dt, wave: hasSound ? samples : null, bass: frame.bass, punch: frame.punch, flash: frame.flash, snare: frame.snare, high: frame.high, energy: frame.energy, x: frame.x, y: frame.y, scale: frame.scale, color: frame.color, view });
    sceneContext.setTransform(ringScale, 0, 0, ringScale, -view.x0 * ringScale, -view.y0 * ringScale);
    sceneContext.clearRect(view.x0, view.y0, view.w, view.h);
    // Behind lyrics and a fact the scenes stay quiet, so the text can be read.
    sceneQuiet += ((isTextShown ? 0.45 : 1) - sceneQuiet) * Math.min(1, dt * 3);
    const alpha = layerShare * frame.dim * (1 - 0.6 * frame.focus) * sceneQuiet;
    for (const name of window.scenes.SCENE_NAMES) scenePainter.draw(sceneContext, name, sceneInput, sceneWeight[name] * alpha);
    return layerShare * (1 - total);
  }

  function applySize() {
    const sharpness = performance_.resolution / 100;
    ringScale = Math.min(2, pixelScale) * sharpness;
    const [width, height] = [Math.round(view.w * ringScale), Math.round(view.h * ringScale)];
    for (const canvas of [sceneCanvas, ringCanvas]) {
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
    }
    // No sharper than 720p: the picture is all soft light, and the clip needs the graphics chip too.
    const scale = Math.min(1, pixelScale) * quality * sharpness;
    renderer.setView(view);
    renderer.resize(Math.round(view.w * scale), Math.round(view.h * scale));
  }

  // When frames keep arriving late, draw fewer pixels; try again after a few minutes.
  function watchSpeed(time, interval) {
    intervalMs += (Math.min(100, interval) - intervalMs) * 0.02;
    if (interval > minFrameMs * 1.4 && interval < 100) slowFrames++; // longer gaps mean the window was hidden
    if (!performance_.adapt) { frameCount = slowFrames = 0; return; }
    if (++frameCount < 180) return;
    const isSlow = slowFrames > 45;
    frameCount = slowFrames = 0;
    if (isSlow && quality > MIN_QUALITY) quality = Math.max(MIN_QUALITY, quality - 0.15);
    else if (!isSlow && quality < 1 && time - lastQualityChange > 180000) quality = Math.min(1, quality + 0.15);
    else return;
    lastQualityChange = time;
    applySize();
  }

  function drawFrame(time) {
    requestAnimationFrame(drawFrame);
    const interval = time - lastTime;
    if (interval < minFrameMs) return;
    const dt = Math.min(0.05, interval / 1000);
    if (lastTime) watchSpeed(time, interval);
    lastTime = time;
    const started = performance.now();

    update(time, dt);
    const isReduced = reducedMotion.matches;
    // The MilkDrop layer needs real sound, and stays away with reduced motion.
    const canUseMilkdrop = hasSound && !isReduced;
    let orbitShare = options.enabled ? 1 : 0, milkdropShare = 1;
    if (auto.enabled) {
      const next = alternator.update(time, { canSwitch: canUseMilkdrop && window.milkdrop.isReady, isNewTrack, isDrop: hasDrop, minSeconds: auto.seconds });
      const step = dt / MIX_SECONDS;
      mix = next === 'milkdrop' ? Math.min(1, mix + step) : Math.max(0, mix - step);
      beside = isClipShown ? Math.min(1, beside + step) : Math.max(0, beside - step);
      // Next to a clip the orbit visualiser stays, and MilkDrop only goes behind it.
      orbitShare = 1 - mix * (1 - beside);
      milkdropShare = mix * (SOLO_BOOST - (SOLO_BOOST - 1) * beside);
    }
    orbitShare = drawScenes(time, dt, isReduced, orbitShare);
    drawRing(time, dt, isReduced);
    isNewTrack = false;
    window.milkdrop.update(time, canUseMilkdrop ? samples : null, frame.dim * (1 - 0.8 * frame.focus) * milkdropShare);
    renderer.begin();
    // The kick is scaled for drawing only: update() compares against the unscaled value.
    const punch = frame.punch;
    frame.punch = punch * options.movement / 100;
    for (let i = 0; i < MOOD_NAMES.length; i++) {
      const name = MOOD_NAMES[i];
      const state = states[name];
      const step = dt / FADE_SECONDS;
      state.weight = name === mood ? Math.min(1, state.weight + step) : Math.max(0, state.weight - step);
      if (state.weight <= 0) continue;
      moveTunnel(name, isReduced ? 0 : dt);
      choreographLasers(name, dt, isReduced);
      if (orbitShare > 0) renderer.draw(name, state.weight * orbitShare, frame, state.beams);
    }
    frame.punch = punch;
    workMs += (performance.now() - started - workMs) * 0.02;
  }

  window.visuals = {
    listen,
    // The choices of the "visuals" screen; see visual-settings.js.
    configure(settings) {
      options = settings.orbit;
      delayMs = settings.sound.delay;
      ringOptions = settings.ring;
      sceneOptions = settings.scene;
      auto = settings.auto;
      performance_ = settings.performance;
      minFrameMs = performance_.fps === '30' ? 1000 / 30 - 2 : MIN_FRAME_MS;
      if (!performance_.adapt) quality = 1;
      applySize();
      window.milkdrop.configure({ ...settings.milkdrop, enabled: settings.milkdrop.enabled || auto.enabled });
    },
    resize(pixels) {
      pixelScale = pixels;
      applySize();
    },
    // The part of the stage the layers behind the screens draw: a bit more than 1280 x 720 when it fills a wider or taller window.
    setView(next) {
      view = next;
      applySize();
    },
    // On the QR screen the tunnel moves behind the centre of the code and everything calms down.
    setFocus(isLarge) { Object.assign(target, isLarge ? { x: 884, y: 360, scale: 1.8, focus: 1 } : { x: 300, y: 330, scale: 1, focus: 0 }); },
    setPlaying(value) { isPlaying = value; },
    // On the start screen the tunnel is always the picture.
    setSplash(value) { isSplash = value; },
    // Lyrics or a fact are on screen: the ring that comes and goes stays away then.
    setTextShown(value) { isTextShown = value; },
    newTrack() { isNewTrack = true; },
    setClipShown(value) { isClipShown = value; },
    // [red, green, blue] as 0..1, or null when the clip has no colour to speak of.
    setClipColor(value) { clipColor = value; },
    // 'wave', 'pulse', 'spark', 'mist' or 'block'; anything else becomes 'wave'.
    setMood(name) { mood = MOOD_NAMES.includes(name) ? name : 'wave'; },
    // The values that drive the picture, for measuring how late the picture follows the sound.
    probe: () => ({ bass: frame.bass, punch: frame.punch, flash: frame.flash, snare: frame.snare, high: frame.high }),
    // For measuring on the party PC, from the developer console.
    stats: () => ({ renderer: renderer.kind, gpu: renderer.gpu || '', fps: Math.round(1000 / intervalMs), size: `${Math.round(view.w * Math.min(1, pixelScale) * quality * performance_.resolution / 100)} x ${Math.round(view.h * Math.min(1, pixelScale) * quality * performance_.resolution / 100)}`, kickCount, snareCount, workMs, intervalMs, quality, tempo: detector.state.tempo, power, confidence: detector.state.confidence, mix, beside })
  };
  applySize();
  requestAnimationFrame(drawFrame);
})();
