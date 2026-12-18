const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { BUILT_IN, cleanUrl, normalizeGames, isSameSite, createGames } = require('../lib/games');

const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-games-'));

test('only plain web addresses are accepted', () => {
  assert.strictEqual(cleanUrl('https://kurve.example.com/spel'), 'https://kurve.example.com/spel');
  assert.strictEqual(cleanUrl('  http://192.168.1.5:3000  '), 'http://192.168.1.5:3000/');
  for (const bad of ['', 'kurve', 'javascript:alert(1)', 'file:///etc/passwd', 'https://user:pw@example.com', null, 5]) assert.strictEqual(cleanUrl(bad), '');
});

test('the known games are always listed, with their own address unless one is saved', () => {
  assert.deepStrictEqual(normalizeGames({}).map((game) => [game.id, game.url, game.custom]), BUILT_IN.map((game) => [game.id, game.url, false]));
  assert.ok(BUILT_IN.every((game) => cleanUrl(game.url) === game.url));
  assert.strictEqual(normalizeGames({ urls: { 'kurve-phi': 'https://a.example.com/' } })[0].url, 'https://a.example.com/');
  assert.strictEqual(normalizeGames({ urls: { 'kurve-phi': 'nonsense' } })[0].url, BUILT_IN[0].url);
});

test('added games are checked: name, id and a usable address', () => {
  const saved = { custom: [{ id: 'custom-a', name: 'A', url: 'https://a.example.com' }, { id: 'kurve-phi', name: 'Dubbel', url: 'https://b.example.com' }, { id: 'custom-b', name: '', url: 'https://b.example.com' }, { id: 'nope', name: 'C', url: 'https://c.example.com' }] };
  assert.deepStrictEqual(normalizeGames(saved).filter((game) => game.custom).map((game) => game.id), ['custom-a']);
});

test('a game may move around on its own site but not leave it', () => {
  assert.ok(isSameSite('https://a.example.com/x', 'https://a.example.com/y?z=1'));
  assert.ok(!isSameSite('https://a.example.com/x', 'https://b.example.com/'));
  assert.ok(!isSameSite('https://a.example.com/x', 'nonsense'));
});

test('addresses are saved per game and an empty one clears it', () => {
  const games = createGames(folder());
  assert.deepStrictEqual(games.setUrl('kurve-phi', 'https://a.example.com/'), games.list());
  assert.strictEqual(games.urlOf('kurve-phi'), 'https://a.example.com/');
  assert.strictEqual(games.setUrl('kurve-phi', 'not an address'), null);
  assert.strictEqual(games.setUrl('nope', 'https://a.example.com/'), null);
  assert.strictEqual(games.urlOf('kurve-phi'), 'https://a.example.com/');
  games.setUrl('kurve-phi', ''); // an empty address brings back the game's own
  assert.strictEqual(games.urlOf('kurve-phi'), BUILT_IN[0].url);
});

test('a new game can be added, changed and removed, the known ones cannot be removed', () => {
  const games = createGames(folder());
  assert.strictEqual(games.add('', 'https://a.example.com'), null);
  assert.strictEqual(games.add('Race', 'nonsense'), null);
  const list = games.add('Race Nacht!', 'https://race.example.com');
  const added = list.find((game) => game.custom);
  assert.deepStrictEqual([added.id, added.name], ['custom-race-nacht', 'Race Nacht!']);
  assert.strictEqual(games.add('Race Nacht!', 'https://other.example.com').filter((game) => game.custom).length, 2);
  assert.strictEqual(games.setUrl(added.id, 'https://nieuw.example.com').find((game) => game.id === added.id).url, 'https://nieuw.example.com/');
  assert.strictEqual(games.remove('kurve-phi'), null);
  assert.strictEqual(games.remove(added.id).some((game) => game.id === added.id), false);
});
