// Decides when the screen changes between the orbit visualiser and MilkDrop in the automatic mode.
(function () {
  const LONGEST = 3; // without a new song or a drop it changes after this many times the shortest time

  function createAlternator() {
    let current = 'orbit', since = null;
    return {
      // time in ms. canSwitch: MilkDrop is ready and there is real sound; otherwise it is orbit.
      update(time, { canSwitch, isNewTrack, isDrop, minSeconds }) {
        if (!canSwitch) {
          current = 'orbit';
          since = null;
          return current;
        }
        since ??= time;
        const seconds = (time - since) / 1000;
        if ((seconds >= minSeconds && (isNewTrack || isDrop)) || seconds >= minSeconds * LONGEST) {
          current = current === 'orbit' ? 'milkdrop' : 'orbit';
          since = time;
        }
        return current;
      }
    };
  }

  const api = { createAlternator };
  if (typeof module !== 'undefined') module.exports = api;
  else window.visualAlternator = api;
})();
