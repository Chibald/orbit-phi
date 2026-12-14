const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const createProfiles = require('../lib/profiles');

const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-'));

test('a less trustworthy source never overrides a manual shift', () => {
  const profiles = createProfiles(folder());
  assert.equal(profiles.setOffset('a|b', 'v1', { offset: 3, source: 'manual' }), true);
  assert.equal(profiles.setOffset('a|b', 'v1', { offset: 30, source: 'estimate' }), false);
  assert.equal(profiles.forTrack('a|b').v1.offset, 3);
});

test('ratings are kept after a restart and can be removed', () => {
  const where = folder();
  createProfiles(where).rate('a|b', 'v1', 'down', { title: 'clip' });
  const again = createProfiles(where);
  assert.equal(again.list()[0].rating, 'down');
  again.remove('a|b', 'v1');
  assert.deepEqual(createProfiles(where).list(), []);
});

test('the details needed to replay a clip are kept, and a removed video is marked', () => {
  const profiles = createProfiles(require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'orbit-profiles-')));
  profiles.setOffset('a|b', 'abcdefghijk', { offset: 1.5, source: 'audio', title: 'A - B', duration: 201, match: true, score: 16 });
  profiles.markGone('a|b', 'abcdefghijk');
  const saved = profiles.forTrack('a|b').abcdefghijk;
  assert.deepEqual([saved.duration, saved.match, saved.score, saved.offset, saved.gone], [201, true, 16, 1.5, true]);
});
