// Which picture is on in the automatic mode: the orbit tunnel and then one of the scenes, every other time,
// so the tunnel keeps coming back. No DOM, so easy to test.
(function (root) {
  const LONGEST = 3; // without a new song or a drop it changes after this many times the shortest time
  const TUNNEL = 'tunnel';

  // scenes: the names of the scenes. random: () => 0..1, for the tests.
  function createRotation(scenes, random = Math.random) {
    let current = TUNNEL, since = null, last = '';

    function pickScene() {
      const options = scenes.filter((name) => name !== last);
      last = options[Math.floor(random() * options.length)] || scenes[0];
      return last;
    }

    return {
      // time in ms. choice: 'auto', 'tunnel' or the name of a scene. canSwitch: false on the start screen and without sound.
      update(time, { choice, canSwitch, isNewTrack, isDrop, minSeconds }) {
        if (choice !== 'auto') {
          current = choice;
          since = null;
          return current;
        }
        if (!canSwitch || !scenes.length) {
          current = TUNNEL;
          since = null;
          return current;
        }
        if (current !== TUNNEL && !scenes.includes(current)) current = TUNNEL; // left from a fixed choice
        since ??= time;
        const seconds = (time - since) / 1000;
        if ((seconds >= minSeconds && (isNewTrack || isDrop)) || seconds >= minSeconds * LONGEST) {
          current = current === TUNNEL ? pickScene() : TUNNEL;
          since = time;
        }
        return current;
      }
    };
  }

  const api = { createRotation, TUNNEL };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.sceneRotation = api;
})(typeof window !== 'undefined' ? window : globalThis);
