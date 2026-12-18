const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createSpotifyAccount, challengeFor, parseNext } = require('../lib/spotify-account');

const CLIENT_ID = '0123456789abcdef0123456789abcdef';
const PORT = 8911;
const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-spotify-'));
const safeStorage = {
  isEncryptionAvailable: () => true,
  encryptString: (text) => Buffer.from([...text].reverse().join('')),
  decryptString: (bytes) => [...bytes.toString()].reverse().join('')
};
const answer = (status, body) => ({ status, ok: status < 300, json: async () => body, headers: { get: () => null } });
const queued = { queue: [{ type: 'track', name: 'Kepler', duration_ms: 250000, artists: [{ name: 'Pythius' }, { name: 'Black Sun Empire' }] }] };

test('the challenge is the unpadded SHA-256 of the verifier', () => {
  // Expected value made with openssl.
  assert.equal(challengeFor('orbit-verifier'), '3iyFdMd5eTa9TO2v-iNpT3AYUFrjXUjuqYqEaoblBUY');
  // and no padding
  assert.match(challengeFor('abc'), /^[\w-]{43}$/);
});

test('the next song is the first of the queue with its first artist', () => {
  assert.deepEqual(parseNext(queued), { artist: 'Pythius', title: 'Kepler', duration: 250 });
  assert.equal(parseNext({ queue: [] }), null);
  assert.equal(parseNext({ queue: [{ type: 'episode', name: 'a podcast' }] }), null);
});

test('linking stores the token unreadable and reads the queue with it', async () => {
  const dir = folder();
  const requests = [];
  const fetch = async (url, options) => {
    requests.push([url, options.body || options.headers.Authorization]);
    return url.includes('/api/token') ? answer(200, { access_token: 'access', refresh_token: 'refresh-token', expires_in: 3600 }) : answer(200, queued);
  };
  // The browser: comes straight back with a code.
  const openLogin = async (url) => {
    const query = new URL(url).searchParams;
    await globalThis.fetch(`${query.get('redirect_uri')}?code=the-code&state=${query.get('state')}`);
  };
  const account = createSpotifyAccount({ folder: dir, safeStorage, openLogin, fetch, port: PORT });
  assert.equal((await account.connect(CLIENT_ID)).connected, true);
  assert.match(requests[0][1], /grant_type=authorization_code&code=the-code/);
  assert.ok(!fs.readFileSync(path.join(dir, 'spotify-account.json'), 'utf8').includes('refresh-token'));
  assert.equal((await account.nextTrack()).title, 'Kepler');
  assert.equal(requests[1][1], 'Bearer access');
  assert.equal(account.disconnect().connected, false);
  assert.equal(await account.nextTrack(), null);
});

test('a wrong client id is refused and an expired link is forgotten', async () => {
  const dir = folder();
  fs.writeFileSync(path.join(dir, 'spotify-account.json'), JSON.stringify({ clientId: CLIENT_ID, secret: safeStorage.encryptString('old').toString('base64') }));
  const account = createSpotifyAccount({ folder: dir, safeStorage, openLogin: () => {}, fetch: async () => answer(400, { error: 'invalid_grant' }) });
  assert.equal(await account.nextTrack(), null);
  assert.equal(account.status().connected, false);
  assert.match(account.status().problem, /koppel opnieuw/);
  assert.match((await account.connect('nonsense')).problem, /32 tekens/);
});

test('closing the login window stops the linking', async () => {
  const account = createSpotifyAccount({ folder: folder(), safeStorage, openLogin: (url, onClose) => { setImmediate(onClose); }, port: PORT + 1 });
  assert.match((await account.connect(CLIENT_ID)).problem, /venster gesloten/);
});

const URI = 'spotify:track:2BmuuTWuav0qIsnuqOaCSp';
const item = { type: 'track', uri: URI, name: 'Lastig', duration_ms: 200400, artists: [{ name: 'Sticks' }], album: { images: [{ url: 'big' }, { url: 'small' }] } };

function linked(scope, fetchApi) {
  const dir = folder();
  fs.writeFileSync(path.join(dir, 'spotify-account.json'), JSON.stringify({ clientId: CLIENT_ID, scope, secret: safeStorage.encryptString('token').toString('base64') }));
  const fetch = async (url, options) => (url.includes('/api/token') ? answer(200, { access_token: 'access', expires_in: 3600 }) : fetchApi(url, options));
  return createSpotifyAccount({ folder: dir, safeStorage, openLogin: () => {}, fetch });
}

test('searching gives the tracks as orbit shows them', async () => {
  const urls = [];
  const account = linked('user-read-playback-state', async (url) => { urls.push(url); return answer(200, { tracks: { items: [item, null, { type: 'episode' }] } }); });
  assert.deepEqual(await account.search('lastig & co'), [{ uri: URI, title: 'Lastig', artist: 'Sticks', duration: 200, cover: 'small' }]);
  assert.match(urls[0], /\/v1\/search\?type=track&limit=10&q=lastig\+%26\+co$/);
});

test('a track only goes into the queue with permission to control Spotify', async () => {
  const sent = [];
  const fetchApi = async (url, options) => { sent.push([options.method, url]); return { ...answer(204), ok: true }; };
  const old = linked('user-read-playback-state', fetchApi);
  assert.equal(old.status().canControl, false);
  assert.equal(await old.queueTrack(URI), false);
  assert.equal(sent.length, 0);
  const account = linked('user-read-playback-state user-modify-playback-state', fetchApi);
  assert.equal(account.status().canControl, true);
  assert.equal(await account.queueTrack(URI), true);
  assert.deepEqual(sent[0], ['POST', `https://api.spotify.com/v1/me/player/queue?uri=${encodeURIComponent(URI)}`]);
  assert.equal(await account.queueTrack('spotify:playlist:x'), false);
});

test('when nothing plays anywhere the queue refuses with an explanation', async () => {
  const account = linked('user-modify-playback-state', async () => answer(404, {}));
  assert.equal(await account.queueTrack(URI), false);
  assert.match(account.status().problem, /speelt nergens/);
});

test('an artist or album is started as a whole, and only that', async () => {
  const calls = [];
  const account = linked('user-read-playback-state user-modify-playback-state', async (url, options) => { calls.push([url, options.method, options.body]); return answer(204); });
  const uri = 'spotify:album:2BmuuTWuav0qIsnuqOaCSp';
  assert.equal(await account.play(uri), true);
  assert.deepEqual(calls[0], ['https://api.spotify.com/v1/me/player/play', 'PUT', JSON.stringify({ context_uri: uri })]);
  assert.equal(await account.play(URI), false);
  assert.equal(await account.play('spotify:album:../me'), false);
  assert.equal(calls.length, 1);
});

test('the songs of an artist are only those the artist is on, and albums give their cover to their tracks', async () => {
  const id = '1'.repeat(22);
  const account = linked('user-modify-playback-state', async (url) => {
    if (url.includes('/search')) return answer(200, { tracks: { items: [{ ...item, artists: [{ id, name: 'Sticks' }] }, { ...item, artists: [{ id: 'other', name: 'Sticks tribute' }] }] } });
    return answer(200, { items: [{ type: 'track', uri: URI, name: 'Lastig', duration_ms: 1000, artists: [{ name: 'Sticks' }] }] });
  });
  assert.equal((await account.artistTracks(id, 'Sticks')).length, 1);
  assert.equal((await account.albumTracks(id, 'https://i.scdn.co/image/a'))[0].cover, 'https://i.scdn.co/image/a');
  assert.deepEqual(await account.albumTracks('../x'), []);
});

test('playlists are only read with permission, and a refusal for one does not stop the rest', async () => {
  const id = 'p'.repeat(22);
  const fetchApi = async (url) => {
    if (url.includes('/me/playlists')) return answer(200, { items: [{ id, name: 'avond', items: { total: 2 } }, null], next: null });
    if (url.includes(`/playlists/${id}/items`)) return answer(200, { items: [{ item }, { item: null }], next: null });
    if (url.includes('/playlists/')) return answer(403, {});
    return answer(200, queued);
  };
  const old = linked('user-modify-playback-state', fetchApi);
  assert.equal(old.status().canReadPlaylists, false);
  assert.equal(await old.playlists(), null);
  const account = linked('user-modify-playback-state playlist-read-private', fetchApi);
  assert.deepEqual(await account.playlists(), [{ id, name: 'avond', count: 2 }]);
  assert.equal((await account.playlistTracks(id))[0].title, 'Lastig');
  assert.deepEqual(await account.playlistTracks('q'.repeat(22)), []);
  assert.equal((await account.nextTrack()).title, 'Kepler');
});

test('songs of an artist by name are only by exactly that artist', async () => {
  const account = linked('user-modify-playback-state', async () => answer(200, { tracks: { items: [
    { ...item, artists: [{ name: 'The Offspring' }] }, { ...item, artists: [{ name: 'Offspring Tribute Band' }] }
  ] } }));
  assert.equal((await account.tracksByArtist('Offspring', () => 0)).length, 1);
});
