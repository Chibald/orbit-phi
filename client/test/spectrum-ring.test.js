const test = require('node:test');
const assert = require('node:assert');
const { createLevels, createLayout, layout, paint } = require('../renderer/spectrum-ring');

const BIN_HZ = 48000 / 1024;
const spectrumWith = (hz, value, background = 0) => {
  const spectrum = new Uint8Array(512).fill(background);
  spectrum[Math.round(hz / BIN_HZ)] = value;
  return spectrum;
};
const settle = (ring, spectrum, gain = 1, smoothing = 0.45, seconds = 1) => {
  for (let t = 0; t < seconds * 60; t++) ring.update(spectrum, BIN_HZ, 1 / 60, gain, smoothing);
  return ring.levels;
};

test('silence gives a flat ring', () => {
  const ring = createLevels(48);
  settle(ring, new Uint8Array(512));
  assert.ok(Math.max(...ring.levels) === 0);
});

test('a bass tone raises the low bands and a high tone the high bands', () => {
  const bass = settle(createLevels(48), spectrumWith(80, 230));
  assert.ok(Math.max(...bass.slice(0, 10)) > 0.5);
  assert.ok(Math.max(...bass.slice(30)) < 0.05);
  const high = settle(createLevels(48), spectrumWith(8000, 230));
  assert.ok(Math.max(...high.slice(34)) > 0.5);
  assert.ok(Math.max(...high.slice(0, 20)) < 0.05);
});

test('the levels rise at once and fall slowly, and slower with more smoothing', () => {
  const loud = spectrumWith(100, 240);
  const quiet = new Uint8Array(512);
  const fallen = (smoothing) => {
    const ring = createLevels(32);
    settle(ring, loud, 1, smoothing, 0.5);
    const full = Math.max(...ring.levels);
    settle(ring, quiet, 1, smoothing, 0.15);
    return Math.max(...ring.levels) / full;
  };
  const ring = createLevels(32);
  ring.update(loud, BIN_HZ, 1 / 60, 1, 0.45);
  ring.update(loud, BIN_HZ, 1 / 60, 1, 0.45);
  assert.ok(Math.max(...ring.levels) > 0.3, 'rises within two frames');
  assert.ok(fallen(0.9) > fallen(0.1) + 0.2);
});

test('more sensitivity gives higher levels, never above 1', () => {
  const spectrum = spectrumWith(200, 170);
  const normal = Math.max(...settle(createLevels(32), spectrum, 1));
  const double = Math.max(...settle(createLevels(32), spectrum, 2));
  assert.ok(double > normal);
  assert.ok(Math.max(...settle(createLevels(32), spectrumWith(200, 255), 4)) <= 1);
});

test('the layout is mirrored left to right, and bars start on the circle', () => {
  const levels = Float32Array.from({ length: 16 }, (_, i) => i / 15);
  const out = layout(levels, { points: 32, mirror: true, radius: 100, spin: 0 }, createLayout(32));
  for (let p = 1; p < 16; p++) {
    assert.ok(Math.abs(out.outer[p * 2] + out.outer[(32 - p) * 2]) < 1e-3, 'x mirrors');
    assert.ok(Math.abs(out.outer[p * 2 + 1] - out.outer[(32 - p) * 2 + 1]) < 1e-3, 'y equal');
  }
  for (let p = 0; p < 32; p++) assert.ok(Math.abs(Math.hypot(out.inner[p * 2], out.inner[p * 2 + 1]) - 100) < 1e-3);
});

test('a level of zero stays on the circle and a full level reaches outwards', () => {
  const flat = layout(new Float32Array(8), { points: 16, mirror: false, radius: 100, spin: 0 }, createLayout(16));
  assert.ok(Math.abs(Math.hypot(flat.outer[0], flat.outer[1]) - 100) < 1e-3);
  const full = layout(new Float32Array(8).fill(1), { points: 16, mirror: false, radius: 100, spin: 0 }, createLayout(16));
  assert.ok(Math.hypot(full.outer[0], full.outer[1]) > 200);
});

test('colours: glow and core', () => {
  assert.deepStrictEqual(paint('both', [1, 0, 0]), { glow: '255, 0, 0', core: '238, 234, 240' });
  assert.strictEqual(paint('ember', [1, 0, 0]).core, '255, 0, 0');
  assert.strictEqual(paint('whatever', [1, 0, 0]).core, '238, 234, 240');
});
