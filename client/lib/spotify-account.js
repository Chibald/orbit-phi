// The link with the Spotify account: which song comes next, searching, and adding requests to Spotify's queue.
// Authorisation code flow with PKCE: a client id is enough, there is no secret.
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { parseTrack, parseArtist, parseAlbum, bestArtist, TRACK_URI, CONTEXT_URI, SPOTIFY_ID } = require('./spotify-catalog');

const PORT = 8898;
const CONTROL_SCOPE = 'user-modify-playback-state';
const PLAYLIST_SCOPE = 'playlist-read-private';
// Only reading: orbit never changes a playlist.
const SCOPE = `user-read-playback-state ${CONTROL_SCOPE} ${PLAYLIST_SCOPE} playlist-read-collaborative`;
const AUTHORIZE_URL = 'https://accounts.spotify.com/authorize';
const TOKEN_URL = 'https://accounts.spotify.com/api/token';
const API_URL = 'https://api.spotify.com/v1';
const LOGIN_TIMEOUT_MS = 5 * 60 * 1000;
const REFUSED_PAUSE_MS = 10 * 60 * 1000;
const MAX_RESULTS = 10; // the most Spotify gives a personal app
const MAX_UPCOMING = 5;
const MAX_PLAYLIST_PAGES = 3; // of 50 lists or tracks each

const plainName = (text) => String(text ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/^the /, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const challengeFor = (verifier) => crypto.createHash('sha256').update(verifier).digest('base64url');

// The first song of the queue, named the way the players on the computer name it.
function parseNext(body) {
  const item = body?.queue?.[0];
  const artist = item?.artists?.[0]?.name;
  if (item?.type !== 'track' || !artist || !item.name) return null;
  // Spotify lists the largest image first; the small one is enough here.
  const cover = item.album?.images?.at(-1)?.url;
  return { artist, title: item.name, duration: (item.duration_ms || 0) / 1000, ...(cover && { cover }) };
}

// openLogin shows Spotify's login page and may return a function that closes it again.
function createSpotifyAccount({ folder, safeStorage, openLogin, fetch = globalThis.fetch, port = PORT, now = Date.now }) {
  const file = path.join(folder, 'spotify-account.json');
  const redirectUri = () => `http://127.0.0.1:${port}/callback`;
  const canEncrypt = () => safeStorage?.isEncryptionAvailable();
  let saved;
  let access = null; // { token, until }
  let blockedUntil = 0;
  let problem = '';
  let cancelLogin = () => {};

  const load = () => {
    if (saved) return saved;
    saved = { clientId: '', refreshToken: '', scope: '' };
    try {
      const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
      saved.clientId = stored.clientId || '';
      saved.scope = stored.scope || '';
      if (stored.secret && canEncrypt()) saved.refreshToken = safeStorage.decryptString(Buffer.from(stored.secret, 'base64'));
    } catch { /* not linked yet */ }
    return saved;
  };
  // Without encryption the token is only kept until orbit closes.
  const store = () => {
    const { clientId, refreshToken, scope } = load();
    const value = { clientId, scope };
    if (refreshToken && canEncrypt()) value.secret = safeStorage.encryptString(refreshToken).toString('base64');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(value, null, 2));
  };

  const canControl = () => Boolean(load().refreshToken) && load().scope.split(' ').includes(CONTROL_SCOPE);
  const canReadPlaylists = () => Boolean(load().refreshToken) && load().scope.split(' ').includes(PLAYLIST_SCOPE);
  const status = () => ({ clientId: load().clientId, connected: Boolean(load().refreshToken), canControl: canControl(),
    canReadPlaylists: canReadPlaylists(), redirectUri: redirectUri(), problem });

  function forget() {
    load().refreshToken = '';
    load().scope = '';
    access = null;
    blockedUntil = 0;
    store();
  }

  async function requestToken(fields) {
    const response = await fetch(TOKEN_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields).toString(), signal: AbortSignal.timeout(8000)
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !body.access_token) throw Object.assign(new Error(body.error || `HTTP ${response.status}`), { code: body.error });
    access = { token: body.access_token, until: now() + (body.expires_in - 60) * 1000 };
    if (body.refresh_token) {
      load().refreshToken = body.refresh_token;
      if (typeof body.scope === 'string') load().scope = body.scope;
      store();
    }
  }

  // Waits for Spotify to send the browser back to this computer.
  function waitForCode(state, started) {
    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => {
        const url = new URL(req.url, redirectUri());
        if (url.pathname !== '/callback' || url.searchParams.get('state') !== state) { res.writeHead(404); return res.end(); }
        const code = url.searchParams.get('code');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' });
        res.end(`<!doctype html><title>orbit</title><p>${code ? 'Gekoppeld. Je kunt dit tabblad sluiten.' : 'Niet gekoppeld.'}</p>`);
        finish(code ? null : new Error('toestemming geweigerd'), code);
      });
      const timer = setTimeout(() => finish(new Error('te lang gewacht op de aanmelding')), LOGIN_TIMEOUT_MS);
      const finish = (error, code) => {
        clearTimeout(timer);
        server.close();
        if (error) reject(error); else resolve(code);
      };
      cancelLogin = (reason = 'opnieuw begonnen') => finish(new Error(reason));
      server.on('error', () => finish(new Error(`poort ${port} is bezet`)));
      server.listen(port, '127.0.0.1', started);
    });
  }

  async function connect(clientId) {
    const id = String(clientId || '').trim();
    if (!/^[0-9a-f]{32}$/i.test(id)) return { ...status(), problem: 'een client id is 32 tekens (cijfers en a t/m f)' };
    cancelLogin();
    // Linking the same app again keeps the old link until the new one is there.
    if (id !== load().clientId) forget();
    load().clientId = id;
    store();
    problem = '';
    const verifier = crypto.randomBytes(48).toString('base64url');
    const state = crypto.randomBytes(12).toString('base64url');
    const query = new URLSearchParams({ client_id: id, response_type: 'code', redirect_uri: redirectUri(), state, scope: SCOPE,
      code_challenge_method: 'S256', code_challenge: challengeFor(verifier) });
    let closeLogin;
    const show = async () => { closeLogin = await openLogin(`${AUTHORIZE_URL}?${query}`, () => cancelLogin('venster gesloten')); };
    try {
      const code = await waitForCode(state, show);
      await requestToken({ grant_type: 'authorization_code', code, redirect_uri: redirectUri(), client_id: id, code_verifier: verifier });
    } catch (error) {
      problem = `koppelen mislukt: ${error.message}`;
    }
    if (typeof closeLogin === 'function') closeLogin();
    return status();
  }

  // One call to the Web API; null when there is no answer to use.
  // isOptional: a refusal is about this one thing, so the rest goes on.
  async function call(route, method = 'GET', body, isRetry = false, isOptional = false) {
    const { clientId, refreshToken } = load();
    if (!refreshToken || now() < blockedUntil) return null;
    if (!access || now() >= access.until) {
      try {
        await requestToken({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId });
      } catch (error) {
        if (error.code !== 'invalid_grant') return null; // no network: try again later
        forget();
        problem = 'koppeling verlopen: koppel opnieuw';
        return null;
      }
    }
    let response;
    try {
      response = await fetch(API_URL + route, {
        method, signal: AbortSignal.timeout(8000),
        headers: { Authorization: `Bearer ${access.token}`, ...(body && { 'Content-Type': 'application/json' }) },
        ...(body && { body: JSON.stringify(body) })
      });
    } catch { return null; }
    if (response.status === 401 && !isRetry) { access = null; return call(route, method, body, true, isOptional); }
    if (response.status === 429) blockedUntil = now() + (Number(response.headers.get('retry-after')) || 30) * 1000;
    if (response.status === 403 && !isOptional) {
      blockedUntil = now() + REFUSED_PAUSE_MS;
      problem = 'spotify weigert: Premium nodig, en je account moet bij de app staan';
    }
    if (response.status === 200) problem = '';
    return response;
  }

  async function read(route, isOptional = false) {
    const response = await call(route, 'GET', undefined, false, isOptional);
    if (response?.status !== 200) return null; // 204: nothing is playing
    return response.json().catch(() => null);
  }

  const nextTrack = async () => parseNext(await read('/me/player/queue'));
  // Everything Spotify says it plays next, its own queue first; null when it cannot be asked.
  const queuedUris = async () => (await read('/me/player/queue'))?.queue?.map((item) => item?.uri) ?? null;
  const upcoming = async () => ((await read('/me/player/queue'))?.queue || []).map(parseTrack).filter(Boolean).slice(0, MAX_UPCOMING);

  // Null when Spotify cannot be asked, an empty list when nothing was found.
  async function search(text) {
    const query = new URLSearchParams({ type: 'track', limit: MAX_RESULTS, q: String(text).slice(0, 100) });
    const body = await read(`/search?${query}`);
    return body ? (body.tracks?.items || []).map(parseTrack).filter(Boolean) : null;
  }

  // Songs, artists and albums for the search screen; null when Spotify cannot be asked.
  async function browse(text) {
    const q = String(text).slice(0, 100);
    const body = await read(`/search?${new URLSearchParams({ type: 'track,artist,album', limit: MAX_RESULTS, q })}`);
    if (!body) return null;
    const artists = (body.artists?.items || []).map(parseArtist).filter(Boolean);
    return {
      tracks: (body.tracks?.items || []).map(parseTrack).filter(Boolean),
      artists, albums: (body.albums?.items || []).map(parseAlbum).filter(Boolean), best: bestArtist(artists, q)
    };
  }

  // Spotify no longer gives an artist's top songs; a search on the name comes closest.
  async function artistTracks(id, name) {
    const q = `artist:"${String(name).replace(/"/g, '').slice(0, 80)}"`;
    const body = await read(`/search?${new URLSearchParams({ type: 'track', limit: MAX_RESULTS, q })}`);
    return (body?.tracks?.items || []).filter((item) => item?.artists?.some((artist) => artist.id === id)).map(parseTrack).filter(Boolean);
  }

  async function artistAlbums(id, offset = 0) {
    if (!SPOTIFY_ID.test(id)) return { albums: [], more: false };
    const query = new URLSearchParams({ include_groups: 'album,single', limit: MAX_RESULTS, offset: Math.max(0, Math.floor(offset) || 0) });
    const body = await read(`/artists/${id}/albums?${query}`);
    return { albums: (body?.items || []).map(parseAlbum).filter(Boolean), more: Boolean(body?.next) };
  }

  // Songs by exactly this artist, from a random page so it is not always the same ten.
  async function tracksByArtist(name, random = Math.random) {
    const q = `artist:"${String(name).replace(/"/g, '').slice(0, 80)}"`;
    const wanted = plainName(name);
    const at = async (offset) => {
      const body = await read(`/search?${new URLSearchParams({ type: 'track', limit: MAX_RESULTS, offset, q })}`);
      return (body?.tracks?.items || []).filter((item) => item?.artists?.some((artist) => plainName(artist.name) === wanted)).map(parseTrack).filter(Boolean);
    };
    const offset = Math.floor(random() * 3) * MAX_RESULTS;
    const found = await at(offset);
    return found.length || !offset ? found : at(0);
  }

  // Every page of a list; Spotify gives 50 at a time.
  async function pages(route) {
    const items = [];
    for (let page = 0; page < MAX_PLAYLIST_PAGES; page++) {
      const body = await read(`${route}?limit=50&offset=${page * 50}`, true);
      if (!body) return page ? items : null;
      items.push(...(body.items || []));
      if (!body.next) break;
    }
    return items;
  }

  // The user's own and followed playlists; null when Spotify does not give them.
  async function playlists() {
    if (!canReadPlaylists()) return null;
    const items = await pages('/me/playlists');
    return items && items.filter((item) => SPOTIFY_ID.test(item?.id) && item.name)
      .map((item) => ({ id: item.id, name: item.name, count: item.items?.total ?? item.tracks?.total ?? 0 }));
  }

  // Spotify only gives the songs of playlists you made or work on; others come back empty.
  async function playlistTracks(id) {
    if (!SPOTIFY_ID.test(id) || !canReadPlaylists()) return [];
    const items = await pages(`/playlists/${id}/items`);
    return (items || []).map((entry) => parseTrack(entry?.item ?? entry?.track)).filter(Boolean);
  }

  // The tracks of an album; Spotify leaves the album itself out, so the cover comes from the caller.
  async function albumTracks(id, cover = '') {
    if (!SPOTIFY_ID.test(id)) return [];
    const body = await read(`/albums/${id}/tracks?limit=50`);
    return (body?.items || []).map((item) => parseTrack({ ...item, album: { images: [{ url: cover }] } })).filter(Boolean);
  }

  // Starts an artist or an album, in place of what Spotify was playing.
  async function play(uri) {
    if (!CONTEXT_URI.test(uri) || !canControl()) return false;
    const response = await call('/me/player/play', 'PUT', { context_uri: uri });
    if (response?.status === 404) problem = 'spotify speelt nergens: start eerst een nummer';
    return Boolean(response?.ok);
  }

  // Puts a track in Spotify's own queue. True when Spotify took it.
  async function queueTrack(uri) {
    if (!TRACK_URI.test(uri) || !canControl()) return false;
    const response = await call(`/me/player/queue?${new URLSearchParams({ uri })}`, 'POST');
    if (response?.status === 404) problem = 'spotify speelt nergens: start eerst een nummer';
    return Boolean(response?.ok);
  }

  return { status, connect, nextTrack, upcoming, queuedUris, search, browse, artistTracks, tracksByArtist, playlists, playlistTracks, artistAlbums, albumTracks, play, queueTrack, disconnect: () => { cancelLogin(); forget(); problem = ''; return status(); } };
}

module.exports = { createSpotifyAccount, challengeFor, parseNext, parseTrack, TRACK_URI };
