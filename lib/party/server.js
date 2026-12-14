// The phone version: a small web server on the home network for guests and the host.
// Everything a phone sends is untrusted.
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { createQueue } = require('./queue');
const { createRateLimit } = require('./rate-limit');
const { isVideoId, looksLikeLink, parseYouTubeLink } = require('./links');
const { pickLanAddress, ownAddresses } = require('./network');
const youtubeSearch = require('./youtube-search');
const { createShare, parsePhoto, MAX_PHOTO_BYTES } = require('./share');
const { toTargetUrl } = require('../web-screen');
const { TRACK_URI } = require('../spotify-account');

const PHONE_DIR = path.join(__dirname, '..', '..', 'phone');
// A fixed list: the request path is never turned into a file path.
const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8']
};
const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: https://i.ytimg.com https://*.scdn.co; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Cache-Control': 'no-store'
};
const MAX_BODY_BYTES = 2048;
const MAX_PHOTO_BODY_BYTES = Math.ceil(MAX_PHOTO_BYTES * 1.4) + 200;
const EXPIRY_CHECK_MS = 15000;
const MAX_GUESTS = 300;
const MAX_NAME_LENGTH = 24;
const MAX_SONG_SECONDS = 15 * 60;
const MAX_RESULTS = 12;
const MAX_LOOKUPS_AT_ONCE = 4;
const MAX_COVER_BYTES = 3 * 1024 * 1024;
const NUDGE_STEPS = [-5, -0.5, 0.5, 5];
const RATINGS = ['up', 'down', ''];
const REFUSALS = {
  duplicate: 'Dit nummer staat al in de lijst. Stem erop.',
  limit: 'Je hebt al 2 nummers in de lijst. Wacht tot er een gespeeld is.',
  full: 'De lijst is vol.'
};
const NOT_PLAYABLE = 'Deze video mag niet buiten YouTube afspelen (bijvoorbeeld 18+). Kies een andere.';
const SHARE_REFUSALS = {
  off: 'Delen op de tv staat nu uit.',
  blocked: 'Je kunt nu niets op de tv zetten.',
  wait: 'Je kunt elke 2 minuten één site delen.',
  full: 'Er kunnen maximaal 10 foto\'s tegelijk.',
  gone: 'Iemand anders is nu op de tv.'
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const randomToken = () => crypto.randomBytes(32).toString('base64url');
const digest = (text) => crypto.createHash('sha256').update(String(text)).digest();
const clean = (text, length) => String(text ?? '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, length);

function cleanName(value) {
  const name = typeof value === 'string' ? clean(value, MAX_NAME_LENGTH).trim() : '';
  if (!name) throw new HttpError(400, 'Vul een naam in.');
  return name;
}

function readBody(request, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const tooLarge = () => reject(new HttpError(413, 'Te veel gegevens.'));
    if (Number(request.headers['content-length']) > maxBytes) return tooLarge();
    const chunks = [];
    let size = 0;
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) { chunks.length = 0; tooLarge(); } else chunks.push(chunk);
    });
    request.on('error', reject);
    request.on('end', () => {
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { body = null; }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return reject(new HttpError(400, 'Ongeldig verzoek.'));
      resolve(body);
    });
  });
}

function send(response, status, body, type = 'application/json; charset=utf-8') {
  if (response.headersSent || response.destroyed) return;
  response.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': type, ...(status === 413 ? { Connection: 'close' } : {}) });
  response.end(Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

// music: { search(text) } looks in Spotify and gives null when it cannot; then YouTube is searched.
function createPartyServer({ search = youtubeSearch.search, lookup = youtubeSearch.lookup, playable = async () => true, music, actions = {}, history = () => [] } = {}) {
  const queue = createQueue();
  const share = createShare();
  const shareListeners = new Set();
  let sharedKey = ''; // to tell the TV only about changes
  const guests = new Map(); // token -> guest
  const listeners = new Set();
  const videos = new Map(); // video id -> details that came from YouTube, never from a phone
  const hostToken = randomToken();
  let server, boundHost, port, expiry;
  let nowPlaying = null;
  let cover = { source: '', url: '', data: null, type: '', version: '' };
  let lookups = 0;

  const limits = {
    any: createRateLimit(300, 10000),
    join: createRateLimit(10, 600000),
    search: createRateLimit(15, 60000),
    searchAll: createRateLimit(90, 60000),
    add: createRateLimit(20, 60000),
    vote: createRateLimit(60, 60000),
    host: createRateLimit(100, 10000),
    wrongHost: createRateLimit(10, 60000),
    share: createRateLimit(10, 60000),
    photo: createRateLimit(40, 60000),
    browse: createRateLimit(120, 60000)
  };
  const limit = (name, key) => {
    if (!limits[name](key)) throw new HttpError(429, 'Even rustig aan, probeer het zo weer.');
  };

  const changed = () => {
    for (const listener of listeners) {
      try { listener(queue.list()); } catch (error) { console.error('party: listener failed:', error.message); }
    }
  };

  function shareChanged() {
    const shown = share.current();
    const key = shown ? [shown.kind, shown.by, shown.url, shown.at, shown.index, shown.photos?.length, shown.photos?.at(-1)?.slice(-40)].join(' ') : '';
    if (key === sharedKey) return;
    sharedKey = key;
    for (const listener of shareListeners) {
      try { listener(shown); } catch (error) { console.error('party: listener failed:', error.message); }
    }
  }

  const refuseShare = (reason) => {
    if (reason) throw new HttpError(reason === 'wait' ? 429 : 409, SHARE_REFUSALS[reason]);
    shareChanged();
  };

  function remember(video) {
    videos.delete(video.id);
    videos.set(video.id, video);
    if (videos.size > 500) videos.delete(videos.keys().next().value);
    return video;
  }

  // A video as YouTube describes it, or null when it is no good for the list.
  function toVideo(raw) {
    const duration = Math.round(Number(raw?.duration));
    if (!raw || !isVideoId(raw.id) || !(duration > 0) || duration > MAX_SONG_SECONDS) return null;
    return { id: raw.id, title: clean(raw.title, 200), channel: clean(raw.channel, 100), duration };
  }

  async function ask(work) {
    if (lookups >= MAX_LOOKUPS_AT_ONCE) throw new HttpError(429, 'Het is druk, probeer het zo weer.');
    lookups++;
    try {
      return await work();
    } catch (error) {
      console.error('party: YouTube failed:', error.message);
      throw new HttpError(502, 'YouTube is nu niet bereikbaar.');
    } finally {
      lookups--;
    }
  }

  // A Spotify track is kept under its address, which is its id in the list.
  const toTrack = (track) => (TRACK_URI.test(track?.uri) && track.duration > 0 && track.duration <= MAX_SONG_SECONDS
    ? { id: track.uri, uri: track.uri, title: clean(track.title, 200), channel: clean(track.artist, 100), duration: Math.round(track.duration),
      cover: /^https:\/\/[a-z0-9-]+\.scdn\.co\//.test(track.cover || '') ? track.cover : '' }
    : null);

  async function findSongs(text) {
    const tracks = await music?.search(text).catch((error) => {
      console.error('party: Spotify failed:', error.message);
      return null;
    });
    if (tracks) return tracks.map(toTrack).filter(Boolean).map(remember);
    const found = await ask(() => search(text));
    return (found || []).map(toVideo).filter(Boolean).slice(0, MAX_RESULTS).map(remember);
  }

  const findVideo = async (videoId) => {
    if (videos.has(videoId)) return videos.get(videoId);
    if (!isVideoId(videoId)) return null; // a Spotify track must come from a search
    const raw = await ask(() => lookup(videoId));
    const video = raw?.id === videoId ? toVideo(raw) : null;
    return video && remember(video);
  };

  function setCover(source) {
    const value = typeof source === 'string' ? source : '';
    if (value === cover.source) return;
    cover = { source: value, url: '', data: null, type: '', version: '' };
    const inline = /^data:(image\/(?:jpeg|png|gif|webp));base64,/.exec(value);
    if (inline && value.length < MAX_COVER_BYTES * 1.4) {
      // Served as a separate picture, so it is not sent again with every update.
      const data = Buffer.from(value.slice(inline[0].length), 'base64');
      const version = digest(data).toString('hex').slice(0, 16);
      Object.assign(cover, { data, type: inline[1], version, url: `/api/cover?v=${version}` });
      return;
    }
    try {
      const url = new URL(value);
      url.protocol = url.protocol === 'http:' ? 'https:' : url.protocol;
      const trusted = url.hostname.endsWith('.scdn.co') || url.hostname === 'i.ytimg.com';
      if (url.protocol === 'https:' && trusted && !url.port && !url.username) cover.url = url.href;
    } catch { /* no usable cover */ }
  }

  const stateFor = (guest, isHost) => ({
    now: nowPlaying && { ...nowPlaying, cover: cover.url },
    queue: queue.listFor(guest),
    me: { name: guest.name, pending: queue.pending(guest), max: queue.maxPending },
    share: share.stateFor(guest, isHost),
    isHost
  });

  function isHostRequest(request, ip) {
    const given = request.headers['x-host-token'];
    if (!given) return false;
    if (crypto.timingSafeEqual(digest(given), digest(hostToken))) return true;
    limit('wrongHost', ip);
    return false;
  }

  function guestOf(request) {
    const guest = guests.get(String(request.headers['x-guest-token'] || ''));
    if (!guest) throw new HttpError(401, 'Meld je opnieuw aan.');
    return guest;
  }

  // Only our own address: a website that points its own name at this PC gets nothing.
  function isOwnHost(header) {
    const names = ['127.0.0.1', 'localhost', ...(boundHost === '0.0.0.0' ? ownAddresses() : [])];
    return names.some((name) => header === `${name}:${port}` || (port === 80 && header === name));
  }

  const hostActions = {
    '/api/host/remove': (body) => {
      if (!queue.remove(String(body.id))) throw new HttpError(404, 'Dit nummer staat niet meer in de lijst.');
      changed();
    },
    '/api/host/skip': () => actions.skip?.(),
    '/api/host/sharing': (body) => {
      share.setEnabled(body.enabled === true);
      shareChanged();
    },
    '/api/host/block': (body) => {
      if (!share.block(String(body.id), body.blocked === true)) throw new HttpError(404, 'Deze gast is niet meer bekend.');
      shareChanged();
    },
    '/api/host/clear': () => {
      share.clear();
      shareChanged();
    },
    '/api/host/rate': (body) => {
      if (!RATINGS.includes(body.rating)) throw new HttpError(400, 'Ongeldig verzoek.');
      return actions.rate?.(body.rating);
    },
    '/api/host/nudge': (body) => {
      if (!NUDGE_STEPS.includes(body.seconds)) throw new HttpError(400, 'Ongeldig verzoek.');
      return actions.nudge?.(body.seconds);
    }
  };

  const guestActions = {
    async '/api/search'(body, guest, ip) {
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      const isLink = looksLikeLink(text);
      if (!text || text.length > (isLink ? 300 : 100)) throw new HttpError(400, 'Typ een titel of plak een YouTube-link.');
      limit('search', ip);
      limit('searchAll', 'all');
      if (isLink) {
        const id = parseYouTubeLink(text);
        if (!id) throw new HttpError(400, 'Dit is geen YouTube-link naar een video.');
        const video = await findVideo(id);
        if (!video) throw new HttpError(404, 'Deze video kan niet in de lijst (live, te lang of niet gevonden).');
        return { results: [video] };
      }
      return { results: await findSongs(text) };
    },
    async '/api/add'(body, guest, ip) {
      if (!isVideoId(body.videoId) && !TRACK_URI.test(body.videoId)) throw new HttpError(400, 'Ongeldig verzoek.');
      limit('add', ip);
      const refuse = (reason) => { if (reason) throw new HttpError(409, REFUSALS[reason]); };
      refuse(queue.refusal(guest, body.videoId));
      const video = await findVideo(body.videoId);
      if (!video) throw new HttpError(404, 'Deze video kan niet in de lijst (live, te lang of niet gevonden).');
      if (!video.uri && !await playable(video.id)) throw new HttpError(409, NOT_PLAYABLE);
      refuse(queue.add(guest, video)); // again: another request may have come first
      changed();
    },
    '/api/vote'(body, guest, ip) {
      limit('vote', ip);
      if (!queue.vote(guest, String(body.id))) throw new HttpError(404, 'Dit nummer staat niet meer in de lijst.');
      changed();
    },
    '/api/share'(body, guest, ip, isHost) {
      limit('share', ip);
      const text = typeof body.url === 'string' ? body.url.trim() : '';
      // Only an address: whatever would be searched for instead is refused.
      const target = text && !/\s/.test(text) && /[.:]/.test(text) ? toTargetUrl(text) : { ok: false, reason: 'invalid' };
      if (!target.ok || target.url.startsWith('https://duckduckgo.com/?q=')) {
        throw new HttpError(400, target.reason === 'address' ? 'Adressen in het thuisnetwerk kunnen niet.' : 'Plak een gewoon webadres.');
      }
      refuseShare(share.site(guest, target.url, isHost));
    },
    '/api/photos/add'(body, guest, ip, isHost) {
      limit('photo', ip);
      const photo = parsePhoto(body.data);
      if (!photo) throw new HttpError(400, 'Deze foto lukt niet.');
      refuseShare(share.addPhoto(guest, photo, { isFirst: body.first === true, isHost }));
    },
    '/api/photos/show'(body, guest, ip, isHost) {
      limit('browse', ip);
      if (!share.show(guest, body.index, isHost)) throw new HttpError(409, SHARE_REFUSALS.gone);
      shareChanged();
    },
    '/api/photos/done'(body, guest, ip, isHost) {
      limit('browse', ip);
      share.done(guest, isHost);
      shareChanged();
    },
    '/api/profile'(body, guest, ip) {
      limit('vote', ip);
      guest.name = cleanName(body.name);
      changed();
    }
  };

  async function handle(request, response) {
    const ip = request.socket.remoteAddress || '';
    limit('any', ip);
    const host = String(request.headers.host || '').toLowerCase();
    if (!isOwnHost(host)) throw new HttpError(421, 'Onbekend adres.');
    const [route, query = ''] = request.url.split('?');

    if (request.method === 'GET') {
      if (Object.hasOwn(FILES, route)) {
        const [name, type] = FILES[route];
        return send(response, 200, await fs.promises.readFile(path.join(PHONE_DIR, name)), type);
      }
      if (route === '/api/cover' && cover.data && query === `v=${cover.version}`) return send(response, 200, cover.data, cover.type);
      if (route === '/api/state') return send(response, 200, stateFor(guestOf(request), isHostRequest(request, ip)));
      if (route === '/api/history') {
        guestOf(request);
        const entries = (await history() || []).slice(-200);
        return send(response, 200, { history: entries.map((entry) => ({ time: Number(entry.time) || 0, title: clean(entry.title, 150), artist: clean(entry.artist, 100) })) });
      }
      throw new HttpError(404, 'Niet gevonden.');
    }
    if (request.method !== 'POST') throw new HttpError(405, 'Niet toegestaan.');

    // Another website must not be able to act with this phone.
    const site = request.headers['sec-fetch-site'];
    if (request.headers.origin !== `http://${host}` || (site && site !== 'same-origin')) throw new HttpError(403, 'Niet toegestaan.');
    if (!/^application\/json\s*(;|$)/i.test(request.headers['content-type'] || '')) throw new HttpError(415, 'Ongeldig verzoek.');

    if (route === '/api/join') {
      const name = cleanName((await readBody(request)).name);
      limit('join', ip);
      if (guests.size >= MAX_GUESTS) throw new HttpError(503, 'Er doen al te veel telefoons mee.');
      const token = randomToken();
      const id = crypto.randomBytes(9).toString('base64url');
      // On the wifi every phone has its own address; on this PC itself there is nothing to tell apart.
      guests.set(token, { id, name, voter: ip === '127.0.0.1' ? id : ip });
      return send(response, 200, { token });
    }
    if (Object.hasOwn(hostActions, route)) {
      limit('host', ip);
      if (!isHostRequest(request, ip)) throw new HttpError(403, 'Alleen de hoofdtelefoon mag dit.');
      await hostActions[route](await readBody(request));
      return send(response, 200, { ok: true });
    }
    if (Object.hasOwn(guestActions, route)) {
      const guest = guestOf(request);
      const isHost = isHostRequest(request, ip);
      const body = await readBody(request, route === '/api/photos/add' ? MAX_PHOTO_BODY_BYTES : MAX_BODY_BYTES);
      const result = await guestActions[route](body, guest, ip, isHost);
      return send(response, 200, result || stateFor(guest, isHost));
    }
    throw new HttpError(404, 'Niet gevonden.');
  }

  function start({ host = '0.0.0.0', port: wanted = 0, address } = {}) {
    if (!['0.0.0.0', '127.0.0.1'].includes(host)) return Promise.reject(new Error('host must be 0.0.0.0 or 127.0.0.1'));
    if (server) return Promise.reject(new Error('already started'));
    boundHost = host;
    server = http.createServer({ maxHeaderSize: 8192, requestTimeout: 10000, headersTimeout: 5000, connectionsCheckingInterval: 2000 }, (request, response) => {
      handle(request, response).catch((error) => {
        // Never log the request itself: its headers hold tokens.
        if (!error.status) console.error('party: request failed:', error.message);
        send(response, error.status || 500, { error: error.status ? error.message : 'Er ging iets mis.' });
      });
    });
    server.maxConnections = 500;
    expiry = setInterval(shareChanged, EXPIRY_CHECK_MS);
    expiry.unref?.();
    return new Promise((resolve, reject) => {
      const failed = (error) => { server = null; reject(error); };
      server.once('error', failed);
      server.listen(wanted, host, () => {
        server.off('error', failed);
        server.on('error', (error) => console.error('party: server error:', error.message));
        port = server.address().port;
        const url = `http://${host === '127.0.0.1' ? host : address || pickLanAddress()}:${port}/`;
        // Behind "#" the token is never sent along in a request address.
        resolve({ url, hostUrl: `${url}#host=${hostToken}` });
      });
    });
  }

  function stop() {
    if (!server) return Promise.resolve();
    clearInterval(expiry);
    const closing = server;
    server = null;
    return new Promise((resolve) => {
      closing.close(() => resolve());
      closing.closeAllConnections();
    });
  }

  return {
    start,
    stop,
    setNowPlaying(info) {
      setCover(info?.cover);
      nowPlaying = info ? {
        title: clean(info.title, 200), artist: clean(info.artist, 100),
        source: clean(info.source, 20), clipTitle: clean(info.clipTitle, 200)
      } : null;
    },
    queue: {
      takeNext() {
        const item = queue.takeNext();
        if (item) changed();
        return item;
      },
      list: () => queue.list(),
      // For the TV itself, which needs no phone and has no limit.
      async search(text) {
        return findSongs(String(text).slice(0, 100));
      },
      async add(id, name) {
        const song = videos.get(id);
        if (!song) return 'gone';
        if (!song.uri && !await playable(song.id)) return 'unplayable';
        // The TV counts as a new guest every time, so it has no limit.
        const own = `tv-${randomToken()}`;
        const reason = queue.add({ id: own, name: clean(name, MAX_NAME_LENGTH), voter: own }, song);
        if (!reason) changed();
        return reason;
      },
      bump(id) {
        if (queue.bump(String(id))) changed();
      },
      remove(id) {
        if (queue.remove(String(id))) changed();
      }
    },
    // The TV closed the shared site or photos itself.
    clearShare() {
      share.clear();
      shareChanged();
    },
    onShare(callback) {
      shareListeners.add(callback);
      return () => shareListeners.delete(callback);
    },
    onChange(callback) {
      listeners.add(callback);
      return () => listeners.delete(callback);
    }
  };
}

module.exports = { createPartyServer };
