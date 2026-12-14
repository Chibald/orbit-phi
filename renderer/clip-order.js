// Which of the found clips may be shown, and in which order. Separate from the DOM so it can be tested.
(function (root) {
  const { scoreOf } = typeof module !== 'undefined' ? require('./clip-score') : root.clipScore;

  // Never a rejected clip, never a still picture (unless approved), approved ones first, then the most points.
  // When there are videos of the song itself but none of them moves, show nothing rather than another song.
  function orderClips(clips, ratings, stills) {
    const ratingOf = (clip) => ratings[clip.id]?.rating;
    const allowed = clips.filter((clip) => ratingOf(clip) !== 'down' && !ratings[clip.id]?.gone);
    const shown = allowed.filter((clip) => ratingOf(clip) === 'up' || !stills.has(clip.id));
    if (allowed.some((clip) => clip.match) && !shown.some((clip) => clip.match || ratingOf(clip) === 'up')) return [];
    const rank = (clip) => (ratingOf(clip) === 'up' ? 0 : clip.match ? 1 : 2);
    return shown.sort((x, y) => rank(x) - rank(y) || scoreOf(y, ratings[y.id]) - scoreOf(x, ratings[x.id]));
  }

  const api = { orderClips };
  if (typeof module !== 'undefined') module.exports = api; else root.clipOrder = api;
})(this);
