const test = require('node:test');
const assert = require('node:assert');
const { createQueue } = require('../lib/party/queue');
const { parseYouTubeLink, looksLikeLink } = require('../lib/party/links');
const { pickLanAddress } = require('../lib/party/network');
const { createRateLimit } = require('../lib/party/rate-limit');

const guest = (id, voter = id) => ({ id, voter, name: id });
const video = (id) => ({ id, title: id, duration: 100 });

test('a guest has at most two pending songs', () => {
  const queue = createQueue();
  const anna = guest('anna');
  assert.strictEqual(queue.add(anna, video('a')), '');
  assert.strictEqual(queue.add(anna, video('b')), '');
  assert.strictEqual(queue.add(anna, video('c')), 'limit');
  queue.takeNext();
  assert.strictEqual(queue.add(anna, video('c')), '');
});

test('joining again from the same phone gives no extra songs or votes', () => {
  const queue = createQueue();
  queue.add(guest('one', '10.0.0.2'), video('a'));
  queue.add(guest('one', '10.0.0.2'), video('b'));
  assert.strictEqual(queue.add(guest('two', '10.0.0.2'), video('c')), 'limit');
  const [first] = queue.list();
  queue.vote(guest('one', '10.0.0.2'), first.id);
  queue.vote(guest('two', '10.0.0.2'), first.id);
  assert.strictEqual(queue.list()[0].votes, 0);
});

test('most votes go first, then the oldest; duplicates are refused', () => {
  const queue = createQueue();
  queue.add(guest('anna'), video('a'));
  queue.add(guest('bo'), video('b'));
  assert.strictEqual(queue.add(guest('cas'), video('a')), 'duplicate');
  queue.vote(guest('cas'), queue.list()[1].id);
  assert.deepStrictEqual(queue.list().map((item) => item.videoId), ['b', 'a']);
  assert.strictEqual(queue.takeNext().videoId, 'b');
  assert.strictEqual(queue.remove(queue.list()[0].id), true);
  assert.strictEqual(queue.takeNext(), null);
});

test('only real YouTube links are accepted', () => {
  const id = 'dQw4w9WgXcQ';
  for (const link of [`https://www.youtube.com/watch?v=${id}&t=4`, `https://youtu.be/${id}?si=x`, `youtu.be/${id}`, `https://m.youtube.com/shorts/${id}`, `https://music.youtube.com/watch?v=${id}`]) {
    assert.strictEqual(parseYouTubeLink(link), id, link);
  }
  for (const link of [`https://evil.example/watch?v=${id}`, `https://youtube.com.evil.example/watch?v=${id}`, `https://user@youtube.com/watch?v=${id}`, `https://youtube.com:8080/watch?v=${id}`, `javascript://youtube.com/watch?v=${id}`, 'https://youtu.be/short', 'https://youtube.com/watch?v=../../etc/pas', '']) {
    assert.strictEqual(parseYouTubeLink(link), null, link);
  }
  assert.strictEqual(looksLikeLink('daft punk'), false);
  assert.strictEqual(looksLikeLink('http://192.168.1.1/admin'), true);
});

test('the wifi address wins from virtual adapters', () => {
  const entry = (address, mac = 'a4:00:00:00:00:01') => [{ family: 'IPv4', address, mac, internal: false }];
  assert.strictEqual(pickLanAddress({
    'vEthernet (WSL)': entry('172.20.0.1', '00:15:5d:00:00:01'),
    'Ethernet 2': entry('192.168.56.1', '0a:00:27:00:00:01'),
    'VMware Network Adapter VMnet8': entry('192.168.80.1', '00:50:56:00:00:01'),
    'Wi-Fi': entry('192.168.1.20')
  }), '192.168.1.20');
  assert.strictEqual(pickLanAddress({ utun3: entry('10.8.0.2'), en0: entry('10.0.0.5') }), '10.0.0.5');
  assert.strictEqual(pickLanAddress({ lo0: [{ family: 'IPv4', address: '127.0.0.1', internal: true }] }), '127.0.0.1');
});

test('the rate limit opens again after the window', () => {
  let time = 0;
  const allow = createRateLimit(2, 1000, () => time);
  assert.deepStrictEqual([allow('a'), allow('a'), allow('a'), allow('b')], [true, true, false, true]);
  time = 1000;
  assert.strictEqual(allow('a'), true);
});
