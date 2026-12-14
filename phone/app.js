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
  if (name === 'history') loadHistory();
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

function songRow(song) {
  const row = element('li');
  const info = element('button', 'song');
  info.append(element('b', '', song.title), element('span', '', `${song.mine ? 'jij' : song.by} · ${duration(song.duration)}`));
  info.addEventListener('click', () => openSong(song.id));
  const vote = element('button', 'round');
  vote.setAttribute('aria-pressed', String(song.voted));
  vote.setAttribute('aria-label', `Stem op ${song.title}, ${votesText(song.votes)}`);
  vote.append(icon('up'), element('span', '', String(song.votes)));
  vote.addEventListener('click', () => act('/api/vote', { id: song.id }));
  row.append(thumbnail(song.videoId, song.cover), info, vote);
  return row;
}

function renderQueue() {
  byId('queue').replaceChildren(...state.queue.map(songRow));
  byId('listInfo').textContent = state.queue.length
    ? 'De meeste stemmen gaan voor. Na het nummer van nu is de lijst aan de beurt.'
    : 'De lijst is leeg. Zet er iets in met de plusknop.';
  byId('listCount').hidden = !state.queue.length;
  byId('listCount').textContent = String(state.queue.length);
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
    const button = element('button', 'close', sharer.blocked ? 'weer toestaan' : 'blokkeer');
    button.addEventListener('click', () => act('/api/host/block', { id: sharer.id, blocked: !sharer.blocked }));
    row.append(info, button);
    return row;
  }));
}

// ---------- the plus sheet ----------
const ADD_TITLES = { search: 'toevoegen', site: 'website', photos: 'foto\'s', browse: 'jouw foto\'s' };
const MAX_PHOTOS = 10;
let photos = []; // small copies of the chosen pictures, as data addresses
let photoIndex = 0;

function showAdd(name) {
  for (const view of document.querySelectorAll('.add-view')) view.hidden = view.dataset.add !== name;
  byId('addTitle').textContent = ADD_TITLES[name];
}

function openAdd(name = 'search') {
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

async function loadHistory() {
  try {
    const { history: entries } = await call('/api/history');
    byId('historyEmpty').hidden = entries.length > 0;
    byId('history').replaceChildren(...entries.reverse().map((entry) => {
      const row = element('li');
      const info = element('div', 'song');
      info.append(element('b', '', entry.title), element('span', '', entry.artist));
      row.append(element('time', '', new Date(entry.time).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })), info);
      return row;
    }));
  } catch (error) {
    toast(error.message);
  }
}

function resultRow(video) {
  const row = element('li');
  const info = element('div', 'song');
  info.append(element('b', '', video.title), element('span', '', [video.channel, duration(video.duration)].filter(Boolean).join(' · ')));
  const add = element('button', 'round');
  add.setAttribute('aria-label', `Zet ${video.title} in de lijst`);
  add.append(icon('add'));
  add.addEventListener('click', async () => {
    add.disabled = true;
    if (await act('/api/add', { videoId: video.id }, 'Staat in de lijst.')) add.setAttribute('aria-pressed', 'true');
    else add.disabled = false;
  });
  row.append(thumbnail(video.id, video.cover), info, add);
  return row;
}

let searches = 0;
async function searchSongs(text) {
  const number = ++searches;
  byId('searchStatus').textContent = 'zoeken…';
  byId('results').replaceChildren();
  try {
    const { results } = await call('/api/search', { text });
    if (number !== searches) return;
    byId('searchStatus').textContent = results.length ? '' : 'Niets gevonden.';
    byId('results').replaceChildren(...results.map(resultRow));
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
  const text = byId('query').value.trim();
  if (!text) return;
  byId('query').blur(); // puts the keyboard away
  if (isWebAddress(text)) {
    byId('siteUrl').value = text;
    return showAdd('site');
  }
  searchSongs(text);
});
// The quiet rows make way as soon as somebody searches.
byId('query').addEventListener('input', () => {
  const text = byId('query').value.trim();
  byId('other').hidden = Boolean(text);
  if (!text) {
    searches++;
    byId('results').replaceChildren();
    byId('searchStatus').textContent = '';
  }
});
for (const button of document.querySelectorAll('[data-other]')) {
  button.addEventListener('click', () => {
    if (button.dataset.other !== 'link') return showAdd(button.dataset.other);
    byId('query').placeholder = 'plak je youtube-link';
    byId('query').focus();
  });
}
for (const button of document.querySelectorAll('[data-back]')) button.addEventListener('click', () => showAdd('search'));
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
    if (event.target === dialog && event.clientY < dialog.getBoundingClientRect().top) dialog.close();
  });
}
for (const button of document.querySelectorAll('[data-close]')) button.addEventListener('click', () => button.closest('dialog').close());
byId('openAdd').addEventListener('click', () => openAdd());
byId('upNext').addEventListener('click', () => showTab('list'));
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
