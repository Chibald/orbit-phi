const test = require('node:test');
const assert = require('node:assert');
const { redirectLink } = require('../lib/join-link');

test('the scan link goes through the server and keeps the host code behind the #', () => {
  assert.strictEqual(redirectLink('https://orbit.example.com', 'http://192.168.1.5:8898/'), 'https://orbit.example.com/go?to=192.168.1.5:8898');
  assert.strictEqual(redirectLink('https://orbit.example.com/', 'http://10.0.0.7:3000/#host=abc123'), 'https://orbit.example.com/go?to=10.0.0.7:3000#host=abc123');
});

test('without a usable server or a local address the link stays as it is', () => {
  const lan = 'http://192.168.1.5:8898/';
  assert.strictEqual(redirectLink('http://127.0.0.1:8787', lan), lan);
  assert.strictEqual(redirectLink('', lan), lan);
  assert.strictEqual(redirectLink('https://orbit.example.com', 'http://127.0.0.1:8898/'), 'http://127.0.0.1:8898/');
  assert.strictEqual(redirectLink('https://orbit.example.com', 'http://8.8.8.8:8898/'), 'http://8.8.8.8:8898/');
  assert.strictEqual(redirectLink('https://orbit.example.com', 'nonsense'), 'nonsense');
});
