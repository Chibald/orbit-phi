import test from 'node:test';
import assert from 'node:assert';
import { goResponse, localTarget } from '../src/redirect.js';

test('only addresses on a local network are passed on', () => {
  assert.strictEqual(localTarget('192.168.1.5:8898'), 'http://192.168.1.5:8898/');
  assert.strictEqual(localTarget('10.0.0.12:3000'), 'http://10.0.0.12:3000/');
  assert.strictEqual(localTarget('172.16.4.2:50000'), 'http://172.16.4.2:50000/');
  for (const bad of ['8.8.8.8:8898', '172.32.0.1:8898', '192.169.1.1:8898', '192.168.1.5', '192.168.1.5:80', '192.168.1.5:99999',
    '192.168.1.300:8898', 'example.com:8898', '192.168.1.5:8898/x', 'http://192.168.1.5:8898', '', null, undefined]) assert.strictEqual(localTarget(bad), null, String(bad));
});

test('the answer is a redirect for a good address and an error for a bad one', () => {
  const good = goResponse(new URL('https://orbit.example.com/go?to=192.168.1.5:8898'));
  assert.deepStrictEqual([good.status, good.headers.get('location')], [302, 'http://192.168.1.5:8898/']);
  assert.strictEqual(good.headers.get('cache-control'), 'no-store');
  assert.strictEqual(goResponse(new URL('https://orbit.example.com/go?to=evil.example.com:80')).status, 400);
  assert.strictEqual(goResponse(new URL('https://orbit.example.com/go')).status, 400);
});
