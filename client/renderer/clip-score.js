// How good a clip of a song is: what the search thought of it, plus what we saw people do with it.
(function (root) {
  const THUMB_POINTS = 10;
  // Stored per clip; thumbs are not stored as points, so taking one back undoes it.
  const EVENT_POINTS = { playedThrough: 5, listened: 4, skipped: -4 };
  const PLAYED_SHARE = 0.85;
  const SEEN_SECONDS = 30;

  const scoreOf = (clip, profile) => (clip.score || 0) + (profile?.points || 0)
    + (profile?.rating === 'up' ? THUMB_POINTS : profile?.rating === 'down' ? -THUMB_POINTS : 0);

  // The clip stayed on screen while the song ran (almost) to its end.
  const wasPlayedThrough = ({ progress, seenSeconds }) => progress >= PLAYED_SHARE && seenSeconds >= SEEN_SECONDS;

  // Proven clips of a song: approved, watched without being pushed away, or lined up by ear or by hand.
  // These are played again without searching.
  function knownClips(profiles) {
    const isProven = (profile) => profile.duration > 0 && !profile.gone && profile.rating !== 'down'
      && (profile.rating === 'up' || (profile.match === true && (profile.points > 0 || (['manual', 'audio'].includes(profile.source) && !(profile.points < 0)))));
    return Object.entries(profiles).filter(([, profile]) => isProven(profile))
      .map(([id, profile]) => ({ id, title: profile.title, duration: profile.duration, match: profile.match === true, score: profile.score || 0 }))
      .sort((x, y) => scoreOf(y, profiles[y.id]) - scoreOf(x, profiles[x.id]));
  }

  const api = { EVENT_POINTS, THUMB_POINTS, knownClips, scoreOf, wasPlayedThrough };
  if (typeof module !== 'undefined') module.exports = api; else root.clipScore = api;
})(this);
