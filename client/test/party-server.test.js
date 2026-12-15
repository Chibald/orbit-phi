const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { createPartyServer } = require('../lib/party/server');

const VIDEO = { id: 'dQw4w9WgXcQ', title: 'Song', channel: 'Band', duration: 200 };
const OTHER = { id: 'aaaaaaaaaaa', title: 'Other', channel: 'Band', duration: 100 };

async function setup(t, options = {}) {
  const calls = [];
  const party = createPartyServer({
    search: async () => [VIDEO, OTHER, { id: 'bad', title: 'x', duration: 1 }, { id: 'bbbbbbbbbbb', title: 'mix', duration: 7200 }],
    lookup: async (id) => (id === 'ccccccccccc' ? { id, title: 'Linked', duration: 60 } : null),
    actions: { rate: (rating) => calls.push(['rate', rating]), nudge: (seconds) => calls.push(['nudge', seconds]), skip: () => calls.push(['skip']) },
    history: () => [{ time: 1, title: 'Old', artist: 'Band', secret: 'x' }],
    ...options
  });
  const { url, hostUrl } = await party.start({ host: '127.0.0.1', port: 0 });
  t.after(() => party.stop());
  const hostToken = hostUrl.split('#host=')[1];
  const port = Number(new URL(url).port);
  const origin = `http://127.0.0.1:${port}`;

  // node:http, because fetch does not let a test choose the Host and Origin headers.
  const request = (path, { method = 'GET', body, headers = {} } = {}) => new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, path, method, headers: { ...(data !== undefined && { 'Content-Type': 'application/json', Origin: origin }), ...headers } }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString();
        let json;
        try { json = JSON.parse(text); } catch { /* a file */ }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
    });
    req.on('error', reject);
    req.end(data);
  });
  const post = (path, body, headers) => request(path, { method: 'POST', body, headers });
  const join = async (name) => ({ 'X-Guest-Token': (await post('/api/join', { name })).json.token });
  return { party, calls, request, post, join, hostToken, hostUrl, url };
}

test('refuses a video that may not play outside YouTube', async (t) => {
  const { party, post, join } = await setup(t, { playable: async (id) => id !== OTHER.id });
  const guest = await join('Anna');
  await post('/api/search', { text: 'song' }, guest);
  const refused = await post('/api/add', { videoId: OTHER.id }, guest);
  assert.strictEqual(refused.status, 409);
  assert.match(refused.json.error, /niet buiten YouTube/);
  assert.strictEqual(await party.queue.add(OTHER.id, 'de tv'), 'unplayable');
  assert.strictEqual((await post('/api/add', { videoId: VIDEO.id }, guest)).status, 200);
  assert.deepStrictEqual(party.queue.list().map((item) => item.videoId), [VIDEO.id]);
});

test('searches once more with a new session after an empty answer', async () => {
  const { retryWhenEmpty } = require('../lib/party/youtube-search');
  let resets = 0;
  const answers = [[], ['song']];
  assert.deepStrictEqual(await retryWhenEmpty(async () => answers.shift(), () => resets++), ['song']);
  assert.strictEqual(resets, 1);
  assert.deepStrictEqual(await retryWhenEmpty(async () => ['first'], () => resets++), ['first']);
  assert.strictEqual(resets, 1);
});

test('knows which videos cannot be embedded', () => {
  const { mayEmbed } = require('../lib/party/youtube-search');
  assert.strictEqual(mayEmbed({ status: 'OK', embeddable: true }), true);
  assert.strictEqual(mayEmbed({ status: 'OK', embeddable: false }), false);
  assert.strictEqual(mayEmbed({ status: 'LOGIN_REQUIRED', reason: 'Sign in to confirm your age' }), false);
  assert.strictEqual(mayEmbed({ status: 'LOGIN_REQUIRED', reason: 'Sign in to confirm you\u2019re not a bot' }), true);
  assert.strictEqual(mayEmbed(undefined), true);
});

test('serves only the phone files, with security headers', async (t) => {
  const { request } = await setup(t);
  const page = await request('/');
  assert.strictEqual(page.status, 200);
  assert.match(page.headers['content-security-policy'], /default-src 'none'/);
  assert.strictEqual(page.headers['x-content-type-options'], 'nosniff');
  for (const path of ['/../package.json', '/..%2fmain.js', '/%2e%2e/main.js', '/app.js/../../main.js', '/index.html', '/__proto__', '/constructor']) {
    assert.strictEqual((await request(path)).status, 404, path);
  }
});

test('refuses a foreign Host header and cross-origin posts', async (t) => {
  const { request, post } = await setup(t);
  assert.strictEqual((await request('/', { headers: { Host: 'evil.example' } })).status, 421);
  assert.strictEqual((await request('/', { headers: { Host: '127.0.0.1:1' } })).status, 421);
  assert.strictEqual((await post('/api/join', { name: 'x' }, { Origin: 'http://evil.example' })).status, 403);
  assert.strictEqual((await post('/api/join', { name: 'x' }, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  assert.strictEqual((await request('/api/join', { method: 'POST' })).status, 403);
  assert.strictEqual((await post('/api/join', { name: 'x' }, { 'Content-Type': 'text/plain' })).status, 415);
});

test('rejects bad and oversized input', async (t) => {
  const { post, join } = await setup(t);
  assert.strictEqual((await post('/api/join', 'x'.repeat(5000))).status, 413);
  assert.strictEqual((await post('/api/join', '[1]')).status, 400);
  assert.strictEqual((await post('/api/join', '{')).status, 400);
  assert.strictEqual((await post('/api/join', { name: ' ‮ ' })).status, 400);
  assert.strictEqual((await post('/api/join', { name: { a: 1 } })).status, 400);
  const guest = await join('Anna');
  assert.strictEqual((await post('/api/add', { videoId: 'http://x' }, guest)).status, 400);
  assert.strictEqual((await post('/api/search', { text: 'https://evil.example/x' }, guest)).status, 400);
  assert.strictEqual((await post('/api/search', { text: 'x'.repeat(101) }, guest)).status, 400);
});

test('guests search, add, vote and keep to their limit', async (t) => {
  const { party, post, request, join } = await setup(t);
  let changes = 0;
  party.onChange(() => changes++);
  const anna = await join('Anna');
  const bo = await join('Anna'); // same name, another guest

  const found = await post('/api/search', { text: 'song' }, anna);
  assert.deepStrictEqual(found.json.results.map((video) => video.id), [VIDEO.id, OTHER.id]);
  const linked = await post('/api/search', { text: 'https://youtu.be/ccccccccccc' }, anna);
  assert.strictEqual(linked.json.results[0].title, 'Linked');

  await post('/api/add', { videoId: VIDEO.id, title: 'forged' }, anna);
  const added = await post('/api/add', { videoId: OTHER.id }, anna);
  assert.strictEqual(added.json.queue[0].title, 'Song');
  assert.strictEqual(added.json.me.pending, 2);
  assert.strictEqual((await post('/api/add', { videoId: 'ccccccccccc' }, anna)).status, 409);
  assert.strictEqual((await post('/api/add', { videoId: 'zzzzzzzzzzz' }, bo)).status, 404);

  const voted = await post('/api/vote', { id: added.json.queue[1].id }, bo);
  assert.strictEqual(voted.json.queue[0].videoId, OTHER.id);
  assert.strictEqual(voted.json.queue[0].voted, true);
  assert.strictEqual(voted.json.queue[0].mine, false);
  assert.strictEqual(voted.json.me.pending, 0);
  assert.strictEqual(party.queue.takeNext().videoId, OTHER.id);
  assert.strictEqual(party.queue.list().length, 1);
  assert.ok(changes >= 4);

  const history = await request('/api/history', { headers: anna });
  assert.deepStrictEqual(history.json.history, [{ time: 1, title: 'Old', artist: 'Band' }]);
  assert.strictEqual((await request('/api/state')).status, 401);
  assert.strictEqual((await request('/api/history', { headers: { 'X-Guest-Token': 'nope' } })).status, 401);
});

test('only the host token allows host actions, and no response holds a token', async (t) => {
  const { party, calls, post, request, join, hostToken, hostUrl, url } = await setup(t);
  assert.ok(hostUrl.startsWith(`${url}#host=`));
  assert.ok(hostToken.length >= 43);
  const guest = await join('Anna');
  await post('/api/add', { videoId: VIDEO.id }, guest).catch(() => {});
  await post('/api/search', { text: 'song' }, guest);
  await post('/api/add', { videoId: VIDEO.id }, guest);
  const id = party.queue.list()[0].id;

  for (const headers of [guest, { ...guest, 'X-Host-Token': 'wrong' }]) {
    for (const [path, body] of [['/api/host/remove', { id }], ['/api/host/skip', {}], ['/api/host/rate', { rating: 'up' }], ['/api/host/nudge', { seconds: 5 }]]) {
      assert.strictEqual((await post(path, body, headers)).status, 403, path);
    }
  }
  assert.deepStrictEqual(calls, []);

  const host = { ...guest, 'X-Host-Token': hostToken };
  assert.strictEqual((await post('/api/host/nudge', { seconds: 3 }, host)).status, 400);
  assert.strictEqual((await post('/api/host/rate', { rating: 'sideways' }, host)).status, 400);
  await post('/api/host/rate', { rating: 'down' }, host);
  await post('/api/host/nudge', { seconds: -0.5 }, host);
  await post('/api/host/skip', {}, host);
  await post('/api/host/remove', { id }, host);
  assert.deepStrictEqual(calls, [['rate', 'down'], ['nudge', -0.5], ['skip']]);
  assert.strictEqual(party.queue.list().length, 0);

  const state = await request('/api/state', { headers: host });
  assert.strictEqual(state.json.isHost, true);
  assert.ok(!state.text.includes(hostToken));
  assert.ok(!state.text.includes(guest['X-Guest-Token']));
});

test('covers are served from memory or only from known picture hosts', async (t) => {
  const { party, request, join } = await setup(t);
  const guest = await join('Anna');
  const now = async (cover) => {
    party.setNowPlaying({ title: 'T', artist: 'A', cover, source: 'spotify', clipTitle: 'C' });
    return (await request('/api/state', { headers: guest })).json.now;
  };
  assert.strictEqual((await now('http://i.scdn.co/image/abc')).cover, 'https://i.scdn.co/image/abc');
  assert.strictEqual((await now('https://evil.example/a.jpg')).cover, '');
  assert.strictEqual((await now('data:image/svg+xml;base64,AAAA')).cover, '');
  const inline = await now('data:image/png;base64,iVBORw0KGgo=');
  assert.match(inline.cover, /^\/api\/cover\?v=[0-9a-f]{16}$/);
  assert.strictEqual((await request(inline.cover)).headers['content-type'], 'image/png');
});

test('limits how often a phone can join', async (t) => {
  const { post } = await setup(t);
  const statuses = [];
  for (let i = 0; i < 11; i++) statuses.push((await post('/api/join', { name: 'x' })).status);
  assert.deepStrictEqual(statuses.slice(-2), [200, 429]);
});

test('a failing YouTube gives a clear answer', async (t) => {
  const { post, join } = await setup(t, { search: async () => { throw new Error('boom'); } });
  t.mock.method(console, 'error', () => {});
  const answer = await post('/api/search', { text: 'x' }, await join('Anna'));
  assert.strictEqual(answer.status, 502);
  assert.ok(!answer.text.includes('boom'));
});

// ---------- Sharing on the TV ----------
const PHOTO = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]).toString('base64')}`;

async function joinAs(post, name) {
  const { json } = await post('/api/join', { name });
  return { 'X-Guest-Token': json.token };
}

test('a guest shares a website, but no home network address or search words', async (t) => {
  const { party, post } = await setup(t);
  const shown = [];
  party.onShare((value) => shown.push(value));
  const guest = await joinAs(post, 'Noor');
  for (const url of ['192.168.1.1', 'http://router', 'leuke katten', 'file:///etc/passwd', 'javascript:alert(1)', '']) {
    assert.equal((await post('/api/share', { url }, guest)).status, 400, url);
  }
  const answer = await post('/api/share', { url: 'example.com/page' }, guest);
  assert.equal(answer.status, 200);
  assert.deepStrictEqual(answer.json.share.shown, { kind: 'site', mine: true, by: 'Noor', count: 0, index: 0 });
  assert.equal(shown.at(-1).url, 'https://example.com/page');
  assert.equal((await post('/api/share', { url: 'example.org' }, guest)).status, 429);
});

test('only the host switches sharing off or takes a shared page away', async (t) => {
  const { party, post, hostToken } = await setup(t);
  const shown = [];
  party.onShare((value) => shown.push(value));
  const guest = await joinAs(post, 'Noor');
  const host = { ...(await joinAs(post, 'Kai')), 'X-Host-Token': hostToken };
  await post('/api/share', { url: 'example.com' }, guest);
  assert.equal((await post('/api/host/clear', {}, guest)).status, 403);
  assert.equal((await post('/api/host/sharing', { enabled: false }, guest)).status, 403);
  assert.equal((await post('/api/host/clear', {}, host)).status, 200);
  assert.equal(shown.at(-1), null);
  await post('/api/host/sharing', { enabled: false }, host);
  assert.equal((await post('/api/share', { url: 'example.com' }, guest)).status, 409);
});

test('photos go up one at a time and are browsed from the phone that sent them', async (t) => {
  const { party, post } = await setup(t);
  const shown = [];
  party.onShare((value) => shown.push(value));
  const guest = await joinAs(post, 'Noor');
  assert.equal((await post('/api/photos/add', { data: PHOTO, first: true }, guest)).status, 200);
  assert.equal((await post('/api/photos/add', { data: PHOTO }, guest)).status, 200);
  assert.equal((await post('/api/photos/add', { data: 'data:image/svg+xml;base64,AAAA' }, guest)).status, 400);
  assert.equal((await post('/api/photos/show', { index: 1 }, guest)).json.share.shown.index, 1);
  assert.equal(shown.at(-1).photos.length, 2);
  assert.equal((await post('/api/photos/done', {}, guest)).json.share.shown, null);
  assert.equal(shown.at(-1), null);
});

test('a big body is only accepted for a photo', async (t) => {
  const { post } = await setup(t);
  const guest = await joinAs(post, 'Noor');
  const big = 'A'.repeat(5000);
  assert.equal((await post('/api/share', { url: big }, guest)).status, 413);
  assert.equal((await post('/api/photos/add', { data: big, first: true }, guest)).status, 400);
});

// ---------- Requests from Spotify ----------
const URI = 'spotify:track:2BmuuTWuav0qIsnuqOaCSp';
const TRACK = { uri: URI, title: 'Lastig', artist: 'Sticks', duration: 200, cover: 'https://i.scdn.co/image/x' };

test('guests search Spotify when it can, and put a track in the list', async (t) => {
  const { party, post } = await setup(t, { music: { search: async () => [TRACK] } });
  const guest = await joinAs(post, 'Noor');
  const found = await post('/api/search', { text: 'lastig' }, guest);
  assert.equal(found.json.results[0].id, URI);
  assert.equal((await post('/api/add', { videoId: URI }, guest)).status, 200);
  const [item] = party.queue.list();
  assert.deepStrictEqual([item.uri, item.channel, item.cover], [URI, 'Sticks', TRACK.cover]);
});

test('a track nobody searched for cannot be added', async (t) => {
  const { post } = await setup(t, { music: { search: async () => [] } });
  const guest = await joinAs(post, 'Noor');
  assert.equal((await post('/api/add', { videoId: URI }, guest)).status, 404);
});

test('without Spotify the search goes to YouTube', async (t) => {
  const { post } = await setup(t, { music: { search: async () => null } });
  const guest = await joinAs(post, 'Noor');
  assert.equal((await post('/api/search', { text: 'song' }, guest)).json.results[0].id, VIDEO.id);
});

test('the TV adds, reorders and removes songs without a phone', async (t) => {
  const other = { ...TRACK, uri: 'spotify:track:aaaaaaaaaaaaaaaaaaaaaa', title: 'Andere' };
  const { party } = await setup(t, { music: { search: async () => [TRACK, other] } });
  await party.queue.search('x');
  assert.equal(await party.queue.add(TRACK.uri, 'tv'), '');
  assert.equal(await party.queue.add(other.uri, 'tv'), '');
  assert.equal(await party.queue.add(TRACK.uri, 'tv'), 'duplicate');
  party.queue.bump(party.queue.list()[1].id);
  assert.equal(party.queue.list()[0].title, 'Andere');
  party.queue.remove(party.queue.list()[0].id);
  assert.equal(party.queue.list().length, 1);
});

test('gives phones artists, albums and what was played most', async (t) => {
  const id = 'a'.repeat(22);
  const track = { uri: `spotify:track:${id}`, title: 'Track', artist: 'Band', duration: 100 };
  const played = [];
  const { request, post, join, hostToken } = await setup(t, {
    music: {
      search: async () => [track],
      browse: async () => ({ tracks: [track], artists: [{ id, name: 'Band' }], albums: [], best: null }),
      artistTracks: async () => [track],
      artistAlbums: async () => ({ albums: [{ id, title: 'Record' }], more: true }),
      albumTracks: async () => [track]
    },
    actions: { now: () => played.push('now'), play: (uri) => played.push(uri) },
    top: () => [{ title: 'Track', artist: 'Band', count: 3 }]
  });
  const guest = await join('Anna');
  assert.strictEqual((await post('/api/search', { text: 'band' }, guest)).json.artists[0].name, 'Band');
  const artist = (await post('/api/artist', { id, name: 'Band' }, guest)).json;
  assert.deepStrictEqual([artist.songs[0].id, artist.albums[0].title, artist.more], [track.uri, 'Record', true]);
  assert.strictEqual((await post('/api/album', { id }, guest)).json.songs.length, 1);
  assert.strictEqual((await post('/api/album', { id: '../x' }, guest)).status, 400);
  assert.strictEqual((await post('/api/find', { title: 'Track', artist: 'Band' }, guest)).json.song.id, track.uri);
  assert.strictEqual((await request('/api/top', { headers: guest })).json.top[0].count, 3);
  assert.strictEqual((await post('/api/host/now', { videoId: track.uri }, guest)).status, 403);
  const host = { ...guest, 'X-Host-Token': hostToken };
  assert.strictEqual((await post('/api/host/now', { videoId: track.uri }, host)).status, 200);
  assert.strictEqual((await post('/api/host/play', { uri: `spotify:artist:${id}` }, host)).status, 200);
  assert.strictEqual((await post('/api/host/play', { uri: 'https://example.com' }, host)).status, 400);
  assert.deepStrictEqual(played, ['now', `spotify:artist:${id}`]);
});
