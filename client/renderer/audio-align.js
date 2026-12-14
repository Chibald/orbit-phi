// Finds how far the clip is shifted by comparing the loudness of its sound with Spotify's.
// An envelope is a list of { time, value }: the position in seconds and the loudness (RMS) then.
// The value may also be a list of loudness per frequency band (see bandLevels): that tells two
// verses with the same beat apart much better.
// Spotify samples carry the Spotify position, clip samples the clip position, so the result
// is the offset in: clipPosition = spotifyPosition + offset. Separate from the DOM so it can be tested.
(function (root) {
  const RATE = 20; // values per second after resampling
  const MAX_GAP_SECONDS = 0.3; // a longer hole between two samples is unknown, not silent
  const MIN_OVERLAP_SECONDS = 8;
  const NEIGHBOUR_SECONDS = 0.4;
  const MIN_CONFIDENCE = 0.5; // below this: keep the shift we had

  // Loudness of one buffer of time domain samples, as an AnalyserNode gives them.
  function loudness(samples) {
    let sum = 0;
    for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
    return samples.length ? Math.sqrt(sum / samples.length) : 0;
  }

  const BAND_EDGES = [40, 150, 400, 1000, 2500, 6000, 14000]; // Hz

  // Loudness per band from AnalyserNode.getFloatFrequencyData (decibels per frequency bin).
  function bandLevels(decibels, sampleRate) {
    const width = sampleRate / 2 / decibels.length;
    return BAND_EDGES.slice(1).map((high, band) => {
      let sum = 0;
      for (let i = Math.floor(BAND_EDGES[band] / width); i < Math.min(decibels.length, Math.floor(high / width)); i++) {
        sum += 10 ** (decibels[i] / 10); // silence is -Infinity, which gives 0
      }
      return Math.sqrt(sum);
    });
  }

  // Averages the samples into equal steps; NaN where nothing was heard. `band` picks one of a list.
  function resample(envelope, band = 0) {
    const points = envelope.map((point) => ({ time: point.time, value: Array.isArray(point.value) ? point.value[band] : point.value }))
      .filter((point) => Number.isFinite(point.time) && Number.isFinite(point.value)).sort((a, b) => a.time - b.time);
    if (points.length < 2) return { start: 0, values: new Float64Array(0) };
    const start = Math.floor(points[0].time * RATE);
    const length = Math.floor(points[points.length - 1].time * RATE) - start + 1;
    const sums = new Float64Array(length), counts = new Float64Array(length);
    for (const { time, value } of points) {
      const index = Math.floor(time * RATE) - start;
      sums[index] += value;
      counts[index] += 1;
    }
    const values = new Float64Array(length).fill(NaN);
    let previous = -1;
    for (let i = 0; i < length; i++) {
      if (!counts[i]) continue;
      values[i] = sums[i] / counts[i];
      if (previous >= 0 && i - previous > 1 && (i - previous) / RATE <= MAX_GAP_SECONDS) {
        for (let j = previous + 1; j < i; j++) values[j] = values[previous] + ((values[i] - values[previous]) * (j - previous)) / (i - previous);
      }
      previous = i;
    }
    return { start, values };
  }

  // Two views of the sound: where it gets louder (beats, syllables) and how loud the passage is.
  // Both use the logarithm and local differences, so the volume setting does not matter.
  function features(envelope, band) {
    const { start, values } = resample(envelope, band);
    let peak = 0;
    for (const value of values) if (value > peak) peak = value;
    const floor = peak * 0.01 || 1;
    const level = values.map((value) => Math.log(value + floor));
    const onsets = level.map((value, i) => (i ? Math.max(0, value - level[i - 1]) : NaN));
    return { start, onsets: smooth(onsets, 1), level: smooth(level, RATE / 2) };
  }

  function smooth(values, radius) {
    return values.map((value, i) => {
      if (Number.isNaN(value)) return NaN;
      let sum = 0, count = 0;
      for (let j = Math.max(0, i - radius); j <= Math.min(values.length - 1, i + radius); j++) {
        if (Number.isNaN(values[j])) continue;
        const weight = radius + 1 - Math.abs(i - j);
        sum += values[j] * weight;
        count += weight;
      }
      return sum / count;
    });
  }

  // Pearson correlation of clip[i] with spotify[i - lag], over the places where both are known.
  function correlate(spotify, clip, lag, minimum) {
    let n = 0, a = 0, b = 0, aa = 0, bb = 0, ab = 0;
    const from = Math.max(0, lag), to = Math.min(clip.length, spotify.length + lag);
    for (let i = from; i < to; i++) {
      const x = clip[i], y = spotify[i - lag];
      if (x !== x || y !== y) continue; // NaN
      n += 1; a += x; b += y; aa += x * x; bb += y * y; ab += x * y;
    }
    if (n < minimum) return null;
    const spread = Math.sqrt((aa - (a * a) / n) * (bb - (b * b) / n));
    return { value: spread > 1e-9 ? (ab - (a * b) / n) / spread : 0, count: n };
  }

  // Returns { offset, confidence, score, overlap } or null when there is too little to compare.
  // Only trust the offset when confidence is at least MIN_CONFIDENCE.
  function findOffset(spotifyEnvelope, clipEnvelope, { minOffset = -30, maxOffset = 600, minOverlap = MIN_OVERLAP_SECONDS } = {}) {
    const bandCount = (envelope) => (Array.isArray(envelope[0]?.value) ? envelope[0].value.length : 1);
    const bands = Array.from({ length: Math.min(bandCount(spotifyEnvelope), bandCount(clipEnvelope)) }, (unused, i) => i);
    const spotify = bands.map((band) => features(spotifyEnvelope, band)), clip = bands.map((band) => features(clipEnvelope, band));
    const shift = clip[0].start - spotify[0].start; // offset = (lag + shift) / RATE
    const minimum = Math.round(minOverlap * RATE);
    const first = Math.max(Math.ceil(minOffset * RATE) - shift, minimum - spotify[0].onsets.length);
    const last = Math.min(Math.floor(maxOffset * RATE) - shift, clip[0].onsets.length - minimum);
    const scores = [];
    for (let lag = first; lag <= last; lag++) {
      let sum = 0, count = 0;
      for (const band of bands) {
        const onsets = correlate(spotify[band].onsets, clip[band].onsets, lag, minimum);
        if (!onsets) continue;
        const level = correlate(spotify[band].level, clip[band].level, lag, minimum);
        sum += 0.75 * onsets.value + 0.25 * (level ? level.value : 0);
        count = onsets.count;
      }
      if (!count) continue;
      // A short overlap matches by chance more easily.
      scores.push({ lag, value: (sum / bands.length) * Math.min(1, Math.sqrt(count / (20 * RATE))), count });
    }
    if (!scores.length) return null;
    let best = 0;
    for (let i = 1; i < scores.length; i++) if (scores[i].value > scores[best].value) best = i;
    const peak = scores[best];
    // The best other place: a song that repeats itself scores high there too.
    let second = 0;
    for (const other of scores) {
      if (Math.abs(other.lag - peak.lag) > NEIGHBOUR_SECONDS * RATE && other.value > second) second = other.value;
    }
    // Refine between the steps with a parabola through the peak and its neighbours.
    const before = scores[best - 1], after = scores[best + 1];
    let fraction = 0;
    if (before?.lag === peak.lag - 1 && after?.lag === peak.lag + 1) {
      const curve = before.value - 2 * peak.value + after.value;
      if (curve < 0) fraction = (0.5 * (before.value - after.value)) / curve;
    }
    const clamp = (value) => Math.min(1, Math.max(0, value));
    // Limits measured on captured audio: unrelated music scored up to 0.53, the same recording mostly
    // 0.6 and more. Only reliable when Spotify has been heard at least 10 s past the clip samples,
    // otherwise the true place may be missing and a repeated chorus can win.
    const strength = clamp((peak.value - 0.45) / 0.2);
    const margin = clamp((peak.value - second) / 0.08);
    return {
      offset: (peak.lag + fraction + shift) / RATE,
      confidence: strength * margin,
      score: peak.value,
      overlap: peak.count / RATE
    };
  }

  // Removes and returns the samples up to `until`, once they cover at least `minSeconds`; else null.
  function takePiece(samples, until, minSeconds) {
    let count = 0;
    while (count < samples.length && samples[count].time <= until) count++;
    if (!count || samples[count - 1].time - samples[0].time < minSeconds) return null;
    return samples.splice(0, count);
  }

  const api = { takePiece, findOffset, loudness, bandLevels, resample, MIN_CONFIDENCE };
  if (typeof module !== 'undefined') module.exports = api; else root.audioAlign = api;
})(this);
