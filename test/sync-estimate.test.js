const test = require('node:test');
const assert = require('node:assert');
const { createEstimator, parseLrc, parseCaptions, matchLyrics, pickLyrics, sponsorOffset, guessOffset, orderTracks } = require('../lib/sync-estimate');

// Invented lines, so no real lyrics are needed.
const VERSE = ['the yellow kettle sings at dawn', 'my bicycle has seven wheels', 'we painted all the windows green',
  'a sleepy walrus reads the news', 'there is a ladder to the moon', 'bring me soup before the rain'];
const CHORUS = 'oh the pancakes never stop';
const song = [...VERSE.slice(0, 3), CHORUS, CHORUS, ...VERSE.slice(3), CHORUS].map((text, i) => ({ time: 10 + i * 4, text }));
const lrc = song.map(({ time, text }) => `[00:${time.toFixed(2)}] ${text}`).join('\n');
const captionJson = (shift, lines = song) => ({
  events: lines.map(({ time, text }) => ({ tStartMs: (time + shift) * 1000, dDurationMs: 3500, segs: [{ utf8: `♪ ${text} ♪` }] }))
});

test('lrc lines are read with their times, also when a line has two', () => {
  assert.deepEqual(parseLrc('[00:12.50][01:00.00] Héllo, you\n[00:20.00]\nno stamp'),
    [{ time: 12.5, words: ['hello', 'you'] }, { time: 60, words: ['hello', 'you'] }]);
});

test('automatic captions keep their word times and skip descriptions', () => {
  const result = parseCaptions({ events: [
    { tStartMs: 1000, segs: [{ utf8: '[Music]' }] },
    { tStartMs: 2000, dDurationMs: 2000, segs: [{ utf8: 'yellow' }, { utf8: ' kettle', tOffsetMs: 500 }] },
    { tStartMs: 3000, segs: [{ utf8: '\n' }] }
  ] });
  assert.deepEqual(result, [{ word: 'yellow', time: 2 }, { word: 'kettle', time: 2.5 }]);
});

test('the shift is found behind a long intro', () => {
  const result = matchLyrics(parseLrc(lrc), parseCaptions(captionJson(48)));
  assert.ok(Math.abs(result.offset - 48) < 0.5);
  assert.ok(result.confidence > 0.8);
});

test('the shift survives misheard words and missing lines', () => {
  const heard = song.filter((line, i) => i !== 2 && i !== 6).map((line) => ({ ...line, text: line.text.replace('windows', 'widows').replace('walrus', 'walls') }));
  assert.ok(Math.abs(matchLyrics(parseLrc(lrc), parseCaptions(captionJson(-3, heard))).offset + 3) < 0.5);
});

test('a repeated chorus alone or unrelated captions give no answer', () => {
  const chorus = song.filter((line) => line.text === CHORUS);
  assert.equal(matchLyrics(parseLrc(lrc), parseCaptions(captionJson(20, chorus))), null);
  const other = song.map((line, i) => ({ ...line, text: `completely different words number ${i}` }));
  assert.equal(matchLyrics(parseLrc(lrc), parseCaptions(captionJson(0, other))), null);
});

test('only lyrics of a version with the same length are used', () => {
  const versions = [{ id: 1, duration: 260, syncedLyrics: 'x' }, { id: 2, duration: 232, syncedLyrics: 'x' }, { id: 3, duration: 231, syncedLyrics: null }];
  assert.deepEqual(pickLyrics(versions, 231).map((v) => v.id), [2]);
});

const segment = (from, to, extra = {}) => ({ category: 'music_offtopic', segment: [from, to], votes: 1, videoDuration: 300, ...extra });

test('the non-music before the music is the shift', () => {
  assert.deepEqual(sponsorOffset([segment(0, 30), segment(30, 40), segment(280, 300)], 300, 240), { offset: 40, confidence: 0.85 });
  assert.equal(sponsorOffset([segment(5, 25)], 300, 280).offset, 20);
  assert.equal(sponsorOffset([segment(280, 300)], 300, 280).offset, 0);
});

test('downvoted segments and those of another upload are ignored', () => {
  assert.equal(sponsorOffset([segment(0, 30, { votes: -2 }), segment(0, 20, { videoDuration: 250 })], 300, 270), null);
});

test('a guess from the lengths aligns the start and is less sure the more they differ', () => {
  assert.deepEqual(guessOffset(233, 232), { offset: 0, confidence: 0.7 });
  assert.ok(guessOffset(240, 232).confidence > guessOffset(300, 232).confidence);
  assert.equal(guessOffset(300, 232).offset, 0);
  assert.equal(guessOffset(0, 232), null);
});

test('at most one written and one automatic caption track are tried', () => {
  const tracks = [{ language: 'de' }, { language: 'fr' }, { language: 'fr', isAutomatic: true }];
  assert.deepEqual(orderTracks(tracks), [tracks[1], tracks[2]]);
});

const track = { artist: 'Band', title: 'Song', duration: 60 };
const video = { id: 'abc', title: 'Band - Song', duration: 110 };
const network = (changes = {}) => {
  const calls = [];
  return {
    calls,
    fetchJson: async (url) => { calls.push(url); return url.includes('lrclib') ? [{ duration: 60, syncedLyrics: lrc }] : null; },
    captionTracks: async () => [{ url: 'captions', language: 'en' }],
    fetchCaptions: async () => captionJson(40),
    ...changes
  };
};

test('lyrics come first and the answer is remembered', async () => {
  const fake = network();
  const estimate = createEstimator(fake);
  const result = await estimate(track, video);
  assert.equal(result.source, 'lyrics');
  assert.ok(Math.abs(result.offset - 40) < 0.5);
  await estimate(track, video);
  assert.equal(fake.calls.length, 1);
});

test('without captions SponsorBlock is asked, without naming the video', async () => {
  const fake = network({ captionTracks: async () => [] });
  fake.fetchJson = async (url) => {
    fake.calls.push(url);
    return url.includes('lrclib') ? [] : [{ videoID: 'abc', segments: [segment(0, 50, { videoDuration: 110 })] }];
  };
  assert.deepEqual(await createEstimator(fake)(track, video), { offset: 50, source: 'sponsorblock', confidence: 0.85 });
  assert.ok(!fake.calls.some((url) => url.includes('abc')));
});

test('after a refusal captions are left alone, and it never throws', async (t) => {
  t.mock.method(console, 'error', () => {});
  let asked = 0, time = 0;
  const fake = network({
    captionTracks: async () => { asked += 1; return [{ url: 'captions' }]; },
    fetchCaptions: async () => { throw Object.assign(new Error('HTTP 429'), { status: 429 }); }
  });
  const estimate = createEstimator(fake, () => time);
  assert.equal((await estimate(track, video)).source, 'estimate');
  await estimate(track, video);
  assert.equal(asked, 1);
  time = 31 * 60000;
  await estimate(track, video);
  assert.equal(asked, 2);
});

test('missing input or a dead network gives null or a guess', async (t) => {
  t.mock.method(console, 'error', () => {});
  const dead = async () => { throw new Error('offline'); };
  const estimate = createEstimator({ fetchJson: dead, captionTracks: dead, fetchCaptions: dead });
  assert.equal(await estimate(null, null), null);
  assert.equal((await estimate(track, video)).source, 'estimate');
  assert.equal(await estimate({ ...track, duration: 0 }, video), null);
});
