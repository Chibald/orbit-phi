const { app, BrowserWindow, WebContentsView, ipcMain, session, desktopCapturer, powerSaveBlocker, safeStorage, shell, clipboard, nativeImage } = require('electron');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const QRCode = require('qrcode');
const spotify = require('./lib/spotify');
const youtube = require('./lib/youtube');
const genre = require('./lib/genre');
const createStore = require('./lib/store');
const { createSpotifyAccount, TRACK_URI } = require('./lib/spotify-account');
const { mostPlayed } = require('./lib/most-played');
const { createSpotifyLine } = require('./lib/spotify-line');
const { createEvening } = require('./lib/evening');
const { createUpdater } = require('./lib/updater');
const { createGames } = require('./lib/games');
const { createStaticServer } = require('./lib/static-server');
const { createGameWindow } = require('./lib/game-window');
const { createFactsClient } = require('./lib/facts-client');
const { createLyrics } = require('./lib/lyrics');
const createProfiles = require('./lib/profiles');
const { estimateOffset } = require('./lib/sync-estimate');
const { createWebScreen } = require('./lib/web-screen');
const { createPartyServer } = require('./lib/party/server');
const youtubeSearch = require('./lib/party/youtube-search');
const { judgeMotion } = require('./lib/motion-detection');
const { pickColor } = require('./lib/ambient-color');
const { createStillCheck } = require('./lib/still-check');
const { buildWifiString } = require('./lib/wifi-qr');

const RENDERER_DIR = path.join(__dirname, 'renderer');
// Files from packages that the page may load, by the name it asks for.
const PACKAGE_FILES = {
  'butterchurn.min.js': require.resolve('butterchurn/lib/butterchurn.min.js'),
  'butterchurnPresets.min.js': require.resolve('butterchurn-presets/lib/butterchurnPresets.min.js'),
  'butterchurnPresetsExtra.min.js': require.resolve('butterchurn-presets/lib/butterchurnPresetsExtra.min.js'),
  'butterchurnPresetsExtra2.min.js': require.resolve('butterchurn-presets/lib/butterchurnPresetsExtra2.min.js'),
  'butterchurnPresetsMD1.min.js': require.resolve('butterchurn-presets/lib/butterchurnPresetsMD1.min.js')
};
let mainWindow;
let clipCapture = false;
let party; // the phone server, only started when somebody opens "meedoen"
const QR_STYLE = { margin: 2, width: 754, color: { dark: '#151515', light: '#eeeaf0' } };

// The YouTube player only works on a page with a real web address, not file://.
// It must be "localhost": on 127.0.0.1 YouTube refuses to embed most official videos (error 150).
function startServer() {
  const server = createStaticServer({ rendererDir: RENDERER_DIR, packageFiles: PACKAGE_FILES });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(`http://localhost:${server.address().port}`)));
}

// Takes a few screenshots of the clip and of a piece of the visuals, and compares them.
async function checkMotion(clipArea, controlArea) {
  const grab = async (area) => {
    const rect = Object.fromEntries(['x', 'y', 'width', 'height'].map((key) => [key, Math.round(Number(area[key]))]));
    return (await mainWindow.webContents.capturePage(rect)).resize({ width: 64, height: 36 }).toBitmap();
  };
  const clipFrames = [], controlFrames = [];
  for (let i = 0; i < 4; i++) {
    if (i) await new Promise((resolve) => setTimeout(resolve, 1500));
    if (mainWindow.isMinimized()) return 'unknown';
    clipFrames.push(await grab(clipArea));
    controlFrames.push(await grab(controlArea));
  }
  return judgeMotion(clipFrames, controlFrames);
}

// The colour of the clip for the ambilight setting; the player itself cannot be read.
async function clipColor(area) {
  if (mainWindow.isMinimized() || !mainWindow.isVisible()) return null;
  const rect = Object.fromEntries(['x', 'y', 'width', 'height'].map((key) => [key, Math.round(Number(area[key]))]));
  return pickColor((await mainWindow.webContents.capturePage(rect)).resize({ width: 32, height: 18 }).toBitmap());
}

const toScreen = (channel, value) => mainWindow?.webContents.send(channel, value);

let partyServer;

let spotifyLine;
function lineFor(account) {
  spotifyLine ||= createSpotifyLine({
    account,
    skip: () => spotify.sendCommand('next'),
    play: () => spotify.sendCommand('play'),
    changed: (tracks) => toScreen('spotify-line:changed', tracks)
  });
  return spotifyLine;
}

// The list of requests also exists without phones; only startParty opens it to the network.
function createParty(appStore, account) {
  if (partyServer) return partyServer;
  partyServer = createPartyServer({
    playable: youtubeSearch.playable,
    // Spotify is only searched when orbit may also put the result in its queue.
    music: {
      search: async (text) => (account.status().canControl ? account.search(text) : null),
      browse: async (text) => (account.status().canControl ? account.browse(text) : null),
      artistTracks: (id, name) => account.artistTracks(id, name),
      artistAlbums: (id, offset) => account.artistAlbums(id, offset),
      albumTracks: (id, cover) => account.albumTracks(id, cover)
    },
    actions: {
      rate: (value) => toScreen('party:command', { type: 'rate', value }),
      nudge: (value) => toScreen('party:command', { type: 'nudge', value }),
      skip: () => toScreen('party:command', { type: 'skip' }),
      now: (track) => toScreen('party:command', { type: 'now', value: track }),
      play: (uri) => toScreen('party:command', { type: 'play', value: uri })
    },
    ready: () => lineFor(account).list(),
    history: () => appStore.history(),
    top: () => mostPlayed(appStore.allHistory())
  });
  partyServer.onChange((list) => toScreen('party:queue', list));
  partyServer.onShare((shown) => toScreen('party:share', shown));
  return partyServer;
}

async function startParty(appStore, account) {
  const server = createParty(appStore, account);
  // Tests set ORBIT_PARTY_HOST=127.0.0.1 so nothing is reachable from the network.
  const links = await server.start({ host: process.env.ORBIT_PARTY_HOST || '0.0.0.0', port: 0 });
  return { server, ...links };
}

// Spotify's own login page on top of orbit. Not a separate window: on a Mac that gets a full screen
// of its own, which stays black after closing. Own session, and no access to orbit or the computer.
function openSpotifyLogin(url, onClose) {
  const view = new WebContentsView({ webPreferences: { partition: 'spotify-login', contextIsolation: true, sandbox: true } });
  const place = () => {
    const { width, height } = mainWindow.getContentBounds();
    const size = { width: Math.min(520, width), height: Math.max(200, height - 120) };
    view.setBounds({ x: Math.round((width - size.width) / 2), y: Math.round((height - size.height) / 2), ...size });
  };
  view.setBackgroundColor('#121212');
  view.webContents.session.setPermissionRequestHandler((webContents, permission, done) => done(false));
  view.webContents.setWindowOpenHandler((details) => {
    if (details.url.startsWith('https://')) view.webContents.loadURL(details.url).catch(() => {});
    return { action: 'deny' };
  });
  view.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'Escape') onClose();
  });
  mainWindow.contentView.addChildView(view);
  mainWindow.on('resize', place);
  place();
  view.webContents.loadURL(url).catch(() => {}); // the last step leaves this page before it has finished loading
  view.webContents.focus();
  return () => {
    mainWindow.removeListener('resize', place);
    mainWindow.contentView.removeChildView(view);
    view.webContents.close();
    mainWindow.webContents.focus();
  };
}

function registerHandler(channel, handler) {
  // Only our own page may call these functions, not the embedded YouTube player.
  ipcMain.handle(channel, (event, ...args) => {
    if (event.senderFrame !== mainWindow.webContents.mainFrame) throw new Error('not allowed');
    return handler(...args);
  });
}

app.whenReady().then(async () => {
  const appStore = createStore(app.getPath('userData'), safeStorage);
  const profiles = createProfiles(app.getPath('userData'));
  const origin = await startServer();

  const account = createSpotifyAccount({ folder: app.getPath('userData'), safeStorage, openLogin: openSpotifyLogin });
  const facts = createFactsClient({ folder: app.getPath('userData') });
  // Only the installed app has something to update; from the sources the updater package is not even loaded.
  const updater = createUpdater({
    autoUpdater: app.isPackaged ? require('electron-updater').autoUpdater : null, isPackaged: app.isPackaged,
    notify: (version) => toScreen('update:ready', version), changed: (status) => toScreen('update:state', status),
    log: (line) => console.log(`orbit: ${line}`)
  });
  registerHandler('update:check', () => updater.check());
  registerHandler('update:install', () => updater.install());
  registerHandler('update:status', () => updater.status());
  registerHandler('facts:config', () => facts.settings());
  registerHandler('facts:configure', async (settings) => {
    const saved = facts.configure(settings);
    return saved === 'ok' ? facts.check() : saved;
  });
  registerHandler('facts:get', (artist, title) => facts.get(artist, title));
  registerHandler('facts:search', (query) => facts.search(query));
  registerHandler('facts:hide', (id) => facts.hide(id));
  const lyrics = createLyrics();
  registerHandler('lyrics:get', (artist, title, duration) => lyrics(artist, title, duration));
  registerHandler('account:status', () => account.status());
  registerHandler('account:connect', (clientId) => account.connect(clientId));
  registerHandler('account:disconnect', () => account.disconnect());
  registerHandler('account:next', () => account.nextTrack());
  const evening = createEvening({
    folder: app.getPath('userData'), account,
    history: () => appStore.history(),
    taken: () => [
      ...(partyServer?.queue.list() || []).map((item) => ({ title: item.title, artist: item.channel })),
      ...lineFor(account).list().map((track) => ({ title: track.title, artist: track.by }))
    ],
    changed: (view) => toScreen('styles:changed', view)
  });
  // The list only fills when songs can really go into Spotify's queue.
  const isDriving = () => account.status().canControl;
  registerHandler('styles:get', () => { if (isDriving()) evening.autopilot.refill(); return evening.view(); });
  registerHandler('styles:choose', (id) => evening.choose(String(id)));
  registerHandler('styles:lean', (tone) => evening.lean(String(tone)));
  registerHandler('styles:save', (style) => evening.saveStyle(style));
  registerHandler('styles:link', (playlist, styleId) => evening.link(playlist, String(styleId)));
  registerHandler('styles:playlists', () => account.playlists());
  registerHandler('styles:artists', async (text) => (await account.browse(String(text)))?.artists.map(({ name, cover }) => ({ name, cover })) ?? null);
  registerHandler('autopilot:refresh', () => evening.autopilot.reset());
  registerHandler('autopilot:remove', (uri) => evening.autopilot.remove(String(uri)));
  registerHandler('spotify:state', () => spotify.getState());
  registerHandler('spotify:command', (command, value) => spotify.sendCommand(command, value));
  registerHandler('clips', (track) => youtube.findClips(track));
  registerHandler('clips:describe', (videoId) => youtube.describeVideo(String(videoId)));
  registerHandler('clips:copy-link', (videoId) => {
    if (/^[\w-]{11}$/.test(videoId)) clipboard.writeText(`https://www.youtube.com/watch?v=${videoId}`);
  });
  registerHandler('clips:available', (videoId) => youtube.isAvailable(String(videoId)));
  registerHandler('profiles:gone', (key, videoId) => profiles.markGone(key, videoId));
  registerHandler('clip:motion', checkMotion);
  registerHandler('clip:color', clipColor);
  const pixels = (image) => image.resize({ width: 24, height: 18 }).toBitmap();
  registerHandler('clips:stills', createStillCheck((bytes) => pixels(nativeImage.createFromBuffer(bytes)), async (videoId) => {
    const sheet = await youtube.findScrubSheet(videoId);
    if (!sheet) return [];
    const bytes = Buffer.from(await (await fetch(sheet.url, { signal: AbortSignal.timeout(3000) })).arrayBuffer());
    return mainWindow.webContents.executeJavaScript(
      `window.cutScrubFrames(${JSON.stringify(bytes.toString('base64'))}, ${Number(sheet.width)}, ${Number(sheet.height)}, ${Number(sheet.count)})`);
  }));
  registerHandler('genre', (track) => genre.findGenre(track));
  registerHandler('settings:get', () => appStore.settings());
  registerHandler('settings:set', (settings) => appStore.saveSettings(settings));
  registerHandler('visuals-only:get', (trackKey) => appStore.isVisualsOnly(trackKey));
  registerHandler('visuals-only:set', (trackKey, value) => appStore.setVisualsOnly(trackKey, value === true));
  registerHandler('visuals:get', () => appStore.visualSettings());
  registerHandler('visuals:set', (choices) => appStore.saveVisualSettings(choices));
  registerHandler('history:get', () => appStore.history());
  registerHandler('history:add', (entry) => appStore.addHistory(entry));
  registerHandler('offset:estimate', (track, clip) => estimateOffset(track, clip));
  registerHandler('capture:clip', () => { clipCapture = true; });
  registerHandler('window:mute', (on) => mainWindow.webContents.setAudioMuted(Boolean(on)));
  registerHandler('profiles:track', (key) => profiles.forTrack(key));
  registerHandler('profiles:list', () => profiles.list());
  registerHandler('profiles:offset', (key, videoId, details) => profiles.setOffset(key, videoId, details || {}));
  registerHandler('profiles:points', (key, videoId, points, details) => profiles.addPoints(key, videoId, points, details));
  registerHandler('profiles:rate', (key, videoId, rating, details) => profiles.rate(key, videoId, rating, details));
  registerHandler('profiles:remove', (key, videoId) => profiles.remove(key, videoId));
  registerHandler('wifi:qr', () => QRCode.toDataURL(buildWifiString(appStore.settings()), QR_STYLE));
  registerHandler('party:join', async (kind) => {
    party ||= startParty(appStore, account);
    try {
      const { url, hostUrl } = await party;
      // The host link is secret: it only leaves the main process as a QR picture. The code in it stays behind "#", so the shared server never sees it.
      const scanned = await facts.joinLink(kind === 'host' ? hostUrl : url);
      return { qr: await QRCode.toDataURL(scanned, QR_STYLE), url: kind === 'host' ? '' : url };
    } catch (error) {
      console.error('phone server failed:', error.message);
      party = null;
      return null;
    }
  });
  const withParty = async (use, fallback) => (partyServer ? use(partyServer) : fallback);
  registerHandler('party:queue', () => withParty((server) => server.queue.list(), []));
  // Puts the first request in Spotify's queue, when it is a Spotify track.
  registerHandler('party:handoff', () => withParty(async (server) => {
    const [item] = server.queue.list();
    if (!item) return null;
    // In Spotify's line the name under a track is its artist; the guest is in `by` of the request itself.
    if (!item?.uri || !await lineFor(account).add({ ...item, by: item.channel || item.by })) return null;
    server.queue.remove(item.id);
    return item;
  }, null));
  // Nothing asked for: the first suggestion of the style goes to Spotify instead.
  registerHandler('autopilot:handoff', async () => {
    const track = isDriving() && !partyServer?.queue.list().length && evening.autopilot.first();
    if (!track || !await lineFor(account).add({ ...track, by: track.artist })) return null;
    evening.autopilot.remove(track.uri);
    return { ...track, by: track.artist };
  });
  const requests = () => createParty(appStore, account).queue;
  // The search screen: with a Spotify link also artists and albums, otherwise songs from YouTube.
  registerHandler('catalog:search', async (text) => {
    const found = account.status().canControl ? await account.browse(text) : null;
    if (!found) return { songs: await requests().search(text), artists: [], albums: [], best: null };
    return { songs: requests().remember(found.tracks), artists: found.artists, albums: found.albums, best: found.best };
  });
  registerHandler('catalog:artist', async (id, name) => requests().remember(await account.artistTracks(String(id), String(name))));
  registerHandler('catalog:albums', (id, offset) => account.artistAlbums(String(id), Number(offset)));
  registerHandler('catalog:album', async (id, cover) => requests().remember(await account.albumTracks(String(id), String(cover || ''))));
  registerHandler('catalog:top', () => mostPlayed(appStore.allHistory()));
  registerHandler('account:play', (uri) => account.play(String(uri)));
  registerHandler('requests:add', (id) => createParty(appStore, account).queue.add(String(id), 'de tv'));
  registerHandler('requests:bump', (id) => createParty(appStore, account).queue.bump(id));
  registerHandler('requests:remove', (id) => createParty(appStore, account).queue.remove(id));
  registerHandler('account:upcoming', () => account.upcoming());
  const toLineTrack = ({ uri, title, by, cover }) => ({ uri: String(uri), title: String(title ?? ''), by: String(by ?? ''), cover: String(cover ?? '') });
  registerHandler('spotify-line:jump', (track) => (TRACK_URI.test(track?.uri) ? lineFor(account).jump(toLineTrack(track)) : 'refused'));
  registerHandler('spotify-line:started', (song) => {
    lineFor(account).started({ title: song?.title, artist: song?.artist });
    if (isDriving()) evening.autopilot.refill();
  });
  registerHandler('party:share-clear', () => withParty((server) => server.clearShare(), null));
  registerHandler('party:take', () => withParty((server) => (server.queue.list()[0]?.uri ? null : server.queue.takeNext()), null));
  registerHandler('party:now', (info) => withParty((server) => server.setNowPlaying(info)));
  registerHandler('app:quit', () => app.quit());
  const games = createGames(app.getPath('userData'));
  const gameWindow = createGameWindow({ BrowserWindow, session, getMainWindow: () => mainWindow });
  registerHandler('games:get', () => games.list());
  registerHandler('games:set', (id, url) => games.setUrl(id, url));
  registerHandler('games:add', (name, url) => games.add(name, url));
  registerHandler('games:remove', (id) => games.remove(id));
  registerHandler('games:open', (id) => {
    const game = games.list().find((one) => one.id === id);
    if (!game?.url) return 'none';
    gameWindow.open(game.url, game.name);
    return 'ok';
  });
  registerHandler('fullscreen', (on) => mainWindow.setFullScreen(on === undefined ? !mainWindow.isFullScreen() : on));
  registerHandler('app:version', () => app.getVersion());
  registerHandler('fullscreen:state', () => mainWindow.isFullScreen());

  const isAllowed = (permission, url) => permission === 'media' && url.startsWith(origin);
  session.defaultSession.setPermissionRequestHandler((webContents, permission, done, details) =>
    done(isAllowed(permission, details.requestingUrl) || permission === 'fullscreen'));
  // The app can listen to whatever the computer is playing (Windows, and macOS 14.2 or newer).
  session.defaultSession.setDisplayMediaRequestHandler((request, done) => {
    // The one capture asked for by the audio sync: our own muted YouTube player.
    if (clipCapture) {
      clipCapture = false;
      const frame = mainWindow.webContents.mainFrame.framesInSubtree.find((each) => each.url.startsWith('https://www.youtube.com/embed/'));
      return done(frame ? { video: frame, audio: frame } : {});
    }
    // Our own frame as video: asking for the screen would need the screen recording permission.
    if (process.platform === 'darwin') return done({ video: request.frame, audio: 'loopback' });
    if (process.platform !== 'win32') return done({});
    desktopCapturer.getSources({ types: ['screen'] }).then((sources) => done({ video: sources[0], audio: 'loopback' }));
  });

  powerSaveBlocker.start('prevent-display-sleep');
  mainWindow = new BrowserWindow({
    width: 1280, height: 720, useContentSize: true, backgroundColor: '#151515', autoHideMenuBar: true, title: 'orbit',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: false }
  });
  // Also when it changes outside orbit, such as with the green button on a Mac.
  for (const [event, on] of [['enter-full-screen', true], ['leave-full-screen', false]]) mainWindow.on(event, () => toScreen('window:fullscreen', on));
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\/(www\.)?youtube\.com\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  // Messages of our own page that explain what happens with the clips.
  mainWindow.webContents.on('console-message', (event) => {
    if (event.message.startsWith('orbit:')) console.log(event.message);
  });
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  mainWindow.loadURL(origin);
  updater.start();
  createWebScreen({ window: mainWindow, registerHandler, folder: app.getPath('userData') });
});

app.on('window-all-closed', () => {
  spotify.stop();
  party?.then(({ server }) => server.stop()).catch(() => {});
  app.quit();
});
