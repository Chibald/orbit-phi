const test = require('node:test');
const assert = require('node:assert');
const { normalizeVisualSettings, VISUAL_DEFAULTS } = require('../renderer/visual-settings');

test('nothing saved gives the defaults', () => {
  assert.deepStrictEqual(normalizeVisualSettings(undefined), VISUAL_DEFAULTS);
});

test('keeps valid choices and limits numbers', () => {
  const result = normalizeVisualSettings({ orbit: { movement: 999, flashes: 180 }, milkdrop: { enabled: true, strength: 1, speed: 120.4 } });
  assert.strictEqual(result.orbit.movement, 200);
  assert.strictEqual(result.orbit.flashes, 100);
  assert.strictEqual(result.milkdrop.enabled, true);
  assert.strictEqual(result.milkdrop.strength, 10);
  assert.strictEqual(result.milkdrop.speed, 120);
});

test('ignores wrong types and unknown keys', () => {
  const result = normalizeVisualSettings({ orbit: { movement: 'fast', lasers: NaN, extra: 1 }, milkdrop: { enabled: 'yes' }, other: {} });
  assert.deepStrictEqual(result, VISUAL_DEFAULTS);
});

test('keeps the chosen preset name, within a limit', () => {
  assert.strictEqual(normalizeVisualSettings({ milkdrop: { preset: 'Geiss - Thumb Drum' } }).milkdrop.preset, 'Geiss - Thumb Drum');
  assert.strictEqual(normalizeVisualSettings({ milkdrop: { preset: 'x'.repeat(999) } }).milkdrop.preset.length, 300);
  assert.strictEqual(normalizeVisualSettings({ milkdrop: { preset: 7 } }).milkdrop.preset, '');
});

test('the picture can wait for the sound, up to half a second', () => {
  assert.strictEqual(normalizeVisualSettings({}).sound.delay, 0);
  assert.strictEqual(normalizeVisualSettings({ sound: { delay: 120 } }).sound.delay, 120);
  assert.strictEqual(normalizeVisualSettings({ sound: { delay: 9000 } }).sound.delay, 500);
  assert.strictEqual(normalizeVisualSettings({ sound: { delay: -5 } }).sound.delay, 0);
});

test('the spectrum ring: style and colour must be one of the known names', () => {
  assert.strictEqual(normalizeVisualSettings({ ring: { style: 'line', color: 'ink' } }).ring.style, 'line');
  const result = normalizeVisualSettings({ ring: { style: 'spiral', color: 7, strength: 9999, smoothing: -4 } });
  assert.strictEqual(result.ring.style, 'bars');
  assert.strictEqual(result.ring.color, 'both');
  assert.strictEqual(result.ring.strength, 400);
  assert.strictEqual(result.ring.smoothing, 0);
});

test('the scene choice is one of the known scenes and its time has limits', () => {
  const { normalizeVisualSettings, VISUAL_DEFAULTS } = require('../renderer/visual-settings');
  assert.strictEqual(VISUAL_DEFAULTS.scene.choice, 'auto');
  assert.strictEqual(normalizeVisualSettings({ scene: { choice: 'lava', seconds: 5 } }).scene.choice, 'lava');
  assert.strictEqual(normalizeVisualSettings({ scene: { choice: 'lava', seconds: 5 } }).scene.seconds, 10);
  assert.strictEqual(normalizeVisualSettings({ scene: { choice: 'nonsense' } }).scene.choice, 'auto');
});

test('the ring shows up now and then unless it is set to stay', () => {
  assert.strictEqual(VISUAL_DEFAULTS.ring.presence, 'sometimes');
  assert.strictEqual(normalizeVisualSettings({ ring: { presence: 'always' } }).ring.presence, 'always');
  assert.strictEqual(normalizeVisualSettings({ ring: { presence: 'x' } }).ring.presence, 'sometimes');
});

test('the screen fills the window by default and the safe margin stays within limits', () => {
  const { normalizeVisualSettings } = require('../renderer/visual-settings');
  assert.deepStrictEqual(normalizeVisualSettings({}).screen, { fill: true, margin: 0 });
  assert.deepStrictEqual(normalizeVisualSettings({ screen: { fill: false, margin: 4 } }).screen, { fill: false, margin: 4 });
  assert.strictEqual(normalizeVisualSettings({ screen: { margin: 50 } }).screen.margin, 10);
  assert.strictEqual(normalizeVisualSettings({ screen: { margin: -3, fill: 'ja' } }).screen.margin, 0);
  assert.strictEqual(normalizeVisualSettings({ screen: { fill: 'ja' } }).screen.fill, true);
});
