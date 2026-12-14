const test = require('node:test');
const assert = require('node:assert');
const { findOffset, loudness, bandLevels, resample, MIN_CONFIDENCE } = require('../renderer/audio-align');

// Repeatable random numbers.
function random(seed) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

// A made-up song: hits at uneven moments on top of passages that are louder or quieter.
function song(seed, seconds) {
  const next = random(seed);
  const hits = [], passages = [];
  for (let time = 0; time < seconds; time += 0.15 + next() * 0.6) hits.push({ time, strength: 0.2 + next() });
  for (let time = 0; time < seconds; time += 8) passages.push(0.1 + next() * 0.3);
  return (time) => passages[Math.floor(time / 8)] + hits.reduce((sum, hit) => (time >= hit.time && time < hit.time + 0.6 ? sum + hit.strength * Math.exp(-(time - hit.time) * 8) : sum), 0);
}

// Samples at uneven moments, like a timer in the browser.
function record(sound, from, to, { shift = 0, noise = 0, gain = 1, seed = 7 } = {}) {
  const next = random(seed);
  const envelope = [];
  for (let time = from; time < to; time += 0.02 + next() * 0.015) {
    envelope.push({ time: time + shift, value: Math.max(0, (sound(time) + (next() - 0.5) * noise) * gain) });
  }
  return envelope;
}

const music = song(12, 120);

test('loudness is the root mean square', () => {
  assert.equal(loudness(new Float32Array([0.5, -0.5])), 0.5);
  assert.equal(loudness([]), 0);
});

test('a hole in the recording stays unknown', () => {
  const { values } = resample([{ time: 0, value: 1 }, { time: 0.1, value: 1 }, { time: 2, value: 1 }]);
  assert.equal(values[1], 1);
  assert.ok(Number.isNaN(values[20]));
});

test('finds a long intro, despite noise and another volume', () => {
  const spotify = record(music, 0, 60, { noise: 0.1 });
  // The clip plays the same music 47.3 seconds later, quieter and noisier.
  const clip = record(music, 20, 45, { shift: 47.3, noise: 0.25, gain: 0.3, seed: 99 });
  const result = findOffset(spotify, clip);
  assert.ok(Math.abs(result.offset - 47.3) < 0.08, `offset ${result.offset}`);
  assert.ok(result.confidence >= MIN_CONFIDENCE, `confidence ${result.confidence}`);
});

test('finds a clip that starts before the track does', () => {
  const result = findOffset(record(music, 10, 70), record(music, 20, 40, { shift: -6.2, seed: 3 }));
  assert.ok(Math.abs(result.offset + 6.2) < 0.08, `offset ${result.offset}`);
});

test('different music gives no confidence', () => {
  const result = findOffset(record(music, 0, 60), record(song(555, 120), 20, 45, { seed: 4 }));
  assert.ok(result.confidence < MIN_CONFIDENCE, `confidence ${result.confidence}`);
});

test('a loop that repeats itself gives no confidence', () => {
  const bar = song(5, 8);
  const loop = (time) => bar(time % 2);
  const result = findOffset(record(loop, 0, 60), record(loop, 20, 40, { seed: 8 }));
  assert.ok(result.confidence < MIN_CONFIDENCE, `confidence ${result.confidence}`);
});

test('too little sound or silence is not an answer', () => {
  assert.equal(findOffset(record(music, 0, 60), record(music, 20, 24)), null);
  assert.equal(findOffset([], []), null);
  const silence = record(() => 0, 0, 30);
  assert.equal(findOffset(silence, silence).confidence, 0);
});

test('loudness per band separates low from high', () => {
  const decibels = new Float32Array(1024).fill(-Infinity);
  decibels[3] = -20; // about 65 Hz at 44.1 kHz
  const levels = bandLevels(decibels, 44100);
  assert.equal(levels.length, 6);
  assert.ok(levels[0] > 0);
  assert.equal(levels[5], 0);
});

test('bands tell apart verses that are equally loud', () => {
  // The same total loudness, but another tone: only the bands show which moment this is.
  const tone = song(31, 120), beat = song(32, 8);
  const bands = (time) => {
    const share = Math.min(0.95, tone(time));
    return [beat(time % 4) * share, beat(time % 4) * (1 - share)];
  };
  const sample = (from, to, shift) => {
    const envelope = [];
    for (let time = from; time < to; time += 0.03) envelope.push({ time: time + shift, value: bands(time) });
    return envelope;
  };
  const result = findOffset(sample(0, 80, 0), sample(30, 55, 12));
  assert.ok(Math.abs(result.offset - 12) < 0.08, `offset ${result.offset}`);
  assert.ok(result.confidence >= MIN_CONFIDENCE, `confidence ${result.confidence}`);
});

test('takes an older piece of the clip while it keeps running along', () => {
  const { takePiece } = require('../renderer/audio-align');
  const samples = Array.from({ length: 41 }, (_, time) => ({ time }));
  assert.equal(takePiece(samples, 20, 25), null);
  assert.equal(samples.length, 41);
  const piece = takePiece(samples, 30, 25);
  assert.equal(piece.length, 31);
  assert.equal(samples[0].time, 31);
});
