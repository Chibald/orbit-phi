// When a fact card is on screen, and which fact it shows.
(function (root) {
  const FIRST_AT = 8; // seconds into the song
  const EVERY = 40;
  const SHOWN_FOR = 20;
  const QUIET_AT_END = 25; // the next song is announced there
  const LEVEL_ORDER = ['track', 'band', 'album'];

  // Which card of the song it is time for, or -1 when there is none.
  // limit: the most cards in one song, 0 for as many as fit.
  function factSlot(position, duration, limit = 0) {
    const since = position - FIRST_AT;
    if (!(since >= 0) || since % EVERY >= SHOWN_FOR) return -1;
    if (duration > 0 && duration - position < QUIET_AT_END) return -1;
    const slot = Math.floor(since / EVERY);
    return limit > 0 && slot >= limit ? -1 : slot;
  }

  // counts: how often each text was ever shown. Nothing is shown twice in one evening.
  function createPicker(counts = {}) {
    const tonight = new Set();
    let last = {};
    const kinds = {}; // how often each kind was shown tonight
    return {
      counts,
      pick(facts) {
        const fresh = (facts || []).filter((fact) => fact?.text && !tonight.has(fact.text));
        if (!fresh.length) return null;
        const turn = (LEVEL_ORDER.indexOf(last.level) + 1) % LEVEL_ORDER.length;
        const rank = (fact) => [
          counts[fact.text] || 0,
          kinds[fact.kind] || 0,
          fact.kind === last.kind ? 1 : 0,
          (LEVEL_ORDER.indexOf(fact.level) - turn + LEVEL_ORDER.length) % LEVEL_ORDER.length
        ];
        const [best] = fresh.map((fact) => ({ fact, rank: rank(fact) }))
          .sort((a, b) => a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1] || a.rank[2] - b.rank[2] || a.rank[3] - b.rank[3]);
        const chosen = best.fact;
        tonight.add(chosen.text);
        kinds[chosen.kind] = (kinds[chosen.kind] || 0) + 1;
        counts[chosen.text] = (counts[chosen.text] || 0) + 1;
        last = chosen;
        return chosen;
      }
    };
  }

  const api = { factSlot, createPicker };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.factPicker = api;
})(typeof window !== 'undefined' ? window : globalThis);
