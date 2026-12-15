const test = require('node:test');
const assert = require('node:assert');
const { createSpotifyLine } = require('../lib/spotify-line');

const track = (letter) => ({ uri: `spotify:track:${letter}`, title: `Song ${letter}`, by: 'Band' });

// A Spotify with its own queue in front of the playlist; `lag` hides a queued track for a few looks.
function fakeSpotify({ playlist = ['spotify:track:p1', 'spotify:track:p2'], lag = 0 } = {}) {
  const queue = [];
  const played = [];
  let hidden = 0;
  const spotify = {
    queue, played,
    account: {
      async queueTrack(uri) { queue.push(uri); hidden = lag; return true; },
      async queuedUris() {
        if (hidden > 0) { hidden--; return [...queue.slice(0, -1), ...playlist]; }
        return [...queue, ...playlist];
      }
    },
    async skip() { played.push(queue.length ? queue.shift() : playlist.shift()); },
    async play() {}
  };
  return spotify;
}

function setup(options) {
  const spotify = fakeSpotify(options);
  let time = 0;
  const line = createSpotifyLine({ ...spotify, wait: async (ms) => { time += ms; }, now: () => time });
  return { spotify, line };
}

test('waits for Spotify to know the track before skipping', async () => {
  const { spotify, line } = setup({ lag: 3 });
  assert.strictEqual(await line.jump(track('a')), 'ok');
  assert.deepStrictEqual(spotify.played, ['spotify:track:a']);
});

test('queues a track once', async () => {
  const { spotify, line } = setup();
  await Promise.all([line.add(track('a')), line.add(track('a'))]);
  assert.deepStrictEqual(spotify.queue, ['spotify:track:a']);
  assert.strictEqual(await line.jump(track('a')), 'ok');
  assert.deepStrictEqual(spotify.played, ['spotify:track:a']);
});

test('skips to the chosen track and queues what it passed again', async () => {
  const { spotify, line } = setup();
  await line.add(track('a'));
  await line.add(track('b'));
  assert.strictEqual(await line.jump(track('c')), 'ok');
  assert.strictEqual(spotify.played.at(-1), 'spotify:track:c');
  assert.deepStrictEqual(spotify.queue, ['spotify:track:a', 'spotify:track:b']);
});

test('a track that is also in the playlist is not mistaken for the queued one', async () => {
  const { spotify, line } = setup({ playlist: ['spotify:track:p1', 'spotify:track:a'], lag: 2 });
  assert.strictEqual(await line.jump(track('a')), 'ok');
  assert.deepStrictEqual(spotify.played, ['spotify:track:a']);
});

test('does not skip when the track does not show up', async () => {
  const { spotify, line } = setup({ lag: 100 });
  assert.strictEqual(await line.jump(track('a')), 'waiting');
  assert.deepStrictEqual(spotify.played, []);
  assert.strictEqual(line.has('spotify:track:a'), true);
});

test('forgets a track once it has started', async () => {
  const { line } = setup();
  await line.add(track('a'));
  line.started({ title: 'Something else', artist: 'Band' });
  assert.strictEqual(line.has('spotify:track:a'), true);
  line.started({ title: 'song A', artist: 'Band' });
  assert.deepStrictEqual(line.list(), []);
});

test('forgets a request that was filed under the name of the guest', async () => {
  const { line } = setup();
  await line.add({ uri: 'spotify:track:a', title: 'Everlong', by: 'de tv' });
  line.started({ title: 'Everlong', artist: 'Foo Fighters' });
  assert.deepStrictEqual(line.list(), []);
});

test('forgets a track whose title Spotify writes a little longer', async () => {
  const { line } = setup();
  await line.add({ uri: 'spotify:track:a', title: 'Everlong', by: 'Foo Fighters' });
  line.started({ title: 'Everlong - Remastered 2011', artist: 'Foo Fighters' });
  assert.deepStrictEqual(line.list(), []);
});

test('keeps the other track when two in the line share a title', async () => {
  const { line } = setup();
  await line.add({ uri: 'spotify:track:a', title: 'Intro', by: 'Band One' });
  await line.add({ uri: 'spotify:track:b', title: 'Intro', by: 'Band Two' });
  line.started({ title: 'Intro', artist: 'Band Two' });
  assert.deepStrictEqual(line.list().map((entry) => entry.uri), ['spotify:track:a']);
});
