const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createAutopilot, songKey } = require('../lib/autopilot');
const { normalizeStyles, artistsFor, linkPlaylist } = require('../lib/evening-styles');
const { createEvening } = require('../lib/evening');

const uri = (text) => `spotify:track:${text.replace(/\W/g, '').padEnd(22, 'x').slice(0, 22)}`;
const songs = (artist) => [1, 2, 3, 4, 5, 6].map((n) => ({ uri: uri(`${artist}${n}`), title: `${artist} lied ${n}`, artist }));
const account = (extra = {}) => ({
  tracksByArtist: async (name) => songs(name),
  playlistTracks: async () => songs('Uit de lijst'),
  status: () => ({ canControl: true, canReadPlaylists: true }),
  ...extra
});
const rock = (names, perArtist = 3) => () => ({ active: 'rock', tone: '', styles: [{ id: 'rock', perArtist, playlists: [], artists: names.map((name) => ({ name, tone: '' })) }] });
// Random numbers that are different every time but the same every run.
const dice = () => { let seed = 7; return () => (seed = (seed * 16807) % 2147483647) / 2147483647; };

test('the list fills with songs of the style, never twice the same artist in a row', async () => {
  const autopilot = createAutopilot({ account: account(), current: rock(['A', 'B', 'C']), history: () => [], random: dice() });
  await autopilot.refill();
  const list = autopilot.list();
  assert.equal(list.length, 5);
  assert.equal(new Set(list.map((track) => track.uri)).size, 5);
  assert.ok(list.every((track, i) => !i || track.artist !== list[i - 1].artist));
});

test('nothing that was played, asked for or taken out comes back', async () => {
  const played = [{ title: 'A lied 1 - Remastered 2011', artist: 'A' }];
  const asked = [{ title: 'B lied 1', artist: 'B' }];
  const autopilot = createAutopilot({ account: account(), current: rock(['A', 'B']), history: () => played, taken: () => asked, random: dice() });
  await autopilot.refill();
  const gone = autopilot.first();
  await autopilot.remove(gone.uri);
  const keys = autopilot.list().map(songKey);
  assert.ok(!keys.includes('a|a lied 1') && !keys.includes('b|b lied 1') && !keys.includes(songKey(gone)));
});

test('a song that starts playing leaves the list', async () => {
  const played = [];
  const autopilot = createAutopilot({ account: account(), current: rock(['A', 'B', 'C']), history: () => played, random: dice() });
  await autopilot.refill();
  const first = autopilot.first();
  played.push(first);
  assert.notEqual(autopilot.first().uri, first.uri);
});

test('one artist gets no more than its share, and without a style there is nothing', async () => {
  const two = createAutopilot({ account: account(), current: rock(['A', 'B'], 2), history: () => [], random: dice() });
  await two.refill();
  assert.equal(two.list().filter((track) => track.artist === 'A').length, 2);
  const off = createAutopilot({ account: account(), current: () => ({ active: '', styles: [] }), history: () => [] });
  await off.refill();
  assert.deepEqual(off.list(), []);
});

test('saved styles sit on top of the built-in ones and nonsense is dropped', () => {
  const state = normalizeStyles({ active: 'rock', tone: 'hard', styles: [{ id: 'rock', mood: 'disco', artists: [{ name: ' Tool ' }, { name: 'tool' }, { name: '' }, { name: 'Muse', tone: 'soft' }] }] });
  const style = state.styles[0];
  assert.deepEqual([state.active, state.tone, style.mood, style.perArtist], ['rock', 'hard', 'spark', 3]);
  assert.deepEqual(style.artists, [{ name: 'Tool', tone: '' }, { name: 'Muse', tone: 'soft' }]);
  assert.deepEqual(artistsFor(style, 'hard'), ['Tool']);
  assert.equal(normalizeStyles({ active: 'polka' }).active, '');
});

test('a playlist belongs to one style at a time', () => {
  const playlist = { id: 'p'.repeat(22), name: 'avond', count: 4 };
  let state = linkPlaylist(normalizeStyles({}), playlist, 'rock');
  state = linkPlaylist(state, playlist, 'nederhop');
  assert.deepEqual(state.styles.map((style) => style.playlists.length), [0, 1, 0, 0]);
  assert.deepEqual(linkPlaylist(state, playlist, '').styles.map((style) => style.playlists.length), [0, 0, 0, 0]);
});

test('the chosen style is remembered and another style gives another list', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-evening-'));
  const make = () => createEvening({ folder, account: account(), history: () => [], taken: () => [], random: dice() });
  const evening = make();
  evening.choose('nederhop');
  await evening.autopilot.refill();
  assert.equal(evening.view().suggestions.length, 5);
  assert.equal(make().view().active, 'nederhop');
  evening.choose('');
  assert.deepEqual(evening.view().suggestions, []);
});
