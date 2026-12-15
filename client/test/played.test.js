const test = require('node:test');
const assert = require('node:assert');
const { collapsePlayed, matchPlayed } = require('../renderer/played');

test('lists tonight newest first and a repeat in a row once', () => {
  const entries = [{ title: 'A', artist: 'X' }, { title: 'B', artist: 'Y' }, { title: 'B', artist: 'Y' }, { title: 'A', artist: 'X' }];
  assert.deepStrictEqual(collapsePlayed(entries).map((entry) => entry.title), ['A', 'B', 'A']);
});

test('finds the same song again, not another one', () => {
  const songs = [{ id: '1', title: 'Paranoia', channel: 'Iemand Anders' }, { id: '2', title: 'Paranoia', channel: 'Fresku' }];
  assert.strictEqual(matchPlayed({ title: 'Paranoia', artist: 'Fresku' }, songs).id, '2');
  assert.strictEqual(matchPlayed({ title: 'Gerrit', artist: 'Opgezwolle' }, songs), null);
});

test('finds a YouTube result that names the artist in its title', () => {
  const songs = [{ id: 'v', title: 'Fresku - Paranoia (official)', channel: 'TopNotch' }];
  assert.strictEqual(matchPlayed({ title: 'Paranoia', artist: 'Fresku' }, songs).id, 'v');
});

test('looks a request up by its title alone', () => {
  const songs = [{ id: 'v', title: 'Never Gonna Give You Up', channel: 'Rick Astley' }];
  assert.strictEqual(matchPlayed({ title: 'Never Gonna Give You Up', artist: 'aangevraagd door Sam' }, songs).id, 'v');
});
