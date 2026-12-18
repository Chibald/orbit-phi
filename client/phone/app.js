// The phone app. Everything from the server is shown with textContent only.
const byId = (id) => document.getElementById(id);
const POLL_MS = 2000;

// Private browsing can refuse storage; then the phone just has to join again after a reload.
const memory = {};
const storage = {
  get(key) {
    try { return localStorage.getItem(`orbit.${key}`) || memory[key] || ''; } catch { return memory[key] || ''; }
  },
  set(key, value) {
    memory[key] = value;
    try { if (value) localStorage.setItem(`orbit.${key}`, value); else localStorage.removeItem(`orbit.${key}`); } catch { /* memory only */ }
  }
};

// The secret host link carries its token behind "#": keep it and take it out of the address bar.
function takeHostToken() {
  const match = /^#host=([A-Za-z0-9_-]{20,100})$/.exec(location.hash);
  if (!match) return;
  storage.set('host', match[1]);
  history.replaceState(null, '', location.pathname);
}

let state = null;
let shownState = '';
let changes = 0; // an answer that was asked for before the latest change is out of date
let sheetSong = '';
let toastTimer;

async function call(path, body) {
  const headers = { 'X-Guest-Token': storage.get('token') };
  if (storage.get('host')) headers['X-Host-Token'] = storage.get('host');
  if (body) headers['Content-Type'] = 'application/json';
  let response, data;
  try {
    response = await fetch(path, { method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body), signal: AbortSignal.timeout(20000) });
    data = await response.json();
  } catch {
    throw Object.assign(new Error('Geen verbinding met orbit.'), { offline: true });
  }
  if (!response.ok) throw Object.assign(new Error(data.error || 'Er ging iets mis.'), { status: response.status });
  return data;
}

function toast(text) {
  const box = byId('toast');
  (document.querySelector('dialog[open]') || byId('app')).append(box);
  box.textContent = text;
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, 3000);
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#icon-${name}`);
  svg.setAttribute('aria-hidden', 'true');
  svg.append(use);
  return svg;
}

const duration = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
const votesText = (count) => `${count} ${count === 1 ? 'stem' : 'stemmen'}`;

// A Spotify track brings its own cover; a video is shown with YouTube's picture of it.
function thumbnail(videoId, cover) {
  const image = element('img');
  image.alt = '';
  image.loading = 'lazy';
  if (cover) image.src = cover;
  else if (/^[A-Za-z0-9_-]{11}$/.test(videoId)) image.src = `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
  return image;
}

// ---------- screens ----------
function showJoin() {
  state = null;
  shownState = '';
  byId('app').hidden = true;
  byId('join').hidden = false;
  byId('joinName').value ||= storage.get('name');
}

function showTab(name) {
  for (const view of document.querySelectorAll('.view')) view.hidden = view.dataset.view !== name;
  for (const button of document.querySelectorAll('[data-tab]')) {
    if (button.dataset.tab === name) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  window.scrollTo(0, 0);
  if (name === 'search') showSearch();
  if (name === 'list') showList(listTab);
  if (name === 'me' && state) byId('profileName').value = state.me.name;
}

function renderNow() {
  const now = state.now;
  byId('title').textContent = now?.title || 'nog niets';
  byId('artist').textContent = now?.artist || '';
  byId('clipTitle').textContent = now?.clipTitle && now.clipTitle !== now.title ? `clip: ${now.clipTitle}` : '';
  const cover = byId('cover');
  cover.hidden = !now?.cover;
  if (now?.cover && cover.getAttribute('src') !== now.cover) cover.src = now.cover;

  const isRequest = now?.source === 'queue';
  byId('app').classList.toggle('is-host', state.isHost);
  byId('hostPanel').hidden = !state.isHost;
  byId('hostBadge').hidden = !state.isHost;
  for (const button of document.querySelectorAll('[data-rate]')) button.disabled = !(now?.clipTitle || isRequest);
  // A requested video brings its own sound, so there is nothing to line up.
  for (const button of document.querySelectorAll('[data-nudge]')) button.disabled = !now?.clipTitle || isRequest;
  byId('skip').disabled = !isRequest;
  byId('hostHint').textContent = isRequest ? 'Dit is een aangevraagd nummer: gelijkzetten is niet nodig.' : 'Overslaan kan bij een aangevraagd nummer.';

  const next = state.queue[0];
  byId('upNext').hidden = !next;
  byId('upNextTitle').textContent = next ? `${next.title} · ${next.by}` : '';
}

// The title with the line under it, as in every list.
function names(title, line) {
  const box = element('span', 'names');
  box.append(element('b', '', title), element('span', '', line));
  return box;
}

function button(className, text, label, onClick) {
  const node = element('button', className, text);
  node.type = 'button';
  if (label) node.setAttribute('aria-label', label);
  node.addEventListener('click', onClick);
  return node;
}

function queueRow(song) {
  const row = element('li');
  const info = button('song', '', '', () => openSong(song.id));
  info.append(names(song.title, `${song.mine ? 'jij' : song.by} · ${duration(song.duration)}`));
  const vote = button('vote', '', `Stem op ${song.title}, ${votesText(song.votes)}`, () => act('/api/vote', { id: song.id }));
  vote.setAttribute('aria-pressed', String(song.voted));
  vote.append(icon('up'), element('span', '', String(song.votes)));
  row.append(thumbnail(song.videoId, song.cover), info, vote);
  return row;
}

// Spotify has this one already: it can only be started, not voted on or moved.
function readyRow(track) {
  const row = element('li');
  row.append(thumbnail('', track.cover), names(track.title, `${track.by} · staat klaar bij spotify`));
  if (state.isHost) row.append(button('small', 'nu', `${track.title} nu spelen`, () => ask(track.uri, true)));
  return row;
}

function renderQueue() {
  const ready = state.ready || [];
  byId('queue').replaceChildren(...ready.map(readyRow), ...state.queue.map(queueRow));
  const count = ready.length + state.queue.length;
  byId('listInfo').textContent = count
    ? 'De meeste stemmen gaan voor. Na het nummer van nu is de lijst aan de beurt.'
    : 'De lijst is leeg.';
  byId('listCount').hidden = !count;
  byId('listCount').textContent = String(count);
  byId('myCount').textContent = `${state.me.pending} van ${state.me.max} nummers van jou staan in de lijst.`;
}

const SHARED = { site: 'een website', photos: 'foto\'s' };

function renderShare() {
  const share = state.share;
  for (const button of document.querySelectorAll('[data-other=site], [data-other=photos]')) button.disabled = !share.allowed;
  byId('shareOff').hidden = share.allowed;
  byId('myPhotos').hidden = !(share.shown?.kind === 'photos' && share.shown.mine);
  byId('sharePanel').hidden = !state.isHost;
  if (!state.isHost) return;
  byId('shareInfo').textContent = share.shown ? `Op de tv: ${SHARED[share.shown.kind]} van ${share.shown.by}.` : 'Er staat niets van een gast op de tv.';
  byId('shareClear').hidden = !share.shown;
  byId('shareToggle').textContent = share.enabled ? 'gasten mogen delen: aan' : 'gasten mogen delen: uit';
  byId('sharers').replaceChildren(...share.sharers.map((sharer) => {
    const row = element('li');
    const info = element('div', 'song');
    info.append(element('b', '', sharer.name), element('span', '', sharer.blocked ? 'geblokkeerd' : 'heeft gedeeld'));
    row.append(info, button('small secondary', sharer.blocked ? 'weer toestaan' : 'blokkeer', '', () => act('/api/host/block', { id: sharer.id, blocked: !sharer.blocked })));
    return row;
  }));
}

// ---------- the sheet for a website or photos ----------
const ADD_TITLES = { site: 'website', photos: 'foto\'s', browse: 'jouw foto\'s' };
const MAX_PHOTOS = 25;
let photos = []; // small copies of the chosen pictures, as data addresses
let photoIndex = 0;

function showAdd(name) {
  for (const view of document.querySelectorAll('.add-view')) view.hidden = view.dataset.add !== name;
  byId('addTitle').textContent = ADD_TITLES[name];
  byId('addSheet').dataset.view = name;
}

function openAdd(name) {
  showAdd(name);
  if (name === 'browse') showPhoto(photoIndex, false);
  byId('addSheet').showModal();
}

// Smaller before it is sent: the TV needs no more than this, and the wifi stays free.
async function shrink(file) {
  const bitmap = await createImageBitmap(file);
  for (const [size, quality] of [[1280, 0.8], [1280, 0.6], [960, 0.6], [720, 0.5]]) {
    const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
    const canvas = element('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL('image/jpeg', quality);
    if (data.length < 780000) return data;
  }
  throw new Error('Deze foto is te groot.');
}

async function sendPhotos(files) {
  const chosen = [...files].slice(0, MAX_PHOTOS);
  if (!chosen.length) return;
  const status = byId('photoStatus');
  photos = [];
  photoIndex = 0;
  try {
    for (let i = 0; i < chosen.length; i++) {
      status.textContent = `foto ${i + 1} van ${chosen.length} versturen…`;
      let data;
      try { data = await shrink(chosen[i]); } catch { continue; } // not a picture this phone can read
      apply(await call('/api/photos/add', { data, first: !photos.length }));
      photos.push(data);
    }
    if (!photos.length) throw new Error('Geen van deze foto\'s kon worden gelezen.');
    status.textContent = '';
    showAdd('browse');
    showPhoto(0, false);
  } catch (error) {
    status.textContent = error.message;
  }
}

function showPhoto(index, send = true) {
  // After a reload the phone no longer has the pictures, but can still browse and close them.
  const count = state?.share.shown?.mine ? state.share.shown.count : photos.length;
  if (!count) return;
  photoIndex = Math.min(count - 1, Math.max(0, index));
  const picture = byId('photoPreview');
  picture.hidden = !photos[photoIndex];
  if (photos[photoIndex]) picture.src = photos[photoIndex];
  byId('photoNumber').textContent = `${photoIndex + 1} van ${count}`;
  if (send) act('/api/photos/show', { index: photoIndex });
}

function renderSheet() {
  if (!byId('songSheet').open) return;
  const song = state.queue.find((entry) => entry.id === sheetSong);
  if (!song) return byId('songSheet').close();
  byId('songTitle').textContent = song.title;
  byId('songMeta').textContent = `aangevraagd door ${song.mine ? 'jou' : song.by} · ${duration(song.duration)} · ${votesText(song.votes)}`;
  byId('songVote').textContent = song.voted ? 'stem terugnemen' : 'stem hierop';
  byId('songRemove').hidden = !state.isHost;
}

function openSong(id) {
  sheetSong = id;
  byId('songRemove').textContent = 'haal uit de lijst';
  byId('songRemove').dataset.sure = '';
  byId('songSheet').showModal();
  renderSheet();
}

function apply(next) {
  // A token the server no longer knows (after a restart) is useless.
  if (!next.isHost && storage.get('host')) storage.set('host', '');
  const text = JSON.stringify(next);
  state = next;
  byId('join').hidden = true;
  byId('app').hidden = false;
  if (text === shownState) return; // redrawing for nothing would swallow taps
  shownState = text;
  storage.set('name', state.me.name);
  renderNow();
  renderQueue();
  renderSheet();
  renderShare();
  if (isListChanged()) drawSearch();
}

async function refresh() {
  if (!storage.get('token')) return showJoin();
  const asked = changes;
  try {
    const next = await call('/api/state');
    byId('offline').hidden = true;
    if (asked === changes) apply(next);
  } catch (error) {
    if (error.status === 401) return rejoin();
    byId('offline').hidden = !error.offline;
  }
}

// orbit was restarted: join again under the same name.
async function rejoin() {
  storage.set('token', '');
  if (!storage.get('name')) return showJoin();
  try {
    await join(storage.get('name'));
  } catch {
    showJoin();
  }
}

async function join(name) {
  const { token } = await call('/api/join', { name });
  storage.set('token', token);
  storage.set('name', name);
  await refresh();
}

// Does something that changes the list and shows the answer right away.
async function act(path, body, done) {
  try {
    changes++;
    const next = await call(path, body);
    changes++;
    if (next.queue) apply(next); else await refresh();
    if (done) toast(done);
    return true;
  } catch (error) {
    if (error.status === 401) await rejoin();
    else toast(error.message);
    return false;
  }
}

// ---------- what was played ----------
let listTab = 'queue';

function showList(tab) {
  listTab = tab;
  const tabs = [...byId('listTabs').querySelectorAll('button')];
  for (const chip of tabs) chip.setAttribute('aria-pressed', String(chip.dataset.list === tab));
  byId('listTabs').style.setProperty('--at', tabs.findIndex((chip) => chip.dataset.list === tab));
  byId('queueView').hidden = tab !== 'queue';
  byId('playedView').hidden = tab !== 'played';
  if (tab === 'played') loadHistory();
}

// The history only knows names, so a song without a video is looked up first.
async function replay(entry, isNow) {
  let id = entry.videoId;
  if (!id) {
    try {
      id = (await call('/api/find', { title: entry.title, artist: entry.artist })).song?.id;
    } catch (error) {
      return toast(error.message);
    }
  }
  if (!id) return toast(`${entry.title} niet teruggevonden.`);
  await ask(id, isNow);
}

async function loadHistory() {
  try {
    const { history: entries } = await call('/api/history');
    byId('historyEmpty').hidden = entries.length > 0;
    byId('history').replaceChildren(...entries.map((entry) => {
      const row = element('li');
      const time = new Date(entry.time).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
      row.append(element('time', '', time), names(entry.title, entry.artist), ...actions(entry.title, (isNow) => replay(entry, isNow)));
      return row;
    }));
  } catch (error) {
    toast(error.message);
  }
}

// ---------- the search screen: songs, artists and albums, with a page for each ----------
const SEARCH_DELAY_MS = 500;
const FEW = 4;
const MAX_RECENT = 6;

let filter = 'all';
let found = null; // the answer to what is in the field
let topSongs = [];
let allTop = false;
let trail = []; // the artist and album pages on top of the search
let searches = 0;
let searchTimer;
let listed = '';

const query = () => byId('query').value.trim();

function recent() {
  try { return JSON.parse(storage.get('searches')) || []; } catch { return []; }
}
// Only a search someone did something with is worth remembering.
function keepSearch() {
  const text = query();
  if (text.length < 2) return;
  storage.set('searches', JSON.stringify([text, ...recent().filter((other) => other.toLowerCase() !== text.toLowerCase())].slice(0, MAX_RECENT)));
}

const listedIds = () => new Set([...(state?.ready || []).map((track) => track.uri), ...(state?.queue || []).map((item) => item.videoId)]);
// The rows show what is in the list, so they are drawn again when that changes.
function isListChanged() {
  const now = [...listedIds()].join() + state?.isHost;
  if (now === listed) return false;
  listed = now;
  return true;
}

// Puts a song in the list; the host can also start it at once.
async function ask(id, isNow) {
  if (isNow) return act('/api/host/now', { videoId: id }, 'Speelt nu op de tv.');
  return act('/api/add', { videoId: id }, 'Staat in de lijst.');
}

// "hierna" for everybody, "nu" for the host phone; a second press while it works does nothing.
function actions(title, run) {
  const make = (className, text, isNow) => {
    const node = button(className, text, `${title} ${isNow ? 'nu spelen' : 'hierna'}`, async () => {
      node.disabled = true;
      await run(isNow);
      node.disabled = false;
    });
    return node;
  };
  return state?.isHost ? [make('small secondary', 'hierna', false), make('small', 'nu', true)] : [make('small', 'hierna', false)];
}

function heading(text, more, onMore) {
  const row = element('div', 'find-heading');
  row.append(element('h3', '', text));
  if (more) row.append(button('find-more', `${more} ›`, more, onMore));
  return row;
}

function list(rows) {
  const node = element('ol', 'songs');
  node.append(...rows);
  return node;
}

function resultRow(song, { number } = {}) {
  const row = element('li');
  if (number) row.append(element('span', 'number', String(number)));
  else row.append(thumbnail(song.id, song.cover));
  const line = [number ? '' : song.channel, duration(song.duration)].filter(Boolean).join(' · ');
  row.append(names(song.title, line));
  if (listedIds().has(song.id)) row.append(element('span', 'tag', 'in de lijst'));
  else {
    row.append(...actions(song.title, (isNow) => {
      keepSearch();
      return ask(song.id, isNow);
    }));
  }
  return row;
}

function cover(item, round) {
  const image = thumbnail('', item.cover);
  image.className = round ? 'find-cover round' : 'find-cover';
  return image;
}

const albumLine = (album) => [album.kind, album.year].filter(Boolean).join(' · ');

function albumGrid(albums) {
  const grid = element('div', 'album-grid');
  grid.append(...albums.map((album) => {
    const node = button('album', '', `album ${album.title}`, () => openAlbum(album));
    node.append(cover(album), element('b', '', album.title), element('span', '', albumLine(album)));
    return node;
  }));
  return grid;
}

function artistCard(artist) {
  const node = button('artist-card', '', `artiest ${artist.name}`, () => openArtist(artist));
  node.append(cover(artist, true), names(artist.name, 'artiest · albums en nummers'), element('i', 'arrow', '›'));
  return node;
}

function startView() {
  const parts = [];
  const searched = recent();
  if (searched.length) {
    const pills = element('div', 'recent');
    pills.append(...searched.map((text) => button('pill', text, `zoek ${text}`, () => {
      byId('query').value = text;
      search(text);
    })));
    parts.push(heading('net gezocht'), pills);
  }
  if (topSongs.length) {
    parts.push(heading('hier vaak gedraaid', topSongs.length > FEW && !allTop ? 'meer' : '', () => { allTop = true; drawSearch(); }),
      list((allTop ? topSongs : topSongs.slice(0, FEW)).map((song) => {
        const row = element('li');
        row.append(names(song.title, `${song.artist} · ${song.count}× gedraaid`), ...actions(song.title, (isNow) => replay(song, isNow)));
        return row;
      })));
  }
  return parts;
}

function resultsView() {
  if (!found) return [];
  const { results: songs, artists, albums, best } = found;
  if (filter === 'songs') return [list(songs.map((song) => resultRow(song)))];
  if (filter === 'artists') return artists.map(artistCard);
  if (filter === 'albums') return [albumGrid(albums)];
  const parts = [];
  if (best) parts.push(artistCard(best));
  const few = artists.length || albums.length ? 3 : songs.length;
  if (songs.length) parts.push(heading('nummers', songs.length > few ? 'alle nummers' : '', () => setFilter('songs')), list(songs.slice(0, few).map((song) => resultRow(song))));
  if (albums.length) parts.push(heading('albums', albums.length > 3 ? 'alle albums' : '', () => setFilter('albums')), albumGrid(albums.slice(0, 3)));
  return parts;
}

// Starting a whole artist or album takes over the music, so only the host phone can.
function playContext(text, uri) {
  return button('button', text, '', async () => {
    keepSearch();
    await act('/api/host/play', { uri }, 'De tv start het.');
  });
}

function pageHead(item, line, round) {
  const head = element('div', 'find-hero');
  head.append(cover(item, round), element('h2', '', item.name || item.title), element('p', 'muted', line));
  return head;
}

function artistView(view) {
  const { artist, songs, albums } = view;
  const parts = [pageHead(artist, 'artiest', true)];
  if (state?.isHost) parts.push(playContext('speel artiest', artist.uri));
  if (view.loading) return [...parts, element('p', 'muted', 'laden…')];
  if (songs.length) {
    parts.push(heading('nummers', songs.length > FEW && !view.allSongs ? 'meer' : '', () => { view.allSongs = true; drawSearch(); }),
      list((view.allSongs ? songs : songs.slice(0, FEW)).map((song, index) => resultRow(song, { number: index + 1 }))));
  }
  if (albums.length) parts.push(heading('albums en singles', view.more ? 'meer albums' : '', () => moreAlbums(view)), albumGrid(albums));
  if (!songs.length && !albums.length) parts.push(element('p', 'muted', 'Spotify geeft nu niets over deze artiest.'));
  return parts;
}

function albumView(view) {
  const { album, songs } = view;
  const parts = [pageHead(album, [album.artist, albumLine(album)].filter(Boolean).join(' · '), false)];
  if (state?.isHost) parts.push(playContext('speel album', album.uri));
  if (view.loading) return [...parts, element('p', 'muted', 'laden…')];
  if (!songs.length) return [...parts, element('p', 'muted', 'Spotify geeft nu geen nummers van dit album.')];
  return [...parts, list(songs.map((song, index) => resultRow(song, { number: index + 1 })))];
}

async function openPage(view, path, body) {
  keepSearch();
  byId('query').blur();
  trail.push(view);
  drawSearch('forward');
  window.scrollTo(0, 0);
  try {
    Object.assign(view, await call(path, body));
  } catch (error) {
    toast(error.message);
  }
  view.loading = false;
  if (trail.at(-1) === view) drawSearch('fresh');
}

const openArtist = (artist) => openPage({ type: 'artist', name: artist.name, artist, songs: [], albums: [], more: false, loading: true },
  '/api/artist', { id: artist.id, name: artist.name });
const openAlbum = (album) => openPage({ type: 'album', name: album.title, album, songs: [], loading: true },
  '/api/album', { id: album.id, cover: album.cover || '' });

async function moreAlbums(view) {
  if (view.busy) return;
  view.busy = true;
  try {
    const next = await call('/api/albums', { id: view.artist.id, offset: view.albums.length });
    view.albums = [...view.albums, ...next.albums];
    view.more = next.more;
    drawSearch();
  } catch (error) {
    toast(error.message);
  }
  view.busy = false;
}

// The new content slides in: from the right going deeper, from the left going back.
function enter(body, direction) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const from = { forward: 'translateX(32px)', back: 'translateX(-32px)', fresh: 'translateY(12px)' }[direction];
  const blocks = [...body.children].flatMap((part) => (part.matches('ol, .album-grid') ? [...part.children] : [part]));
  blocks.forEach((block, index) => block.animate([{ opacity: 0, transform: from }, { opacity: 1, transform: 'none' }],
    { duration: 320, delay: Math.min(index, 9) * 30, easing: 'cubic-bezier(.16, 1, .3, 1)', fill: 'backwards' }));
}

function drawSearch(direction) {
  const view = trail.at(-1);
  const isStart = !view && query().length < 2;
  byId('findBack').hidden = !view;
  if (view) byId('findBack').querySelector('span').textContent = trail.at(-2)?.name || 'zoeken';
  byId('searchForm').hidden = Boolean(view);
  byId('searchStatus').hidden = Boolean(view);
  // Only Spotify has artists and albums to filter on.
  byId('findFilters').hidden = Boolean(view) || isStart || !(found?.artists.length || found?.albums.length);
  const chips = [...byId('findFilters').querySelectorAll('button')];
  for (const chip of chips) chip.setAttribute('aria-pressed', String(chip.dataset.filter === filter));
  byId('findFilters').style.setProperty('--at', chips.findIndex((chip) => chip.dataset.filter === filter));
  byId('other').hidden = !isStart;
  const body = byId('findBody');
  body.replaceChildren(...(view ? (view.type === 'artist' ? artistView(view) : albumView(view)) : isStart ? startView() : resultsView()));
  if (direction) enter(body, direction);
}

function setFilter(value) {
  filter = value;
  drawSearch('fresh');
  window.scrollTo(0, 0);
}

async function showSearch() {
  drawSearch();
  try {
    topSongs = (await call('/api/top')).top;
    drawSearch();
  } catch { /* the screen works without it */ }
}

async function search(text) {
  const number = ++searches;
  byId('searchStatus').textContent = 'zoeken…';
  found = null;
  drawSearch();
  try {
    const answer = await call('/api/search', { text });
    if (number !== searches) return;
    found = answer;
    if (!answer.artists?.length && !answer.albums?.length) filter = 'all';
    found.artists ||= [];
    found.albums ||= [];
    const empty = !answer.results.length && !found.artists.length && !found.albums.length;
    byId('searchStatus').textContent = empty ? 'Niets gevonden.' : '';
    drawSearch('fresh');
  } catch (error) {
    if (error.status === 401) await rejoin();
    if (number === searches) byId('searchStatus').textContent = error.message;
  }
}

// ---------- events ----------
byId('joinForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  byId('joinError').textContent = '';
  try {
    await join(byId('joinName').value.trim());
  } catch (error) {
    byId('joinError').textContent = error.message;
  }
});
byId('profileForm').addEventListener('submit', (event) => {
  event.preventDefault();
  act('/api/profile', { name: byId('profileName').value.trim() }, 'Bewaard.');
});
// A link that is not YouTube is a website to show on the TV.
const isWebAddress = (text) => /^(https?:\/\/|www\.)\S+$/i.test(text) && !/^(https?:\/\/)?(www\.|m\.|music\.)?(youtube\.com|youtu\.be)\//i.test(text);
byId('searchForm').addEventListener('submit', (event) => {
  event.preventDefault();
  const text = query();
  if (!text) return;
  byId('query').blur(); // puts the keyboard away
  clearTimeout(searchTimer);
  if (isWebAddress(text)) {
    byId('siteUrl').value = text;
    return openAdd('site');
  }
  keepSearch();
  search(text);
});
byId('query').addEventListener('input', () => {
  clearTimeout(searchTimer);
  const text = query();
  searches++;
  found = null;
  byId('searchStatus').textContent = '';
  drawSearch();
  // Addresses wait for the enter key; half a link is no search.
  if (text.length >= 2 && !/^(https?:|www\.)/i.test(text)) searchTimer = setTimeout(() => search(text), SEARCH_DELAY_MS);
});
byId('findBack').addEventListener('click', () => {
  trail.pop();
  drawSearch('back');
});
for (const chip of byId('findFilters').querySelectorAll('button')) chip.addEventListener('click', () => setFilter(chip.dataset.filter));
for (const chip of byId('listTabs').querySelectorAll('button')) chip.addEventListener('click', () => showList(chip.dataset.list));
byId('listSearch').addEventListener('click', () => {
  showTab('search');
  byId('query').focus();
});
for (const other of document.querySelectorAll('[data-other]')) {
  other.addEventListener('click', () => {
    if (other.dataset.other !== 'link') return openAdd(other.dataset.other);
    byId('query').placeholder = 'plak je youtube-link';
    window.scrollTo(0, 0);
    byId('query').focus();
  });
}
byId('siteForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  byId('siteError').textContent = '';
  let url = byId('siteUrl').value.trim();
  if (!url) return;
  try {
    changes++;
    apply(await call('/api/share', { url }));
    byId('siteUrl').value = '';
    byId('addSheet').close();
    toast('Staat op de tv.');
  } catch (error) {
    byId('siteError').textContent = error.message;
  }
});
byId('photoFiles').addEventListener('change', (event) => {
  sendPhotos(event.target.files).finally(() => { event.target.value = ''; });
});
byId('photoPrevious').addEventListener('click', () => showPhoto(photoIndex - 1));
byId('photoNext').addEventListener('click', () => showPhoto(photoIndex + 1));
byId('photoDone').addEventListener('click', async () => {
  if (await act('/api/photos/done', {})) {
    photos = [];
    byId('addSheet').close();
  }
});
let swipeFrom = null;
byId('photoFrame').addEventListener('pointerdown', (event) => { swipeFrom = event.clientX; });
byId('photoFrame').addEventListener('pointerup', (event) => {
  if (swipeFrom !== null && Math.abs(event.clientX - swipeFrom) > 40) showPhoto(photoIndex + (event.clientX < swipeFrom ? 1 : -1));
  swipeFrom = null;
});
byId('myPhotos').addEventListener('click', () => openAdd('browse'));
byId('shareClear').addEventListener('click', () => act('/api/host/clear', {}, 'Weg van de tv.'));
byId('shareToggle').addEventListener('click', () => act('/api/host/sharing', { enabled: !state.share.enabled }));
for (const button of document.querySelectorAll('[data-tab]')) button.addEventListener('click', () => showTab(button.dataset.tab));
for (const dialog of document.querySelectorAll('dialog')) {
  // The message stays visible after its sheet is gone.
  dialog.addEventListener('close', () => byId('app').append(byId('toast')));
  // A tap beside the sheet closes it.
  dialog.addEventListener('click', (event) => {
    // The photos being browsed stay: a tap beside the sheet by accident would lose them from the phone.
    if (dialog.dataset.view === 'browse' && dialog.open) return;
    if (event.target === dialog && event.clientY < dialog.getBoundingClientRect().top) dialog.close();
  });
}
for (const button of document.querySelectorAll('[data-close]')) button.addEventListener('click', () => button.closest('dialog').close());
byId('upNext').addEventListener('click', () => {
  listTab = 'queue';
  showTab('list');
});
byId('songVote').addEventListener('click', () => act('/api/vote', { id: sheetSong }));
byId('songRemove').addEventListener('click', async () => {
  const button = byId('songRemove');
  if (!button.dataset.sure) {
    button.dataset.sure = 'yes';
    button.textContent = 'zeker weten? tik nog eens';
    return;
  }
  if (await act('/api/host/remove', { id: sheetSong }, 'Uit de lijst gehaald.')) byId('songSheet').close();
});
for (const button of document.querySelectorAll('[data-rate]')) {
  button.addEventListener('click', () => act('/api/host/rate', { rating: button.dataset.rate }, button.dataset.rate === 'up' ? 'Duim omhoog.' : 'Duim omlaag.'));
}
for (const button of document.querySelectorAll('[data-nudge]')) {
  button.addEventListener('click', () => act('/api/host/nudge', { seconds: Number(button.dataset.nudge) }, `Clip ${button.textContent}`));
}
byId('skip').addEventListener('click', () => byId('skipSheet').showModal());
byId('confirmSkip').addEventListener('click', () => {
  byId('skipSheet').close();
  act('/api/host/skip', {}, 'Overgeslagen.');
});

async function poll() {
  if (!document.hidden) await refresh();
  setTimeout(poll, POLL_MS);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && storage.get('token')) refresh(); });
window.addEventListener('hashchange', () => { takeHostToken(); refresh(); });
takeHostToken();
poll();
