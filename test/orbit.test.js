const test = require('node:test');
const assert = require('node:assert');
const { selectClips } = require('../lib/clip-selection');
const { seekTarget, shouldReturnToSpotify, livePosition, nextLead } = require('../renderer/clip-sync');
const { buildWifiString } = require('../lib/wifi-qr');
const { parseMacState, macCommand } = require('../lib/spotify');

const track = { artist: 'Stromae', title: 'Papaoutai', duration: 232 };
const video = (id, title, channel = 'StromaeVEVO', duration = 233) => ({ id, title, channel, duration });

test('a clip by the artist with a matching length wins', () => {
  const result = selectClips(track, [
    video('live', 'Stromae - Papaoutai (Live)'),
    video('other', 'Stromae - Formidable'),
    video('best', 'Stromae - Papaoutai (Official Video)')
  ]);
  assert.equal(result[0].id, 'best');
  assert.equal(result[0].match, true);
  assert.equal(result.find((v) => v.id === 'other').match, false);
});

test('real clips come before still pictures, and those before performances', () => {
  const result = selectClips(track, [
    video('festival', 'Stromae - Papaoutai (Pinkpop 09-06-2014)', 'WMVEVO', 238),
    video('dated', 'Stromae - Papaoutai Paris 12.07.2014', 'Fan'),
    video('lyrics', 'Stromae - Papaoutai (Lyrics)', 'Words'),
    video('other', 'Stromae - Formidable (Official Video)'),
    video('clip', 'Stromae - Papaoutai (Official Video)')
  ]);
  assert.deepEqual(result.map((v) => v.id), ['clip', 'lyrics', 'other', 'dated', 'festival']);
  assert.deepEqual(result.filter((v) => v.match).map((v) => v.id), ['clip', 'lyrics']);
});

test('a word from the Spotify title or artist is not held against a video', () => {
  const [result] = selectClips({ artist: 'Stromae', title: 'Festival', duration: 232 }, [video('a', 'Stromae - Festival')]);
  assert.equal(result.match, true);
});

test('a long track may have a long video', () => {
  const result = selectClips({ artist: 'Stromae', title: 'Papaoutai', duration: 700 }, [video('a', 'Stromae - Papaoutai', 'Stromae', 702)]);
  assert.equal(result[0].match, true);
});

test('other artists, long mixes and duplicates are dropped', () => {
  const result = selectClips(track, [
    video('a', 'Iemand anders - Papaoutai', 'Iemand'),
    video('b', 'Stromae - 2 uur mix', 'x', 7200),
    video('c', 'Stromae - Papaoutai'), video('c', 'Stromae - Papaoutai')
  ]);
  assert.deepEqual(result.map((v) => v.id), ['c']);
});

test('suffixes in the Spotify title do not matter', () => {
  const result = selectClips({ artist: 'Daft Punk, Pharrell Williams', title: 'Get Lucky (feat. Pharrell Williams) - Radio Edit', duration: 248 },
    [video('a', 'Daft Punk - Get Lucky (Official Audio)', 'Daft Punk', 248)]);
  assert.equal(result[0].match, true);
});

test('seeks only on real drift, and not too often', () => {
  const base = { spotify: 60, player: 60.4, offset: 0, clipDuration: 200, now: 10000, lastSeek: 0 };
  assert.equal(seekTarget(base), null);
  assert.equal(seekTarget({ ...base, player: 50 }), 60);
  assert.equal(seekTarget({ ...base, player: 50, lastSeek: 8000 }), null);
  assert.equal(seekTarget({ ...base, player: 50, offset: 2 }), 62);
  assert.equal(seekTarget({ ...base, spotify: 300, player: 50 }), null);
});

test('Spotify gets the sound back after the clip or one extra minute', () => {
  assert.equal(shouldReturnToSpotify({ ended: true, position: 1, trackDuration: 200 }), true);
  assert.equal(shouldReturnToSpotify({ ended: false, position: 230, trackDuration: 200 }), false);
  assert.equal(shouldReturnToSpotify({ ended: false, position: 261, trackDuration: 200 }), true);
  assert.equal(shouldReturnToSpotify({ ended: false, position: 90, trackDuration: 0 }), false);
});

test('wifi string escapes special characters', () => {
  assert.equal(buildWifiString({ ssid: 'a;b', password: 'p:"q', security: 'wpa' }), 'WIFI:T:WPA;S:a\\;b;P:p\\:\\"q;;');
  assert.equal(buildWifiString({ ssid: 'open', security: 'open' }), 'WIFI:T:nopass;S:open;;');
});

test('parses macOS Spotify output with a decimal comma', () => {
  const state = parseMacState(['playing', 'Titel', 'Artiest', '232000', '12,5', 'https://x/y.jpg'].join('\u001f'));
  assert.deepEqual([state.playing, state.duration, state.position], [true, 232, 12.5]);
  assert.equal(parseMacState('').available, false);
});

test('interviews and backing tracks are never shown', () => {
  const result = selectClips(track, [
    video('talk', 'Stromae talks about Papaoutai'),
    video('backing', 'Stromae - Papaoutai (Backing Track)'),
    video('clip', 'Stromae - Papaoutai (Official Video)')
  ]);
  assert.deepEqual(result.map((v) => v.id), ['clip']);
});

test('the Spotify position keeps counting between readings, but not while paused', () => {
  assert.equal(livePosition({ position: 10, playing: true, readAt: 1000 }, 1400), 10.4);
  assert.equal(livePosition({ position: 10, playing: false, readAt: 1000 }, 1400), 10);
});

test('the lead grows when the clip lands behind, shrinks when ahead, and ignores jumps', () => {
  assert.ok(nextLead(1, 1) > 1);
  assert.ok(nextLead(1, -1) < 1);
  assert.equal(nextLead(1, -30), 1);
  assert.equal(nextLead(4, 5), 4);
});

test('the official video beats an upload with exactly the same length', () => {
  const result = selectClips(track, [
    video('upload', 'Stromae - Papaoutai', 'iemand', 232),
    video('official', 'Stromae - Papaoutai (OFFICIAL VIDEO) HQ', 'iemand', 263)
  ]);
  assert.equal(result[0].id, 'official');
});

test('album uploads with a still picture rank below a real video', () => {
  const result = selectClips(track, [
    video('numbered', "Stromae - 'Papaoutai' #6 Racine Carrée", 'iemand', 232),
    video('topic', 'Papaoutai', 'Stromae - Topic', 232),
    video('clip', 'Stromae - Papaoutai', 'iemand', 263)
  ]);
  assert.equal(result[0].id, 'clip');
});

test('Spotify commands on a Mac', () => {
  assert.equal(macCommand('previous', 0), 'previous track');
  assert.equal(macCommand('seek', 42), 'set player position to 42');
  assert.equal(macCommand('pause', 0), 'pause');
});

test('another song only counts when it is surely the same artist', () => {
  const found = selectClips({ artist: 'BERRY', title: 'Blauw Brussel', duration: 180 }, [
    { id: 'a', title: 'Kitten Berry Crunch - "Dead Kitten Dance Party"', channel: 'Kitten Berry Crunch', duration: 90 },
    { id: 'b', title: 'Iets anders', channel: 'BERRY', duration: 180 },
    { id: 'c', title: 'BERRY - Blauw Brussel', channel: 'Label', duration: 182 }
  ]);
  assert.deepStrictEqual(found.map((clip) => clip.id), ['c', 'b']);
});

test('small drift is caught up by speed, until it is nearly gone', () => {
  const { playbackRate } = require('../renderer/clip-sync');
  assert.strictEqual(playbackRate(0.1, 1), 1);
  assert.strictEqual(playbackRate(0.4, 1), 1.25);
  assert.strictEqual(playbackRate(-0.4, 1), 0.75);
  assert.strictEqual(playbackRate(0.1, 1.25), 1.25);
  assert.strictEqual(playbackRate(0.05, 1.25), 1);
  assert.strictEqual(playbackRate(2, 1.25), 1);
});

test('snippets and recordings at a venue are not the clip of the song', () => {
  const found = selectClips({ artist: 'Sticks', title: 'Weg Kwijt', duration: 181 }, [
    { id: 'a', title: 'Sticks - Weg Kwijt @013', channel: 'x', duration: 181 },
    { id: 'b', title: 'Sticks - Weg Kwijt', channel: 'x', duration: 98 },
    { id: 'c', title: 'Sticks - Weg Kwijt', channel: 'x', duration: 183 }
  ]);
  assert.strictEqual(found[0].id, 'c');
  assert.deepStrictEqual(found.filter((clip) => clip.match).map((clip) => clip.id), ['c']);
});

test('a long silent capture is replaced by the simulation', () => {
  const { createSilenceWatch } = require('../renderer/beat');
  const isSilent = createSilenceWatch(3000);
  const silence = new Uint8Array(4);
  assert.equal(isSilent(silence, 0, true), false);
  assert.equal(isSilent(silence, 2999, true), false);
  assert.equal(isSilent(silence, 3000, true), true);
  assert.equal(isSilent(new Uint8Array([0, 9]), 3100, true), false);
  assert.equal(isSilent(silence, 3200, true), false);
  assert.equal(isSilent(silence, 9000, false), false, 'a pause is no broken capture');
});
