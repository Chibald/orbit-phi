// The choices on the "visuals" screen: their defaults and limits.
(function () {
  // Numbers are percentages, except seconds. Flashes can only be turned down, for safety.
  const LIMITS = {
    auto: { seconds: [10, 120] },
    orbit: { movement: [0, 200], lasers: [0, 150], flashes: [0, 100] },
    milkdrop: { strength: [10, 100], response: [25, 250], speed: [25, 200], seconds: [10, 120] }
  };
  const DEFAULTS = {
    auto: { enabled: false, seconds: 30 },
    orbit: { enabled: true, movement: 100, lasers: 100, flashes: 100, ambilight: false },
    milkdrop: { enabled: false, tint: true, preset: '', cycle: true, random: true, strength: 50, response: 100, speed: 100, seconds: 30 }
  };

  // Anything missing or of the wrong kind falls back to its default.
  function normalizeVisualSettings(input) {
    const result = {};
    for (const [group, defaults] of Object.entries(DEFAULTS)) {
      result[group] = {};
      for (const [key, fallback] of Object.entries(defaults)) {
        const value = input?.[group]?.[key];
        if (typeof value !== typeof fallback || (typeof value === 'number' && !Number.isFinite(value))) result[group][key] = fallback;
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
