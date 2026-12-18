const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createFactsClient } = require('../lib/facts-client');

test('keeps a copy of the facts and can remove one', async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-facts-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  fs.writeFileSync(path.join(folder, 'facts-server.json'), JSON.stringify({ url: 'https://example.test/', code: 'secret' }));
  const calls = [];
  const answer = { bio: '', facts: [{ id: 1, text: 'a' }, { id: 2, text: 'b' }] };
  const online = createFactsClient({ folder, fetch: async (url, options) => {
    calls.push([url, options.headers.Authorization]);
    return { ok: true, json: async () => structuredClone(answer) };
  } });
  assert.strictEqual((await online.get('Blur', 'Song 2')).facts.length, 2);
  await online.get('Blur', 'Song 2');
  assert.deepStrictEqual(calls, [['https://example.test/facts?artist=Blur&title=Song+2&lang=nl', 'Bearer secret']]);
  await online.hide(1);

  const offline = createFactsClient({ folder, fetch: async () => { throw new Error('offline'); } });
  assert.deepStrictEqual((await offline.get('Blur', 'Song 2')).facts, [{ id: 2, text: 'b' }]);
});

test('does nothing without a server', async () => {
  const client = createFactsClient({ folder: path.join(os.tmpdir(), 'orbit-none'), fetch: () => assert.fail('no request') });
  assert.strictEqual(await client.get('Blur', 'Song 2'), null);
});

test('the server is set up from the app, keeps the old code when none is given and tests the link', async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-facts-config-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  let status = 200;
  const seen = [];
  const client = createFactsClient({ folder, fetch: async (url, options) => { seen.push([url, options.headers.Authorization]); return { ok: status === 200, status, json: async () => ({}) }; } });
  assert.strictEqual(await client.check(), 'none');
  assert.deepStrictEqual(client.settings(), { url: '', hasCode: false });
  assert.strictEqual(client.configure({ url: 'http://evil.example', code: 'x' }), 'invalid');
  assert.strictEqual(client.configure({ url: 'ftp://x', code: 'x' }), 'invalid');
  assert.strictEqual(client.configure({ url: 'https://example.test', code: '' }), 'code'); // no code at all yet
  assert.strictEqual(client.configure({ url: ' https://example.test/ ', code: 'geheim' }), 'ok');
  assert.deepStrictEqual(client.settings(), { url: 'https://example.test', hasCode: true });
  assert.strictEqual(await client.check(), 'ok');
  assert.deepStrictEqual(seen[0], ['https://example.test/search?q=a', 'Bearer geheim']);
  assert.strictEqual(client.configure({ url: 'https://example.test/', code: '' }), 'ok'); // same server: the code stays
  await client.check();
  assert.deepStrictEqual(seen[1], ['https://example.test/search?q=a', 'Bearer geheim']);
  // Another address never gets the old code.
  assert.strictEqual(client.configure({ url: 'https://other.test', code: '' }), 'code');
  assert.strictEqual(client.settings().url, 'https://example.test');
  assert.strictEqual(client.configure({ url: 'https://other.test', code: 'nieuw' }), 'ok');
  await client.check();
  assert.deepStrictEqual(seen[2], ['https://other.test/search?q=a', 'Bearer nieuw']);
  status = 401;
  assert.strictEqual(await client.check(), 'refused');
  status = 500;
  assert.strictEqual(await client.check(), 'unreachable');
});

test('the scan link uses the server only when the server can pass it on', async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-facts-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const lan = 'http://192.168.1.5:8898/#host=abc';
  const none = createFactsClient({ folder, fetch: async () => { throw new Error('no call expected'); } });
  assert.strictEqual(await none.joinLink(lan), lan);

  fs.writeFileSync(path.join(folder, 'facts-server.json'), JSON.stringify({ url: 'https://example.test', code: 'secret' }));
  const calls = [];
  const working = createFactsClient({ folder, fetch: async (url, options) => { calls.push([url, options.headers]); return { status: 302 }; } });
  assert.strictEqual(await working.joinLink(lan), 'https://example.test/go?to=192.168.1.5:8898#host=abc');
  await working.joinLink(lan);
  assert.strictEqual(calls.length, 1); // the check is remembered
  assert.strictEqual(calls[0][1], undefined); // the code never goes along

  const old = createFactsClient({ folder, fetch: async () => ({ status: 401 }) });
  assert.strictEqual(await old.joinLink(lan), lan);
  const down = createFactsClient({ folder, fetch: async () => { throw new Error('offline'); } });
  assert.strictEqual(await down.joinLink(lan), lan);
});
