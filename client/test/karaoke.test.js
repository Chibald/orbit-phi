const test = require('node:test');
const assert = require('node:assert');
const { createLyrics, parseLines } = require('../lib/lyrics');
const { lineAt, view } = require('../renderer/karaoke-lines');

const LRC = '[ar:Test]\n[00:05.00] eerste regel\n[00:10.50]\n[01:02.00][00:20.00] refrein';

test('reads timed lines and keeps the pauses', () => {
  assert.deepStrictEqual(parseLines(LRC).map((line) => [line.time, line.text]),
    [[5, 'eerste regel'], [10.5, ''], [20, 'refrein'], [62, 'refrein']]);
});

test('follows the song', () => {
  const lines = parseLines(LRC);
  assert.strictEqual(lineAt(lines, 0), -1);
  assert.strictEqual(lineAt(lines, 4.8), 0);
  assert.strictEqual(lineAt(lines, 11), 1);
});

test('shows nothing while there is only music', () => {
  const lines = parseLines('[00:20.00] een\n[00:23.00] twee\n[00:26.00]\n[00:50.00] los\n[00:55.00]\n[01:20.00] slot');
  const texts = (position) => view(lines, position)?.map((row) => row.text) ?? null;
  assert.strictEqual(texts(5), null);
  assert.deepStrictEqual(texts(18.5), ['', '', 'een', 'twee', '']);
  assert.deepStrictEqual(texts(21), ['', 'een', 'twee', '', '']);
  assert.strictEqual(texts(30), null);
  assert.deepStrictEqual(texts(51), ['', 'los', '', '', '']);
  assert.strictEqual(texts(60), null);
  assert.strictEqual(texts(95), null);
});

test('picks the version of the same length and asks once', async () => {
  let asked = 0;
  const get = createLyrics({ fetch: async () => {
    asked += 1;
    return { ok: true, json: async () => [{ duration: 300, syncedLyrics: '[00:01.00] lang' }, { duration: 201, syncedLyrics: '[00:01.00] goed' }] };
  } });
  assert.strictEqual((await get('Testband', 'Liedje', 200))[0].text, 'goed');
  await get('Testband', 'Liedje', 200);
  assert.strictEqual(asked, 1);
});
