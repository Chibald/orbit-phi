// Hears kick and snare apart in a sound spectrum. A hit is a sudden rise in the drum's own part of the
// spectrum, compared with what is usual there lately, so it works at any volume and in any song.
// Separate from the DOM so it can be tested. Nothing is allocated per frame.
(function (root) {
  const KICK = { bands: [[35, 150]], gapMs: 160, sensitivity: 1.8, floor: 0.035 };
  // A snare or clap is noise: many high bins rise together. A voice or synth note only raises a few.
  const SNARE = { bands: [[1500, 7000]], gapMs: 200, sensitivity: 2, floor: 0.02, spread: 0.45 };
  const BODY = [160, 420]; // the drum skin of a snare, under the crack
  const RISE = 0.02; // how much a bin must rise to count towards the spread
  const MEMORY_SECONDS = 1.5;

  function createDrum(settings) {
    return { settings, mean: 0, deviation: 0, top: 0, last: -10000, flux: 0, spread: 0 };
  }

  function measure(drum, spectrum, previous, binHz) {
    let sum = 0, rising = 0, count = 0;
    for (let b = 0; b < drum.settings.bands.length; b++) {
      const [from, to] = drum.settings.bands[b];
      const first = Math.max(1, Math.round(from / binHz));
      const last = Math.min(spectrum.length - 1, Math.max(first, Math.round(to / binHz)));
      for (let i = first; i <= last; i++) {
        const rise = (spectrum[i] - previous[i]) / 255;
        if (rise > 0) sum += rise;
        if (rise > RISE) rising++;
        count++;
      }
    }
    drum.flux = count ? sum / count : 0;
    drum.spread = count ? rising / count : 0;
  }

  // Returns the strength 0..1 of a hit landing now, or 0.
  function judge(drum, time, dt, isAllowed) {
    const { flux, settings } = drum;
    const limit = drum.mean + Math.max(settings.floor, drum.deviation * settings.sensitivity);
    let strength = 0;
    drum.top = Math.max(flux, drum.top * Math.exp(-dt / 4));
    if (isAllowed && flux > limit && time - drum.last >= settings.gapMs) {
      drum.last = time;
      strength = Math.max(0.3, Math.min(1, flux / drum.top));
    }
    const step = Math.min(1, dt / MEMORY_SECONDS);
    const excess = flux - drum.mean;
    drum.mean += excess * step;
    drum.deviation += (Math.abs(excess) - drum.deviation) * step;
    return strength;
  }

  function createDrumDetector() {
    const kick = createDrum(KICK), snare = createDrum(SNARE), body = createDrum({ bands: [BODY] });
    const hits = { kick: 0, snare: 0 };
    let previous = null, lastTime;

    // spectrum: byte values as from AnalyserNode.getByteFrequencyData, best without smoothing.
    function update(spectrum, time, binHz, isPlaying = true) {
      const dt = lastTime === undefined ? 1 / 60 : Math.min(0.1, Math.max(0, (time - lastTime) / 1000));
      lastTime = time;
      hits.kick = hits.snare = 0;
      if (!previous || previous.length !== spectrum.length) previous = Uint8Array.from(spectrum);
      measure(kick, spectrum, previous, binHz);
      measure(snare, spectrum, previous, binHz);
      measure(body, spectrum, previous, binHz);
      previous.set(spectrum);
      hits.kick = judge(kick, time, dt, isPlaying);
      // A hi-hat is noise too, but it has no body.
      hits.snare = judge(snare, time, dt, isPlaying && snare.spread >= SNARE.spread && body.flux > 0.01);
      return hits;
    }

    return { hits, update };
  }

  const api = { createDrumDetector };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.drumHits = api;
})(typeof window === 'object' ? window : this);
