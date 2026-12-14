const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const web = require('../lib/web-screen');

const PUBLIC = '93.184.215.14';

test('normal web addresses are allowed', () => {
  for (const url of ['https://www.youtube.com/watch?v=abc', 'http://example.com:8080/a?b=1#c', `http://${PUBLIC}/`, 'https://[2606:4700:4700::1111]/']) {
    assert.equal(web.checkUrl(url).ok, true, url);
  }
});

test('only http and https are allowed', () => {
  for (const url of ['file:///etc/passwd', 'javascript:alert(1)', 'data:text/html,hi', 'ftp://example.com/', 'chrome://gpu', 'mailto:a@example.com', 'ws://example.com/', 'blob:https://example.com/x']) {
    assert.equal(web.checkUrl(url).ok, false, url);
  }
});

test('local, private and link-local addresses are blocked in every spelling', () => {
  for (const host of [
    'localhost', 'LOCALHOST', 'localhost.', 'app.localhost', 'printer.local', 'nas.lan', 'router.home.arpa', 'router', 'server.internal.',
    '127.0.0.1', '127.1', '2130706433', '0x7f.0.0.1', '017700000001', '0', '0.0.0.0', '10.0.0.1', '172.16.0.1', '172.31.255.255',
    '192.168.1.1', '192.168.1.1.', '169.254.169.254', '100.64.0.1', '224.0.0.1', '255.255.255.255', '①②⑦.0.0.1', '%31%32%37.0.0.1',
    '[::1]', '[::]', '[fe80::1]', '[fc00::1]', '[fd12:3456::1]', '[ff02::1]', '[::ffff:127.0.0.1]', '[::ffff:192.168.1.1]',
    '[64:ff9b::c0a8:101]', '[2002:c0a8:101::1]', '[::127.0.0.1]'
  ]) {
    assert.equal(web.checkUrl(`http://${host}/`).ok, false, host);
  }
  assert.equal(web.checkUrl('http://172.32.0.1/').ok, true);
});

test('addresses with a name or password and very long ones are refused', () => {
  assert.equal(web.checkUrl('https://user:secret@example.com/').reason, 'credentials');
  assert.equal(web.checkUrl(`https://example.com/${'a'.repeat(5000)}`).ok, false);
  assert.equal(web.checkUrl({ toString: () => 'https://example.com' }).ok, false);
});

test('subresources may use data and web sockets, but never reach inside the house', () => {
  assert.equal(web.isAllowedRequest('data:image/png;base64,AA'), true);
  assert.equal(web.isAllowedRequest('wss://example.com/socket'), true);
  assert.equal(web.isAllowedRequest('ws://127.0.0.1:9000/'), false);
  assert.equal(web.isAllowedRequest('file:///etc/passwd'), false);
  assert.equal(web.isAllowedRequest('chrome-extension://abc/x.js'), false);
});

test('what is typed becomes an address or a search', () => {
  const url = (input, kind) => web.toTargetUrl(input, kind).url;
  assert.equal(url('youtube.com'), 'https://youtube.com/');
  assert.equal(url('  youtu.be/abc  '), 'https://youtu.be/abc');
  assert.equal(url('http://example.com/a'), 'http://example.com/a');
  assert.equal(url('example.com:8080/x'), 'https://example.com:8080/x');
  assert.equal(url('katten filmpjes'), 'https://duckduckgo.com/?q=katten%20filmpjes');
  assert.equal(url('a&b=c#d'), 'https://duckduckgo.com/?q=a%26b%3Dc%23d');
  assert.equal(url('3.14'), 'https://duckduckgo.com/?q=3.14');
  assert.equal(url('stromae', 'youtube'), 'https://www.youtube.com/results?search_query=stromae');
  assert.equal(url('example.com', 'youtube'), 'https://example.com/');
  assert.equal(web.toTargetUrl('\ud800').ok, true);
});

test('typed local addresses and other protocols are refused, not searched', () => {
  for (const input of ['localhost', 'localhost:3000/x', '192.168.1.1', '[::1]:80', 'nas.local', 'http://router']) {
    assert.equal(web.toTargetUrl(input).reason, 'address', input);
  }
  for (const input of ['javascript:alert(1)', 'file:///C:/', 'data:text/html,x', 'steam:run']) {
    assert.equal(web.toTargetUrl(input).reason, 'protocol', input);
  }
  for (const input of ['', '   ', 'a\nb', 'x'.repeat(3000), 42, undefined]) assert.equal(web.toTargetUrl(input).reason, 'invalid');
});

test('the view stays inside the window', () => {
  assert.deepEqual(web.checkBounds({ x: 10.4, y: 20, width: 5000, height: -3 }, 1280, 720), { x: 10, y: 20, width: 1270, height: 0 });
  for (const input of [null, {}, { x: 'a', y: 0, width: 1, height: 1 }, { x: 0, y: 0, width: NaN, height: 1 }]) {
    assert.equal(web.checkBounds(input, 1280, 720), null);
  }
});

test('a name that points inside the house is refused', async () => {
  const lookup = (addresses) => async () => addresses.map((address) => ({ address, family: net.isIP(address) }));
  await assert.rejects(web.resolvePublic('sneaky.example.com', lookup(['192.168.1.1']), {}));
  await assert.rejects(web.resolvePublic('sneaky.example.com', lookup([PUBLIC, '127.0.0.1']), {}));
  await assert.rejects(web.resolvePublic('sneaky.example.com', lookup([]), {}));
  assert.equal((await web.resolvePublic('fine.example.com', lookup([PUBLIC]), {}))[0].address, PUBLIC);
});

test('this PC and its IPv6 neighbours count as inside the house', () => {
  const interfaces = { en0: [{ address: '2a02:1234:5678:9::10', internal: false }, { address: '84.10.20.30', internal: false }] };
  assert.equal(web.isOwnNetwork('2a02:1234:5678:9::1', interfaces), true);
  assert.equal(web.isOwnNetwork('84.10.20.30', interfaces), true);
  assert.equal(web.isOwnNetwork('2a02:1234:5678:a::1', interfaces), false);
});

// Public-looking names are sent to a server on this PC, to see what the proxy lets through.
async function startProxy(t) {
  const hits = [];
  const server = http.createServer((req, res) => { hits.push(req.url); res.end('hello'); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const proxy = web.createProxy({
    interfaces: {},
    lookup: async (host) => [{ address: host === 'evil.example.com' ? '127.0.0.1' : PUBLIC, family: 4 }],
    connect: () => net.connect(server.address().port, '127.0.0.1')
  });
  const port = await proxy.listen();
  t.after(() => { proxy.close(); server.closeAllConnections(); server.close(); });
  return { port, hits };
}

const talk = (port, request) => new Promise((resolve, reject) => {
  const socket = net.connect(port, '127.0.0.1', () => socket.write(request));
  let answer = '';
  socket.on('data', (data) => {
    answer += data;
    if (answer.includes('Connection Established') && !answer.includes('hello') && !socket.sent) {
      socket.sent = true;
      socket.write('GET /tunnel HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n');
    }
  });
  socket.on('end', () => resolve(answer));
  socket.on('error', reject);
  socket.setTimeout(3000, () => socket.destroy(new Error('timed out')));
});
const get = (url) => `GET ${url} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`;
const tunnel = (target) => `CONNECT ${target} HTTP/1.1\r\nHost: x\r\n\r\n`;

test('the proxy passes public requests and tunnels', async (t) => {
  const { port, hits } = await startProxy(t);
  assert.match(await talk(port, get('http://fine.example.com/page?x=1')), /200 OK[\s\S]*hello/);
  assert.match(await talk(port, tunnel('fine.example.com:443')), /Established[\s\S]*hello/);
  assert.deepEqual(hits, ['/page?x=1', '/tunnel']);
});

test('the proxy refuses everything inside the house', async (t) => {
  const { port, hits } = await startProxy(t);
  for (const url of ['http://localhost/', 'http://127.0.0.1/', 'http://192.168.1.1/', 'http://evil.example.com/', '/relative']) {
    assert.match(await talk(port, get(url)), /^HTTP\/1.1 403/, url);
  }
  for (const target of ['localhost:80', '127.0.0.1:80', '[::1]:80', '2130706433:80', 'evil.example.com:443', 'fine.example.com:99999', 'user@fine.example.com:443']) {
    assert.match(await talk(port, tunnel(target)), /^HTTP\/1.1 403/, target);
  }
  assert.deepEqual(hits, []);
});

test('history keeps the pages per session, without repeats', () => {
  let list = web.addVisit([], 1, { time: 1, url: 'https://a.example/', title: 'A' });
  list = web.addVisit(list, 1, { time: 2, url: 'https://a.example/', title: 'A' });
  list = web.addVisit(list, 1, { time: 3, url: 'https://b.example/', title: 'old' });
  list = web.setTitle(list, 1, 'https://b.example/', 'B');
  list = web.setTitle(list, 1, 'https://other.example/', 'no');
  list = web.addVisit(list, 2, { time: 4, url: 'https://c.example/' });
  assert.deepEqual(list.map((entry) => entry.pages.map((page) => page.title)), [['A', 'B'], ['']]);
  for (let i = 0; i < 300; i++) list = web.addVisit(list, 100 + i, { time: i, url: 'https://a.example/' });
  assert.equal(list.length, 50);
});

test('a reload or rewrite of the same page is not a new visit', () => {
  let list = web.addVisit([], 1, { time: 1, url: 'https://a.example/results?q=one%20two', title: 'A' });
  list = web.addVisit(list, 1, { time: 2, url: 'https://a.example/results?q=one+two&themeRefresh=1', title: '' });
  assert.equal(list[0].pages.length, 1);
  assert.equal(list[0].pages[0].title, 'A');
  list = web.addVisit(list, 1, { time: 3, url: 'https://a.example/results?q=three' });
  assert.equal(list[0].pages.length, 2);
});

test('history is stored per evening and survives a broken file', (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-web-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const history = web.createHistory(folder);
  history.visit(1, { time: 1, url: 'https://a.example/', title: 'A' });
  assert.equal(web.createHistory(folder).read()[0].pages[0].title, 'A');
  const [name] = fs.readdirSync(folder);
  assert.match(name, /^web-history-\d{4}-\d{2}-\d{2}\.json$/);
  fs.writeFileSync(path.join(folder, name), '{"not":"a list"}');
  assert.deepEqual(history.read(), []);
});
