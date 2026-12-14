const test = require('node:test');
const assert = require('node:assert');
const { createBeatDetector, fillSimulation, SIMULATION_BPM, SIMULATION_BEATS } = require('../renderer/beat');

const BIN_HZ = 48000 / 1024;
const FRAME_MS = 1000 / 60;

// Runs the detector over a made-up signal and collects the beats and drops.
function run(seconds, fill, detector = createBeatDetector(), isPlaying = true) {
  const spectrum = new Uint8Array(512);
  const beats = [], drops = [];
  let build = 0;
  for (let time = 0; time < seconds * 1000; time += FRAME_MS) {
    fill(spectrum, time);
    const state = detector.update(spectrum, time, BIN_HZ, isPlaying);
    if (state.isBeat) beats.push(time);
    if (state.isDrop) drops.push(time);
    build = Math.max(build, state.build);
  }
  return { state: detector.state, beats, drops, build };
}

// A kick drum at the given tempo over a steady bed of sound.
const kicks = (bpm) => (spectrum, time) => {
  const kick = Math.exp(-((time * bpm / 60000) % 1) * 8);
  for (let i = 0; i < spectrum.length; i++) spectrum[i] = i < 6 ? 40 + 200 * kick : 60;
};

test('estimates the tempo of a steady kick', () => {
  for (const bpm of [90, 124, 140]) {
    const { state } = run(20, kicks(bpm));
    assert.ok(Math.abs(state.tempo - bpm) < 3, `expected ${bpm}, got ${state.tempo}`);
  }
});

test('gives one beat per kick once it has locked on', () => {
  const { beats } = run(30, kicks(120));
  const late = beats.filter((time) => time > 10000);
  assert.ok(late.length >= 38 && late.length <= 42, `got ${late.length} beats in 20 s`);
  for (const time of late) {
    const offset = Math.abs(time / 500 - Math.round(time / 500)) * 500;
    assert.ok(offset < 90, `beat ${offset.toFixed(0)} ms away from the kick`);
  }
});

test('silence and pause give no beats', () => {
  assert.equal(run(5, (spectrum) => spectrum.fill(0)).beats.length, 0);
  assert.equal(run(5, kicks(120), createBeatDetector(), false).beats.length, 0);
});

test('beats never come faster than the flash limit allows', () => {
  const { beats } = run(20, kicks(300));
  for (let i = 1; i < beats.length; i++) assert.ok(beats[i] - beats[i - 1] >= 280);
});

test('the simulation has a tempo, a build-up and a drop', () => {
  const songSeconds = (SIMULATION_BEATS * 60) / SIMULATION_BPM;
  const { state, drops, build } = run(songSeconds * 2 + 4, (spectrum, time) => fillSimulation(spectrum, time, BIN_HZ));
  assert.ok(Math.abs(state.tempo - SIMULATION_BPM) < 3, `got ${state.tempo}`);
  assert.equal(drops.length, 2);
  for (let i = 0; i < drops.length; i++) assert.ok(Math.abs(drops[i] / 1000 - songSeconds * (i + 1)) < 1);
  assert.ok(build > 0.6);
});

test('reports how hard each kick lands', () => {
  const detector = createBeatDetector();
  const spectrum = new Uint8Array(512);
  let kicks = 0;
  for (let time = 0; time < 8000; time += 20) {
    fillSimulation(spectrum, time, 46.875);
    const { kick } = detector.update(spectrum, time, 46.875);
    assert.ok(kick >= 0 && kick <= 1);
    if (kick > 0) kicks++;
  }
  assert.ok(kicks >= 10, `${kicks} kicks`);
});

test('a quiet passage has little power, the loud part gets it back', () => {
  const detector = createBeatDetector();
  const level = (bass) => (spectrum, time) => {
    const kick = Math.exp(-((time * 124 / 60000) % 1) * 8);
    for (let i = 0; i < spectrum.length; i++) spectrum[i] = i < 6 ? bass * (0.8 + 0.2 * kick) : 60;
  };
  assert.ok(run(10, level(240), detector).state.power > 0.7);
  assert.ok(run(8, level(130), detector).state.power < 0.25);
  assert.ok(run(3, level(240), detector).state.power > 0.7);
});
