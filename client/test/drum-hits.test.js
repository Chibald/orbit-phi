const test = require('node:test');
const assert = require('node:assert');
const { createDrumDetector } = require('../renderer/drum-hits');

const BIN_HZ = 48000 / 1024;
const FRAME_MS = 1000 / 60;
const BEAT_MS = 500;

const noise = (x) => {
  const value = Math.sin(x * 12.9898) * 43758.5453;
  return value - Math.floor(value);
};

// A bed of sound with the drums that are asked for: kick on every beat, snare on 2 and 4, hats between.
function groove({ kick = true, snare = true, hat = true, level = 1 } = {}) {
  return (spectrum, time) => {
    const beats = time / BEAT_MS;
    const inBeat = beats - Math.floor(beats);
    const low = kick ? Math.exp(-inBeat * 8) : 0;
    const clap = snare && Math.floor(beats) % 2 ? Math.exp(-inBeat * 9) : 0;
    const tick = hat ? Math.exp(-((beats + 0.5) % 1) * 14) : 0;
    for (let i = 0; i < spectrum.length; i++) {
      const hz = i * BIN_HZ;
      let value = 70 + 8 * noise(i + Math.floor(time / FRAME_MS));
      if (hz < 150) value += 150 * low;
      else if (hz < 450) value += 70 * clap;
      else if (hz >= 1500 && hz < 7000) value += 100 * clap;
      else if (hz >= 8000) value += 110 * tick;
      spectrum[i] = Math.min(255, value * level);
    }
  };
}

function run(seconds, fill, isPlaying = true) {
  const detector = createDrumDetector();
  const spectrum = new Uint8Array(512);
  const kicks = [], snares = [];
  for (let time = 0; time < seconds * 1000; time += FRAME_MS) {
    fill(spectrum, time);
    const hits = detector.update(spectrum, time, BIN_HZ, isPlaying);
    if (hits.kick) kicks.push(time);
    if (hits.snare) snares.push(time);
  }
  // The first seconds are for getting used to the song.
  return { kicks: kicks.filter((time) => time > 4000), snares: snares.filter((time) => time > 4000) };
}

const offBeat = (time) => Math.abs(time / BEAT_MS - Math.round(time / BEAT_MS)) * BEAT_MS;

test('finds every kick, right when it lands', () => {
  const { kicks } = run(20, groove({ snare: false, hat: false }));
  assert.ok(kicks.length >= 31 && kicks.length <= 33, `got ${kicks.length}`);
  for (const time of kicks) assert.ok(offBeat(time) <= FRAME_MS + 1);
});

test('tells the snare on two and four apart from the kick', () => {
  const { kicks, snares } = run(20, groove());
  assert.ok(kicks.length >= 31 && kicks.length <= 33, `kicks ${kicks.length}`);
  assert.ok(snares.length >= 15 && snares.length <= 17, `snares ${snares.length}`);
  for (const time of snares) assert.equal(Math.floor((time + FRAME_MS) / BEAT_MS) % 2, 1);
});

test('hi-hats are neither kick nor snare', () => {
  const { kicks, snares } = run(20, groove({ kick: false, snare: false }));
  assert.equal(kicks.length, 0);
  assert.equal(snares.length, 0);
});

test('hears the same hits when the music is soft', () => {
  const { kicks, snares } = run(20, groove({ level: 0.6 }));
  assert.ok(kicks.length >= 30, `kicks ${kicks.length}`);
  assert.ok(snares.length >= 14, `snares ${snares.length}`);
});

test('nothing while paused', () => {
  const { kicks, snares } = run(10, groove(), false);
  assert.equal(kicks.length + snares.length, 0);
});
