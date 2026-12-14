// "Direct op tv": shows a website or YouTube video in its own locked-down view on top of our page.
// The shown pages are untrusted. All their traffic goes through a small proxy in this process,
// which resolves every name itself and only connects to public addresses.
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const dns = require('node:dns');
const path = require('node:path');

const PARTITION = 'web-screen'; // without "persist:" nothing of it is written to disk
const SEARCH_URL = 'https://duckduckgo.com/?q=';
const YOUTUBE_SEARCH_URL = 'https://www.youtube.com/results?search_query=';
const MAX_INPUT = 2000;
const MAX_URL = 4000;
const MAX_SESSIONS = 50;
const MAX_PAGES = 200;
const COMMANDS = ['back', 'forward', 'reload', 'stop', 'close'];
const PRIVATE_SUFFIXES = ['localhost', 'local', 'localdomain', 'internal', 'intranet', 'lan', 'home', 'corp', 'home.arpa'];

// ---------- Addresses ----------
const blockList = (type, ranges) => {
  const list = new net.BlockList();
  for (const [address, prefix] of ranges) list.addSubnet(address, prefix, type);
  return list;
};
const PRIVATE_IPV4 = blockList('ipv4', [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]
]);
// For IPv6 only normal internet addresses are allowed, minus the ranges that hide an IPv4 address.
const GLOBAL_IPV6 = blockList('ipv6', [['2000::', 3]]);
const SPECIAL_IPV6 = blockList('ipv6', [['2001::', 32], ['2001:db8::', 32], ['2002::', 16]]);

function isPrivateAddress(address) {
  const family = net.isIP(address);
  if (family === 4) return PRIVATE_IPV4.check(address, 'ipv4');
  if (family !== 6 || address.includes('%')) return true;
  return !GLOBAL_IPV6.check(address, 'ipv6') || SPECIAL_IPV6.check(address, 'ipv6');
}

// This PC itself and its IPv6 neighbours can have public-looking addresses.
function isOwnNetwork(address, interfaces = os.networkInterfaces()) {
  const list = new net.BlockList();
  for (const entry of Object.values(interfaces).flat()) {
    const family = net.isIP(entry.address);
    if (entry.internal || !family || entry.address.includes('%')) continue;
    if (family === 4) list.addAddress(entry.address, 'ipv4');
    else list.addSubnet(entry.address, 64, 'ipv6');
  }
  return list.check(address, net.isIP(address) === 6 ? 'ipv6' : 'ipv4');
}

// Expects a hostname as URL gives it: lower case, IPv4 normalised, IPv6 between brackets.
function isBlockedHost(hostname) {
  const host = String(hostname).toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!host) return true;
  if (net.isIP(host)) return isPrivateAddress(host);
  if (!host.includes('.')) return true; // "router", "localhost" and other names inside the house
  return PRIVATE_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
}

function checkUrl(input) {
  if (typeof input !== 'string' || input.length > MAX_URL) return { ok: false, reason: 'invalid' };
  let url;
  try { url = new URL(input); } catch { return { ok: false, reason: 'invalid' }; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, reason: 'protocol' };
  if (url.username || url.password) return { ok: false, reason: 'credentials' };
  if (isBlockedHost(url.hostname)) return { ok: false, reason: 'address' };
  return { ok: true, url: url.href };
}

// Every request of a shown page, also pictures, scripts and sockets.
function isAllowedRequest(input) {
  if (/^(data|blob|about):/i.test(input)) return true;
  return checkUrl(String(input).replace(/^ws(s?):/i, 'http$1:')).ok;
}

const LOOKS_LIKE_ADDRESS = /^(localhost|\[[0-9a-f:.]+\]|\d{1,3}(\.\d{1,3}){3}|([\p{L}\p{N}_-]+\.)+(\p{L}{2,}|xn--[a-z0-9-]+)\.?)(:\d{1,5})?$/iu;

// What was typed in the address field: an address, or something to search for.
function toTargetUrl(input, kind) {
  const text = typeof input === 'string' ? input.trim() : '';
  if (!text || text.length > MAX_INPUT || /[\u0000-\u001f\u007f]/.test(text)) return { ok: false, reason: 'invalid' };
  if (!/\s/.test(text)) {
    if (/^https?:\/\//i.test(text)) return checkUrl(text);
    if (LOOKS_LIKE_ADDRESS.test(text.split(/[/?#]/)[0])) return checkUrl(`https://${text}`);
    if (/^[a-z][a-z0-9+.-]*:/i.test(text)) return { ok: false, reason: 'protocol' };
  }
  const base = kind === 'youtube' ? YOUTUBE_SEARCH_URL : SEARCH_URL;
  return checkUrl(base + encodeURIComponent(text.toWellFormed()));
}

// The renderer says where the view goes; keep it inside the window.
function checkBounds(input, width, height) {
  const number = (value, max) => (Number.isFinite(value) ? Math.round(Math.min(max, Math.max(0, value))) : null);
  const x = number(input?.x, width), y = number(input?.y, height);
  if (x === null || y === null) return null;
  const w = number(input.width, width - x), h = number(input.height, height - y);
  return w === null || h === null ? null : { x, y, width: w, height: h };
}

// ---------- History of the evening ----------
// The same page written differently: YouTube reloads with an extra "themeRefresh" and rewrites searches.
function pageKey(address) {
  const url = new URL(address);
  url.searchParams.delete('themeRefresh');
  url.searchParams.sort();
  return url.href;
}

function addVisit(sessions, id, visit) {
  const list = sessions.map((entry) => ({ ...entry, pages: [...entry.pages] }));
  let current = list.find((entry) => entry.id === id);
  if (!current) list.push(current = { id, pages: [] });
  const url = visit.url.slice(0, MAX_URL), title = String(visit.title || '').slice(0, 200);
  const last = current.pages.at(-1);
  if (last && pageKey(last.url) === pageKey(url)) current.pages[current.pages.length - 1] = { ...last, url, title: title || last.title };
  else current.pages.push({ time: visit.time, url, title });
  current.pages = current.pages.slice(-MAX_PAGES);
  return list.slice(-MAX_SESSIONS);
}

function setTitle(sessions, id, url, title) {
  return sessions.map((entry) => {
    if (entry.id !== id || entry.pages.at(-1)?.url !== url.slice(0, MAX_URL)) return entry;
    return { ...entry, pages: [...entry.pages.slice(0, -1), { ...entry.pages.at(-1), title: String(title).slice(0, 200) }] };
  });
}

function createHistory(folder) {
  const file = () => {
    // A party runs past midnight: until 6 a.m. still counts as the previous day.
    const date = new Date(Date.now() - 6 * 3600 * 1000);
    const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    return path.join(folder, `web-history-${day}.json`);
  };
  const read = () => {
    try {
      const list = JSON.parse(fs.readFileSync(file(), 'utf8'));
      return Array.isArray(list) ? list.filter((entry) => Array.isArray(entry?.pages)) : [];
    } catch { return []; }
  };
  const write = (list) => {
    try {
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(file(), JSON.stringify(list, null, 2));
    } catch (error) { console.error('web history not saved:', error.message); }
  };
  return {
    read,
    visit: (id, visit) => write(addVisit(read(), id, visit)),
    title: (id, url, title) => write(setTitle(read(), id, url, title))
  };
}

// ---------- The proxy ----------
const BLOCKED_PAGE = '<!doctype html><meta charset="utf-8"><body style="background:#151515;color:#eeeaf0;font:28px sans-serif;text-align:center;padding-top:20vh">Dit adres is geblokkeerd of niet te vinden.';

// Returns the addresses to connect to, so the name cannot point somewhere else after the check.
async function resolvePublic(hostname, lookup = dns.promises.lookup, interfaces) {
  if (isBlockedHost(hostname)) throw new Error('blocked host');
  const host = hostname.replace(/^\[|\]$/g, '');
  const family = net.isIP(host);
  const addresses = family ? [{ address: host, family }] : await lookup(host, { all: true });
  if (!addresses.length || addresses.some(({ address }) => isPrivateAddress(address) || isOwnNetwork(address, interfaces))) {
    throw new Error('blocked address');
  }
  return addresses;
}

function createProxy({ lookup, connect = net.connect, interfaces } = {}) {
  const sockets = new Set();
  const track = (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => socket.destroy());
    return socket;
  };
  // Connects only to the addresses that were just checked.
  const open = (host, port, addresses) => track(connect({
    host: host.replace(/^\[|\]$/g, ''), port, autoSelectFamily: true,
    lookup: (name, options, done) => (options.all ? done(null, addresses) : done(null, addresses[0].address, addresses[0].family))
  }));

  const server = http.createServer(async (request, response) => {
    const refuse = () => {
      response.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' });
      response.end(BLOCKED_PAGE);
    };
    try {
      const target = checkUrl(request.url);
      if (!target.ok || !target.url.startsWith('http:')) return refuse();
      const url = new URL(target.url);
      const addresses = await resolvePublic(url.hostname, lookup, interfaces);
      const { 'proxy-authorization': authorization, 'proxy-connection': connection, ...headers } = request.headers;
      const upstream = http.request({
        method: request.method, path: url.pathname + url.search, headers: { ...headers, host: url.host },
        createConnection: () => open(url.hostname, Number(url.port || 80), addresses)
      }, (answer) => {
        response.writeHead(answer.statusCode, answer.headers);
        answer.pipe(response);
      });
      upstream.on('error', () => (response.headersSent ? response.destroy() : refuse()));
      response.on('close', () => upstream.destroy());
      request.pipe(upstream);
    } catch { refuse(); }
  });

  // HTTPS and web sockets arrive as a tunnel to "host:port".
  server.on('connect', async (request, client, head) => {
    track(client);
    try {
      const match = /^(\[[0-9a-fA-F:.]+\]|[^\s/\\:@?#[\]%]+):(\d{1,5})$/.exec(request.url);
      const port = Number(match?.[2]);
      if (!match || !port || port > 65535) throw new Error('bad target');
      const { hostname } = new URL(`http://${match[1]}`);
      const addresses = await resolvePublic(hostname, lookup, interfaces);
      if (client.destroyed) return;
      const upstream = open(hostname, port, addresses);
      upstream.once('connect', () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        upstream.write(head);
        upstream.pipe(client);
        client.pipe(upstream);
      });
      upstream.on('close', () => client.destroy());
      client.on('close', () => upstream.destroy());
    } catch {
      client.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    }
  });

  return {
    listen: () => new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => resolve(server.address().port));
    }),
    closeConnections: () => { for (const socket of sockets) socket.destroy(); },
    close: () => {
      for (const socket of sockets) socket.destroy();
      server.closeAllConnections();
      server.close();
    }
  };
}

// ---------- The view ----------
const errorText = (code) => {
  if (code <= -200 && code > -300) return 'Geblokkeerd: het beveiligingscertificaat van deze site klopt niet.';
  if (code === -20 || code === -111) return 'Dit adres is geblokkeerd of niet te vinden.';
  return 'Deze pagina kan niet worden geladen.';
};
const reasonText = (reason) => (reason === 'address' ? 'Adressen in het eigen netwerk zijn geblokkeerd.'
  : reason === 'protocol' ? 'Alleen gewone webadressen (http en https).' : 'Dit adres kan niet.');

// registerHandler must only accept calls from our own page. "network" is for trying things out.
function createWebScreen({ window, registerHandler, folder, network }) {
  const { WebContentsView, session } = require('electron');
  const history = createHistory(folder);
  const proxy = createProxy(network);
  let partition, ready, view, bounds, zoom = 1;
  let open = false, sessionId = null, lastSessionId = 0, error = '', loaded = false;

  async function setUpSession() {
    partition = session.fromPartition(PARTITION, { cache: false });
    const port = await proxy.listen();
    // "<-loopback>": also send localhost and link-local through the proxy, which refuses them.
    await partition.setProxy({ mode: 'fixed_servers', proxyRules: `http://127.0.0.1:${port}`, proxyBypassRules: '<-loopback>' });
    partition.setPermissionRequestHandler((webContents, permission, done) => done(false));
    partition.setPermissionCheckHandler(() => false);
    partition.setDevicePermissionHandler(() => false);
    partition.on('will-download', (event) => event.preventDefault());
    partition.webRequest.onBeforeRequest((details, done) => done({ cancel: !isAllowedRequest(details.url) }));
    partition.setUserAgent(partition.getUserAgent().replace(/ (orbit|Electron)\/\S+/gi, ''));
  }

  const state = () => {
    const contents = view?.webContents;
    return {
      open,
      url: contents?.getURL() || '',
      title: contents?.getTitle() || '',
      loading: Boolean(contents?.isLoading()),
      canGoBack: Boolean(contents?.navigationHistory.canGoBack()),
      canGoForward: Boolean(contents?.navigationHistory.canGoForward()),
      error
    };
  };
  const send = (extra) => {
    if (window.isDestroyed()) return;
    view?.setVisible(open && !error && Boolean(bounds?.width));
    window.webContents.send('web:state', { ...state(), ...extra });
  };

  // A page tried to go somewhere it may not: keep what is shown, if there is anything.
  function refuse(reason) {
    if (!loaded) error = reasonText(reason);
    send({ notice: reasonText(reason) });
  }

  function record(url) {
    if (!checkUrl(url).ok) return;
    if (!sessionId) sessionId = lastSessionId = Math.max(Date.now(), lastSessionId + 1);
    history.visit(sessionId, { time: Date.now(), url, title: view.webContents.getTitle() });
  }

  function load(url) {
    error = '';
    // Failures arrive through "did-fail-load".
    view.webContents.loadURL(url).catch(() => {});
  }

  function createView() {
    view = new WebContentsView({
      webPreferences: {
        session: partition, sandbox: true, contextIsolation: true, nodeIntegration: false, nodeIntegrationInSubFrames: false,
        webviewTag: false, webSecurity: true, allowRunningInsecureContent: false, disableDialogs: true, spellcheck: false
      }
    });
    loaded = false;
    const contents = view.webContents;
    // WebRTC would otherwise talk to the network without the proxy.
    contents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
    contents.setWindowOpenHandler(({ url }) => {
      const target = checkUrl(url);
      if (target.ok) setImmediate(() => { if (view?.webContents === contents) load(target.url); });
      else refuse(target.reason);
      return { action: 'deny' };
    });
    contents.on('will-frame-navigate', (event) => {
      if (!event.isMainFrame && isAllowedRequest(event.url)) return;
      const target = checkUrl(event.url);
      if (target.ok) return;
      event.preventDefault();
      if (event.isMainFrame) refuse(target.reason);
    });
    contents.on('will-redirect', (event) => {
      const target = checkUrl(event.url);
      if (target.ok) return;
      event.preventDefault();
      if (event.isMainFrame) refuse(target.reason);
    });
    contents.on('will-prevent-unload', (event) => event.preventDefault()); // a page may not hold us there
    contents.on('select-bluetooth-device', (event, devices, done) => { event.preventDefault(); done(''); });
    contents.on('select-client-certificate', (event, url, list, done) => { event.preventDefault(); done(); });
    contents.on('did-start-navigation', (event) => {
      if (!event.isMainFrame || event.isSameDocument) return;
      error = '';
      send();
    });
    contents.on('did-navigate', (event, url, code) => {
      loaded = true;
      contents.setZoomFactor(zoom);
      if (code < 400) record(url);
      send();
    });
    contents.on('did-navigate-in-page', (event, url, isMainFrame) => {
      if (!isMainFrame) return;
      record(url);
      send();
    });
    contents.on('page-title-updated', (event, title) => {
      if (sessionId) history.title(sessionId, contents.getURL(), title);
      send();
    });
    contents.on('did-start-loading', () => send());
    contents.on('did-stop-loading', () => send());
    contents.on('did-fail-load', (event, code, description, url, isMainFrame) => {
      if (!isMainFrame || code === -3) return; // -3: replaced by another navigation
      error = errorText(code);
      send();
    });
    contents.on('render-process-gone', () => {
      error = 'Deze pagina is vastgelopen.';
      send();
    });
    view.setVisible(false);
    window.contentView.addChildView(view);
    if (bounds) view.setBounds(bounds);
  }

  function destroyView() {
    if (!view) return;
    const old = view;
    view = null;
    if (!window.isDestroyed()) window.contentView.removeChildView(old);
    if (!old.webContents.isDestroyed()) {
      old.webContents.removeAllListeners('did-stop-loading');
      old.webContents.close();
    }
    proxy.closeConnections();
  }

  function close() {
    open = false;
    error = '';
    sessionId = null;
    destroyView();
    send();
    if (!window.isDestroyed()) window.webContents.focus();
  }

  registerHandler('web:show', () => {
    open = true;
    send();
    return state();
  });
  registerHandler('web:open', async (input, kind) => {
    const target = toTargetUrl(input, kind);
    if (!target.ok) return { ok: false, message: reasonText(target.reason) };
    open = true;
    // Without a working proxy nothing is loaded.
    ready ||= setUpSession();
    await ready;
    if (!open) return { ok: false, message: '' };
    if (!view) createView();
    load(target.url);
    send();
    view.webContents.focus();
    return { ok: true };
  });
  registerHandler('web:command', (name) => {
    if (!COMMANDS.includes(name)) return;
    if (name === 'close') return close();
    if (!view) return;
    const contents = view.webContents;
    const navigation = contents.navigationHistory;
    error = '';
    if (name === 'back' && navigation.canGoBack()) navigation.goBack();
    if (name === 'forward' && navigation.canGoForward()) navigation.goForward();
    if (name === 'reload') contents.reload();
    if (name === 'stop') contents.stop();
    send();
  });
  registerHandler('web:bounds', (input, factor) => {
    const [width, height] = window.getContentSize();
    // The numbers are pixels of our page, which differ from window pixels if that page is zoomed.
    const scale = window.webContents.getZoomFactor();
    const scaled = Object.fromEntries(['x', 'y', 'width', 'height'].map((key) => [key, Number(input?.[key]) * scale]));
    bounds = checkBounds(scaled, width, height);
    // A bigger screen shows the page bigger, so it can be read from the couch.
    zoom = Number.isFinite(factor) ? Math.min(3, Math.max(1, factor)) : 1;
    if (!view || !bounds) return;
    view.setBounds(bounds);
    view.webContents.setZoomFactor(zoom);
    send();
  });
  registerHandler('web:history', () => history.read());

  window.on('closed', () => { view = null; proxy.close(); });

  return { close, view: () => view };
}

module.exports = {
  createWebScreen, createProxy, createHistory, resolvePublic, checkUrl, toTargetUrl, checkBounds,
  isAllowedRequest, isBlockedHost, isPrivateAddress, isOwnNetwork, addVisit, setTitle
};
