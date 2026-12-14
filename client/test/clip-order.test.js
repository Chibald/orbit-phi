const test = require('node:test');
const assert = require('node:assert');
const { orderClips } = require('../renderer/clip-order');
const { knownClips, scoreOf, wasPlayedThrough } = require('../renderer/clip-score');
const { createStillCheck, isStillPicture, isStillSequence } = require('../lib/still-check');
const { selectClips } = require('../lib/clip-selection');

const clip = (id, match = true) => ({ id, match });
const ids = (clips) => clips.map((each) => each.id);

test('still pictures are never shown, and not replaced by another song', () => {
  const clips = [clip('a'), clip('b'), clip('c', false)];
  assert.deepEqual(ids(orderClips(clips, {}, new Set(['a']))), ['b', 'c']);
  assert.deepEqual(orderClips(clips, {}, new Set(['a', 'b'])), []);
  assert.deepEqual(ids(orderClips([clip('c', false), clip('d', false)], {}, new Set(['c']))), ['d']);
});

test('thumbs decide: rejected never, approved first', () => {
  const clips = [clip('a'), clip('b'), clip('c', false)];
  assert.deepEqual(ids(orderClips(clips, { a: { rating: 'down' }, c: { rating: 'up' } }, new Set(['c']))), ['c', 'b']);
});

test('two nearly equal preview frames mean a still picture', () => {
  assert.equal(isStillPicture([[0, 0], [90, 90], [91, 90]]), true);
  assert.equal(isStillPicture([[0, 0], [40, 40], [90, 90]]), false);
});

test('a video whose preview frames cannot be read is not called still', async () => {
  const check = createStillCheck((bytes) => bytes, async () => [], async () => ({ ok: false }));
  assert.deepEqual(await check(['abcdefghijk', 'not an id']), []);
});

test('a remix only matches a video of that remix, and a dated recording does not match', () => {
  const video = (id, title) => ({ id, title, channel: 'x', duration: 300 });
  const found = selectClips({ artist: 'Pendulum', title: 'Hold Your Colour - Noisia Remix', duration: 300 },
    [video('a', 'Pendulum - Hold Your Colour (Extended Bipolar Mix)'), video('b', 'Pendulum - Hold Your Colour (Noisia Remix)')]);
  assert.equal(found.find((each) => each.id === 'b').match, true);
  assert.notEqual(found.find((each) => each.id === 'a')?.match, true);
  const dated = selectClips({ artist: 'DuvelDuvel', title: 'Wie Is Ut?', duration: 260 }, [video('c', 'duvelduvel - wie is ut? in annabel 2 nov 2015')]);
  assert.notEqual(dated[0]?.match, true);
});

test('a slideshow with mostly equal scrubbing frames is still', () => {
  const frame = (value) => [value, value];
  assert.equal(isStillSequence([1, 1, 2, 2, 2, 90, 90, 90].map(frame)), true);
  assert.equal(isStillSequence([0, 30, 60, 61, 90, 120, 150, 180].map(frame)), false);
});

test('within the same song the clip with the most points comes first', () => {
  const clips = [{ id: 'a', match: true, score: 20 }, { id: 'b', match: true, score: 16 }, { id: 'c', match: false, score: 40 }];
  assert.deepEqual(ids(orderClips(clips, {}, new Set())), ['a', 'b', 'c']);
  assert.deepEqual(ids(orderClips(clips, { b: { points: 5 } }, new Set())), ['b', 'a', 'c']);
  assert.deepEqual(ids(orderClips(clips, { a: { points: -8 } }, new Set())), ['b', 'a', 'c']);
});

test('a clip counts as played through when it was seen until the end of the song', () => {
  assert.equal(wasPlayedThrough({ progress: 0.95, seenSeconds: 120 }), true);
  assert.equal(wasPlayedThrough({ progress: 0.5, seenSeconds: 120 }), false);
  assert.equal(wasPlayedThrough({ progress: 0.95, seenSeconds: 5 }), false);
  assert.equal(scoreOf({ score: 3 }, { points: 5, rating: 'up' }), 18);
});

test('only proven clips that still exist are replayed without searching', () => {
  const profile = (extra) => ({ duration: 200, match: true, points: 0, rating: '', source: 'estimate', ...extra });
  const known = knownClips({
    watched: profile({ points: 5 }), approved: profile({ rating: 'up', match: false }), byEar: profile({ source: 'audio' }),
    guessed: profile({}), pushedAway: profile({ source: 'manual', points: -4 }), rejected: profile({ points: 5, rating: 'down' }),
    removed: profile({ points: 9, gone: true }), old: { points: 9, match: true }
  });
  assert.deepEqual(ids(known), ['approved', 'watched', 'byEar']);
  assert.deepEqual(orderClips([clip('a'), clip('b')], { a: { gone: true } }, new Set()).map((each) => each.id), ['b']);
});
