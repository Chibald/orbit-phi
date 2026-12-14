// The link with the Spotify account: which song comes next, searching, and adding requests to Spotify's queue.
// Authorisation code flow with PKCE: a client id is enough, there is no secret.
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const PORT = 8898;
const CONTROL_SCOPE = 'user-modify-playback-state';
const SCOPE = `user-read-playback-state ${CONTROL_SCOPE}`;
const AUTHORIZE_URL = 'https://accounts.spotify.com/authorize';
const TOKEN_URL = 'https://accounts.spotify.com/api/token';
const API_URL = 'https://api.spotify.com/v1';
const LOGIN_TIMEOUT_MS = 5 * 60 * 1000;
const REFUSED_PAUSE_MS = 10 * 60 * 1000;
const MAX_RESULTS = 10; // the most Spotify gives a personal app
const MAX_UPCOMING = 5;
const TRACK_URI = /^spotify:track:[A-Za-z0-9]{22}$/;

const challengeFor = (verifier) => crypto.createHash('sha256').update(verifier).digest('base64url');

// A track as orbit shows it, or null when it is something else (a podcast, a broken answer).
function parseTrack(item) {
  const artist = item?.artists?.[0]?.name;
  if (item?.type !== 'track' || !TRACK_URI.test(item.uri) || !artist || !item.name) return null;
  const cover = item.album?.images?.at(-1)?.url;
  return { uri: item.uri, title: item.name, artist, duration: Math.round((item.duration_ms || 0) / 1000), ...(cover && { cover }) };
}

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
  const status = () => ({ clientId: load().clientId, connected: Boolean(load().refreshToken), canControl: canControl(), redirectUri: redirectUri(), problem });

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
    forget();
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
  async function call(route, method = 'GET', isRetry = false) {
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
      response = await fetch(API_URL + route, { method, headers: { Authorization: `Bearer ${access.token}` }, signal: AbortSignal.timeout(8000) });
    } catch { return null; }
    if (response.status === 401 && !isRetry) { access = null; return call(route, method, true); }
    if (response.status === 429) blockedUntil = now() + (Number(response.headers.get('retry-after')) || 30) * 1000;
    if (response.status === 403) {
      blockedUntil = now() + REFUSED_PAUSE_MS;
      problem = 'spotify weigert: Premium nodig, en je account moet bij de app staan';
    }
    if (response.status === 200) problem = '';
    return response;
  }

  async function read(route) {
    const response = await call(route);
    if (response?.status !== 200) return null; // 204: nothing is playing
    return response.json().catch(() => null);
  }

  const nextTrack = async () => parseNext(await read('/me/player/queue'));
  const upcoming = async () => ((await read('/me/player/queue'))?.queue || []).map(parseTrack).filter(Boolean).slice(0, MAX_UPCOMING);

  // Null when Spotify cannot be asked, an empty list when nothing was found.
  async function search(text) {
    const query = new URLSearchParams({ type: 'track', limit: MAX_RESULTS, q: String(text).slice(0, 100) });
    const body = await read(`/search?${query}`);
    return body ? (body.tracks?.items || []).map(parseTrack).filter(Boolean) : null;
  }

  // Puts a track in Spotify's own queue. True when Spotify took it.
  async function queueTrack(uri) {
    if (!TRACK_URI.test(uri) || !canControl()) return false;
    const response = await call(`/me/player/queue?${new URLSearchParams({ uri })}`, 'POST');
    if (response?.status === 404) problem = 'spotify speelt nergens: start eerst een nummer';
    return Boolean(response?.ok);
  }

  return { status, connect, nextTrack, upcoming, search, queueTrack, disconnect: () => { cancelLogin(); forget(); problem = ''; return status(); } };
}

module.exports = { createSpotifyAccount, challengeFor, parseNext, parseTrack, TRACK_URI };
