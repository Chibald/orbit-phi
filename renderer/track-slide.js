// When the next song is announced, and which way the titles slide.
(function (root) {
  const SOON_SECONDS = 15;
  const MAX_REMEMBERED = 50;

  // While the timeline is dragged nothing changes, so the bar keeps its length under the mouse.
  function isSoon({ duration, position, hasNext, isScrubbing, was }) {
    if (!hasNext || !duration) return false;
    if (isScrubbing) return Boolean(was);
    return duration - position <= SOON_SECONDS;
  }

  // Going back to the song before the current one slides the other way.
  function createDirection() {
    const played = [];
    return {
      visit(key) {
        if (played[played.length - 2] === key) {
          played.pop();
          return 'back';
        }
        played.push(key);
        if (played.length > MAX_REMEMBERED) played.shift();
        return 'forward';
      }
    };
  }

  const api = { SOON_SECONDS, isSoon, createDirection };
  if (typeof module !== 'undefined') module.exports = api;
  else root.trackSlide = api;
})(this);
