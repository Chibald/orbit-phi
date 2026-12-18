// The choices on the "visuals" screen: their defaults and limits.
(function () {
  // Numbers are percentages, except seconds and milliseconds. Flashes can only be turned down, for safety.
  const LIMITS = {
    screen: { margin: [0, 10] },
    sound: { delay: [0, 500] },
    auto: { seconds: [10, 120] },
    scene: { seconds: [10, 180] },
    orbit: { movement: [0, 200], lasers: [0, 150], flashes: [0, 100] },
    ring: { strength: [25, 400], smoothing: [0, 95], size: [40, 200], thickness: [20, 300], glow: [0, 200], spin: [0, 200] },
    milkdrop: { strength: [10, 100], response: [25, 250], speed: [25, 200], seconds: [10, 120] }
  };
  const DEFAULTS = {
    // fill: the picture behind the screens runs to the edges of the window; margin: percent of each side that stays free for text, for TVs that cut off their edges.
    screen: { fill: true, margin: 0 },
    sound: { delay: 0 }, // milliseconds the picture waits for the sound, for speakers that play later than the computer
    auto: { enabled: false, seconds: 30 },
    // The picture next to the tunnel: 'auto' (the tunnel and a scene in turn), 'tunnel' or the name of one scene.
    scene: { choice: 'auto', seconds: 45 },
    orbit: { enabled: true, movement: 100, lasers: 100, flashes: 100, ambilight: false },
    // The spectrum ring: presence 'sometimes' (with a new song and a drop) or 'always'; style 'bars', 'line' or 'fill'; color 'both' (glow in ember, core in white), 'ember' or 'ink'.
    ring: { enabled: true, presence: 'sometimes', style: 'bars', color: 'both', mirror: true, strength: 100, smoothing: 45, size: 100, thickness: 100, glow: 100, spin: 30 },
    milkdrop: { enabled: false, tint: true, preset: '', cycle: true, random: true, strength: 50, response: 100, speed: 100, seconds: 30 }
  };

  const CHOICES = {
    ring: { presence: ['sometimes', 'always'], style: ['bars', 'line', 'fill'], color: ['both', 'ember', 'ink'] },
    scene: { choice: ['auto', 'tunnel', 'equalizer', 'speaker', 'scope', 'lava', 'glitch', 'grid'] }
  };

  // Anything missing or of the wrong kind falls back to its default.
  function normalizeVisualSettings(input) {
    const result = {};
    for (const [group, defaults] of Object.entries(DEFAULTS)) {
      result[group] = {};
      for (const [key, fallback] of Object.entries(defaults)) {
        const value = input?.[group]?.[key];
        if (CHOICES[group]?.[key] && !CHOICES[group][key].includes(value)) result[group][key] = fallback;
        else if (typeof value !== typeof fallback || (typeof value === 'number' && !Number.isFinite(value))) result[group][key] = fallback;
        else if (typeof value === 'number') result[group][key] = Math.min(LIMITS[group][key][1], Math.max(LIMITS[group][key][0], Math.round(value)));
        else if (typeof value === 'string') result[group][key] = value.slice(0, 300);
        else result[group][key] = value;
      }
    }
    return result;
  }

  const api = { normalizeVisualSettings, VISUAL_DEFAULTS: DEFAULTS, VISUAL_LIMITS: LIMITS };
  if (typeof module !== 'undefined') module.exports = api;
  else window.visualSettings = api;
})();
