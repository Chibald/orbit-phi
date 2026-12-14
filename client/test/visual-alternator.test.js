const test = require('node:test');
const assert = require('node:assert');
const { createAlternator } = require('../renderer/visual-alternator');

const at = (alternator, seconds, extra = {}) => alternator.update(seconds * 1000, { canSwitch: true, isNewTrack: false, isDrop: false, minSeconds: 30, ...extra });

test('changes on a drop or a new song, but not too soon', () => {
  const alternator = createAlternator();
  assert.strictEqual(at(alternator, 0), 'orbit');
  assert.strictEqual(at(alternator, 10, { isDrop: true }), 'orbit');
  assert.strictEqual(at(alternator, 31, { isDrop: true }), 'milkdrop');
  assert.strictEqual(at(alternator, 40, { isNewTrack: true }), 'milkdrop');
  assert.strictEqual(at(alternator, 62, { isNewTrack: true }), 'orbit');
});

test('changes by itself when nothing happens for a long time', () => {
  const alternator = createAlternator();
  at(alternator, 0);
  assert.strictEqual(at(alternator, 89), 'orbit');
  assert.strictEqual(at(alternator, 90), 'milkdrop');
});

test('stays with orbit without sound or MilkDrop', () => {
  const alternator = createAlternator();
  at(alternator, 0);
  at(alternator, 90);
  assert.strictEqual(at(alternator, 91, { canSwitch: false }), 'orbit');
  assert.strictEqual(at(alternator, 200), 'orbit');
});
