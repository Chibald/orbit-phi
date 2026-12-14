const test = require('node:test');
const assert = require('node:assert');

const MODULE_PATH = require.resolve('../lib/genre');
const UNKNOWN = { genre: null, mood: 'wave' };

// A fresh module per test, so the cache and the call limit start empty.
function load(t, fetchStub) {
  delete require.cache[MODULE_PATH];
  const fetchMock = t.mock.method(global, 'fetch', fetchStub);
  return { ...require(MODULE_PATH), fetchMock };
}

const reply = (results) => async () => ({ ok: true, json: async () => ({ results }) });
const song = (artistName, primaryGenreName) => ({ artistName, primaryGenreName });

test('moodForGenre maps English and Dutch genre names', () => {
  const { moodForGenre } = require('../lib/genre');
  const expected = {
    pulse: ['Dance', 'Electronic', 'Elektronisch', 'House', 'Techno'],
    spark: ['Rock', 'Hardrock', 'Metal', 'Punk', 'Alternative', 'Alternatieve muziek', 'Klassieke rock'],
    wave: ['Pop', 'Franse pop', 'Nederpop', 'Country', 'Onbekend', '', null, undefined],
    mist: ['Jazz', 'Classical', 'Klassiek', 'Ambient', 'Easy Listening', 'Singer/Songwriter', 'Singer-songwriter', 'New Age', 'Soundtrack', 'Soundtracks'],
    block: ['Hip-Hop/Rap', 'Hiphop/rap', 'Rap', 'R&B/Soul', 'Soul', 'Reggae', 'Dancehall', 'Alternative Rap'],
  };
  for (const [mood, genres] of Object.entries(expected)) {
    for (const genre of genres) assert.strictEqual(moodForGenre(genre), mood, String(genre));
  }
});

test('moodForGenre ignores words inside other words', () => {
  const { moodForGenre } = require('../lib/genre');
  for (const genre of ['Trap', 'Warehouse', 'Rockabilly', 'Soulful pop', 'Metallic']) {
    assert.strictEqual(moodForGenre(genre), 'wave', genre);
  }
});

test('findGenre searches the NL store for the main artist and short title', async (t) => {
  const { findGenre, fetchMock } = load(t, reply([song('Beyoncé', 'R&B/Soul')]));
  const found = await findGenre({ artist: 'Beyonce feat. JAY-Z', title: 'Crazy In Love - Remastered' });
  assert.deepStrictEqual(found, { genre: 'R&B/Soul', mood: 'block' });
  const [address, options] = fetchMock.mock.calls[0].arguments;
  const url = new URL(address);
  assert.strictEqual(url.origin + url.pathname, 'https://itunes.apple.com/search');
  assert.deepStrictEqual(Object.fromEntries(url.searchParams), { term: 'Beyonce Crazy In Love', entity: 'song', country: 'NL', limit: '5' });
  assert.ok(options.signal instanceof AbortSignal);
});

test('findGenre skips results by other artists', async (t) => {
  const { findGenre } = load(t, reply([song('Queens of the Stone Age', 'Rock'), song('QUEEN & David Bowie', 'Pop')]));
  assert.deepStrictEqual(await findGenre({ artist: 'Queen, David Bowie', title: 'Under Pressure' }), { genre: 'Pop', mood: 'wave' });
});

test('findGenre caps the input length', async (t) => {
  const { findGenre, fetchMock } = load(t, reply([]));
  await findGenre({ artist: 'a'.repeat(5000), title: 'b'.repeat(5000) });
  assert.strictEqual(new URL(fetchMock.mock.calls[0].arguments[0]).searchParams.get('term').length, 241);
});

test('findGenre caches a successful lookup', async (t) => {
  const { findGenre, fetchMock } = load(t, reply([song('Metallica', 'Metal')]));
  const first = await findGenre({ artist: 'Metallica', title: 'One' });
  first.mood = 'changed';
  assert.deepStrictEqual(await findGenre({ artist: 'METALLICA', title: 'one' }), { genre: 'Metal', mood: 'spark' });
  assert.strictEqual(fetchMock.mock.callCount(), 1);
});

test('findGenre drops the oldest entry when the cache is full', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  const { findGenre, fetchMock } = load(t, reply([song('Queen', 'Rock')]));
  for (let i = 0; i <= 200; i += 1) {
    t.mock.timers.tick(4000);
    await findGenre({ artist: 'Queen', title: `Song ${i}` });
  }
  await findGenre({ artist: 'Queen', title: 'Song 200' });
  assert.strictEqual(fetchMock.mock.callCount(), 201);
  await findGenre({ artist: 'Queen', title: 'Song 0' });
  assert.strictEqual(fetchMock.mock.callCount(), 202);
});

test('findGenre does not throw or cache on failure', async (t) => {
  const failures = {
    offline: async () => { throw new Error('offline'); },
    timeout: async () => { throw new DOMException('timeout', 'TimeoutError'); },
    'rate limit': async () => ({ ok: false, status: 403 }),
    'bad json': async () => ({ ok: true, json: async () => { throw new SyntaxError('bad'); } }),
    'no results field': async () => ({ ok: true, json: async () => ({}) }),
    'no match': reply([song('Someone Else', 'Rock')]),
  };
  for (const [name, failure] of Object.entries(failures)) {
    await t.test(name, async (s) => {
      const { findGenre, fetchMock } = load(s, failure);
      const track = { artist: 'Queen', title: 'Bohemian Rhapsody' };
      assert.deepStrictEqual(await findGenre(track), UNKNOWN);
      assert.deepStrictEqual(await findGenre(track), UNKNOWN);
      assert.strictEqual(fetchMock.mock.callCount(), 2);
    });
  }
});

test('findGenre does not search without an artist and title', async (t) => {
  const { findGenre, fetchMock } = load(t, reply([]));
  for (const track of [undefined, null, {}, { artist: 'Queen' }, { title: 'One' }, { artist: '!!!', title: '?' }]) {
    assert.deepStrictEqual(await findGenre(track), UNKNOWN);
  }
  assert.strictEqual(fetchMock.mock.callCount(), 0);
});

test('findGenre makes at most 20 calls a minute', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  const { findGenre, fetchMock } = load(t, reply([song('Queen', 'Rock')]));
  for (let i = 0; i < 20; i += 1) await findGenre({ artist: 'Queen', title: `Song ${i}` });
  assert.deepStrictEqual(await findGenre({ artist: 'Queen', title: 'Extra' }), UNKNOWN);
  assert.strictEqual(fetchMock.mock.callCount(), 20);
  t.mock.timers.tick(60000);
  assert.deepStrictEqual(await findGenre({ artist: 'Queen', title: 'Extra' }), { genre: 'Rock', mood: 'spark' });
});
