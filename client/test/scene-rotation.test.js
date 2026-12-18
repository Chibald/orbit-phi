const test = require('node:test');
const assert = require('node:assert');
const { createRotation } = require('../renderer/scene-rotation');

const SCENES = ['a', 'b', 'c'];
const base = { choice: 'auto', canSwitch: true, isNewTrack: false, isDrop: false, minSeconds: 30 };

test('a fixed choice is simply shown, also without sound', () => {
  const rotation = createRotation(SCENES);
  assert.strictEqual(rotation.update(0, { ...base, choice: 'b', canSwitch: false }), 'b');
  assert.strictEqual(rotation.update(1000, { ...base, choice: 'tunnel' }), 'tunnel');
});

test('the automatic mode stays on the tunnel without sound', () => {
  const rotation = createRotation(SCENES);
  assert.strictEqual(rotation.update(0, { ...base, canSwitch: false }), 'tunnel');
  assert.strictEqual(rotation.update(500000, { ...base, canSwitch: false, isNewTrack: true }), 'tunnel');
});

test('it waits for the shortest time and then for a new song or a drop', () => {
  const rotation = createRotation(SCENES, () => 0);
  rotation.update(0, base);
  assert.strictEqual(rotation.update(10000, { ...base, isNewTrack: true }), 'tunnel');
  assert.strictEqual(rotation.update(31000, base), 'tunnel');
  assert.strictEqual(rotation.update(31000, { ...base, isDrop: true }), 'a');
});

test('after the longest time it changes by itself', () => {
  const rotation = createRotation(SCENES, () => 0);
  rotation.update(0, base);
  assert.strictEqual(rotation.update(89000, base), 'tunnel');
  assert.strictEqual(rotation.update(90000, base), 'a');
});

test('the tunnel comes back between every two scenes and a scene is never repeated at once', () => {
  const rotation = createRotation(SCENES, () => 0);
  const shown = [];
  let time = 0;
  for (let i = 0; i < 8; i++) {
    time += 31000;
    shown.push(rotation.update(time, { ...base, isNewTrack: true }));
  }
  // The first look only starts the clock.
  assert.deepStrictEqual(shown.filter((_, i) => i % 2 === 0), ['tunnel', 'tunnel', 'tunnel', 'tunnel']);
  const scenes = shown.filter((name) => name !== 'tunnel');
  for (let i = 1; i < scenes.length; i++) assert.notStrictEqual(scenes[i], scenes[i - 1]);
});

test('going from a fixed scene to automatic starts from the tunnel', () => {
  const rotation = createRotation(SCENES, () => 0);
  rotation.update(0, { ...base, choice: 'b' });
  assert.strictEqual(rotation.update(1000, base), 'b');
  assert.strictEqual(rotation.update(2000, { ...base, choice: 'tunnel' }), 'tunnel');
  assert.strictEqual(rotation.update(3000, base), 'tunnel');
});
