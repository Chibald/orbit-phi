// Keeps the clip in step with Spotify. Separate from the DOM so it can be tested.
(function (root) {
  const MAX_DRIFT_SECONDS = 0.6; // every jump hides the clip for a moment, so do not jump for less
  const SEEK_COOLDOWN_MS = 3000;
  const MAX_LEAD_SECONDS = 4;
  // Small differences are caught up by playing a little faster or slower, which needs no jump.
  const RATE_START_SECONDS = 0.2;
  const RATE_STOP_SECONDS = 0.08;
  const FAST = 1.25;
  const SLOW = 0.75;

  // drift is how far the clip is behind (negative: ahead). Returns the speed to play at.
  function playbackRate(drift, rate) {
    if (Math.abs(drift) > MAX_DRIFT_SECONDS) return 1; // that is a jump
    const stillCatchingUp = (rate === FAST && drift > RATE_STOP_SECONDS) || (rate === SLOW && drift < -RATE_STOP_SECONDS);
    if (stillCatchingUp) return rate;
    if (Math.abs(drift) < RATE_START_SECONDS) return 1;
    return drift > 0 ? FAST : SLOW;
  }

  // Returns the position the clip should seek to, or null when it is close enough.
  function seekTarget({ spotify, player, offset, clipDuration, now, lastSeek }) {
    const target = spotify + offset;
    if (target < 0 || (clipDuration && target > clipDuration - 1)) return null;
    if (now - lastSeek < SEEK_COOLDOWN_MS || Math.abs(player - target) <= MAX_DRIFT_SECONDS) return null;
    return target;
  }

  // While the clip has the sound: when does Spotify get it back?
  const shouldReturnToSpotify = ({ ended, position, trackDuration }) => ended || (trackDuration > 0 && position > trackDuration + 60);

  // Spotify is read twice a second: count on from the moment of the last reading.
  const livePosition = (state, now) => state.position + (state.playing ? Math.max(0, now - state.readAt) / 1000 : 0);

  // Loading and seeking take time, so we aim ahead. Learn how far from what is still off afterwards.
  const nextLead = (lead, error) => (Math.abs(error) > 10 ? lead : Math.min(MAX_LEAD_SECONDS, Math.max(0, lead + error * 0.7)));

  const api = { MAX_DRIFT_SECONDS, livePosition, nextLead, playbackRate, seekTarget, shouldReturnToSpotify };
  if (typeof module !== 'undefined') module.exports = api; else root.clipSync = api;
})(this);
