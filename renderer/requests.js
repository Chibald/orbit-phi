// The "zoeken" and "wachtlijst" screens of the TV: look for a song, and see and order what was asked.
window.requestScreens = (() => {
  const api = window.orbit;
  const SEARCH_DELAY_MS = 400;
  const byId = (id) => document.getElementById(id);
  let items = [];
  let results = [];
  let searches = 0;
  let timer;
  // Set by the app: nowPlaying() and playNext().
  const screens = { nowPlaying: () => null, playNext: () => {} };

  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const duration = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

  function picture(song) {
    const image = element('img');
    image.alt = '';
    const video = song.videoId || song.id; // only a YouTube id has a picture there
    const source = song.cover || (/^[\w-]{11}$/.test(video) ? `https://i.ytimg.com/vi/${video}/default.jpg` : '');
    if (source) image.src = source;
    return image;
  }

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

  const isListed = (song) => items.some((item) => (item.uri || item.videoId) === song.id);

  async function add(song, isNow) {
    const reason = await api.requestAdd(song.id);
    if (reason === 'unplayable') window.toast('deze video mag niet buiten youtube afspelen (bijvoorbeeld 18+)');
    if (reason) return;
    items = await api.partyList();
    render();
    if (!isNow) return;
    const item = items.find((entry) => (entry.uri || entry.videoId) === song.id);
    if (!item) return;
    await api.requestBump(item.id);
    items = await api.partyList();
    screens.playNext(items);
  }

  function resultRow(song) {
    const row = element('li');
    row.append(picture(song), names(song.title, [song.channel, duration(song.duration)].filter(Boolean).join(' · ')));
    if (isListed(song)) row.append(element('span', 'tag', 'staat in de lijst'));
    else {
      row.append(button('button secondary small', 'hierna', `${song.title} hierna`, () => add(song, false)),
        button('button small', 'nu', `${song.title} nu spelen`, () => add(song, true)));
    }
    return row;
  }

  function itemRow(item, index) {
    const row = element('li');
    row.append(element('span', 'number', String(index + 1)), picture(item), names(item.title, item.channel || ''),
      element('span', 'who', item.by), element('span', 'votes', `${item.votes} ▲`), element('span', 'tag', item.uri ? 'spotify' : 'youtube'),
      button('button secondary small icon', '↑', `${item.title} omhoog`, () => api.requestBump(item.id)),
      button('button secondary small icon', '✕', `${item.title} uit de lijst`, () => api.requestRemove(item.id)));
    return row;
  }

  function render() {
    byId('findResults').replaceChildren(...results.map(resultRow));
    byId('findNext').replaceChildren(...items.slice(0, 5).map((item) => {
      const row = element('li');
      row.append(picture(item), names(item.title, `${item.by} · ${item.uri ? 'spotify' : 'youtube'}`));
      return row;
    }));
    byId('findEmpty').hidden = items.length > 0;
    byId('requestList').replaceChildren(...items.map(itemRow));
    byId('requestEmpty').hidden = items.length > 0;
  }

  async function search(text) {
    const number = ++searches;
    byId('findStatus').textContent = 'zoeken…';
    const found = await api.requestSearch(text).catch(() => null);
    if (number !== searches) return;
    results = found || [];
    byId('findStatus').textContent = found === null ? 'Zoeken lukt nu niet.' : found.length ? '' : 'Niets gevonden.';
    render();
  }

  byId('findQuery').addEventListener('input', (event) => {
    clearTimeout(timer);
    const text = event.target.value.trim();
    if (text.length < 2) {
      searches++;
      results = [];
      byId('findStatus').textContent = '';
      return render();
    }
    timer = setTimeout(() => search(text), SEARCH_DELAY_MS);
  });
  api.onPartyQueue((list) => { items = list; render(); });

  screens.showSearch = async () => {
    items = await api.partyList();
    render();
    byId('findQuery').focus();
    byId('findQuery').select();
  };

  screens.showRequests = async () => {
    items = await api.partyList();
    render();
    const now = screens.nowPlaying();
    byId('requestNow').textContent = now ? `${now.title} · ${now.artist} · speelt nu` : 'Er speelt niets.';
    const later = await api.upcomingTracks().catch(() => []);
    byId('requestLater').replaceChildren(...later.map((track) => {
      const row = element('li');
      row.append(picture(track), names(track.title, track.artist));
      return row;
    }));
    byId('requestLaterTitle').hidden = !later.length;
  };

  return screens;
})();
