const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const createStore = require('../lib/store');
const { isSoon, createDirection } = require('../renderer/track-slide');
const { trackStatus } = require('../renderer/track-status');

const song = { duration: 200, position: 190, hasNext: true };

test('the next song is announced in the last 15 seconds', () => {
  assert.equal(isSoon(song), true);
  assert.equal(isSoon({ ...song, position: 184 }), false);
});

test('without a known next song or duration nothing is announced', () => {
  assert.equal(isSoon({ ...song, hasNext: false }), false);
  assert.equal(isSoon({ ...song, duration: 0 }), false);
});

test('dragging the timeline does not change the announcement', () => {
  assert.equal(isSoon({ ...song, isScrubbing: true, was: false }), false);
  assert.equal(isSoon({ ...song, position: 10, isScrubbing: true, was: true }), true);
});

test('going back to the previous song slides the other way', () => {
  const direction = createDirection();
  assert.equal(direction.visit('a'), 'forward');
  assert.equal(direction.visit('b'), 'forward');
  assert.equal(direction.visit('c'), 'forward');
  assert.equal(direction.visit('b'), 'back');
  assert.equal(direction.visit('a'), 'back');
  assert.equal(direction.visit('b'), 'forward');
});

test('the status icon follows what is going on', () => {
  const state = { who: 'spotify', playing: true, hasClip: true, clipNote: '' };
  assert.equal(trackStatus(state).icon, 'note');
  assert.equal(trackStatus({ ...state, playing: false }).icon, 'pause');
  assert.equal(trackStatus({ ...state, hasClipAudio: true, playing: false }).icon, 'sound');
  assert.equal(trackStatus({ ...state, visualsOnly: true }).icon, 'visual');
  assert.equal(trackStatus({ ...state, hasClip: false, clipNote: 'clip zoeken…' }).icon, 'search');
  assert.deepEqual(trackStatus({ ...state, hasClip: false, clipNote: 'geen clip gevonden' }), { icon: 'novideo', text: 'spotify · geen clip gevonden' });
});

test('a song chosen for visuals only is remembered', (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const store = createStore(folder);
  store.setVisualsOnly('artist|title', true);
  assert.equal(createStore(folder).isVisualsOnly('artist|title'), true);
  store.setVisualsOnly('artist|title', false);
  assert.equal(store.isVisualsOnly('artist|title'), false);
});
