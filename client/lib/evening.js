// The style of the evening as a whole: what is saved, and the autopilot that belongs to it.
const fs = require('node:fs');
const path = require('node:path');
const { normalizeStyles, linkPlaylist, TONES } = require('./evening-styles');
const { createAutopilot } = require('./autopilot');

// history() gives what played tonight, taken() what is already asked for or waiting.
function createEvening({ folder, account, history, taken, changed = () => {}, random }) {
  const file = path.join(folder, 'styles.json');
  let state;

  const load = () => {
    if (state) return state;
    let saved = {};
    try { saved = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* nothing chosen yet */ }
    state = normalizeStyles(saved);
    return state;
  };
  const autopilot = createAutopilot({ account, current: load, history, taken, random, changed: () => changed(view()) });
  const view = () => ({ ...load(), suggestions: autopilot.list(), canRead: account.status().canReadPlaylists, canDrive: account.status().canControl });

  function save(next, isNewMix = true) {
    state = normalizeStyles(next);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(state, null, 2));
    if (isNewMix) autopilot.reset();
    changed(view());
    return view();
  }

  return {
    autopilot,
    view,
    choose: (active) => save({ ...load(), active, tone: '' }),
    lean: (tone) => save({ ...load(), tone: TONES.includes(tone) ? tone : '' }),
    saveStyle: (style) => save({ ...load(), styles: load().styles.map((other) => (other.id === style?.id ? style : other)) }),
    link: (playlist, styleId) => save(linkPlaylist(load(), playlist, styleId))
  };
}

module.exports = { createEvening };
