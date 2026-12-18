// The "zoeken" and "wachtlijst" screens of the TV: look for a song, and see and order what was asked.
window.requestScreens = (() => {
  const api = window.orbit;
  const byId = (id) => document.getElementById(id);
  let items = [];
  // Set by the app: nowPlaying(), playNext(), playTrack() and playContext(); search.js adds the search itself.
  const screens = { nowPlaying: () => null, playNext: () => {}, playTrack: async () => false, playContext: async () => false, listChanged: () => {} };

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

  // Small marks that tell where a song comes from.
  const SOURCE_ICONS = {
    spotify: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#1db954"/><path d="M6.5 9c3.8-1.1 8-.7 11.2 1.1M7 12.6c3.1-.9 6.500-.5 9.200 1M7.600 16c2.500-.7 5.100-.4 7.200.800" fill="none" stroke="#151515" stroke-width="1.800" stroke-linecap="round"/></svg>',
    youtube: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="1" y="4.500" width="22" height="15" rx="4.500" fill="#ff0033"/><path d="M10 8.600l6 3.400-6 3.400z" fill="#fff"/></svg>'
  };
  const sourceOf = (song) => (song.uri || String(song.id || '').startsWith('spotify:') ? 'spotify' : 'youtube');

  function sourceIcon(source) {
    const icon = element('i', 'source');
    icon.innerHTML = SOURCE_ICONS[source];
    icon.title = source;
    icon.setAttribute('role', 'img');
    icon.setAttribute('aria-label', source);
    return icon;
  }

  function names(title, line, source) {
    const box = element('span', 'names');
    const below = element('span', '', line);
    if (source) below.prepend(sourceIcon(source));
    box.append(element('b', '', title), below);
    return box;
  }

  function button(className, text, label, onClick) {
    const node = element('button', className, text);
    node.type = 'button';
    if (label) node.setAttribute('aria-label', label);
    node.addEventListener('click', onClick);
    return node;
  }

  let ready = []; // what already waits in Spotify's own queue
  let suggested = []; // what the autopilot has ready
  let styleName = '';
  const isListed = (song) => ready.some((track) => track.uri === song.id) || items.some((item) => (item.uri || item.videoId) === song.id);

  async function add(song, isNow) {
    const reason = await api.requestAdd(song.id);
    if (reason === 'unplayable') window.toast('deze video mag niet buiten youtube afspelen (bijvoorbeeld 18+)');
    // A song that is already listed can still be started.
    if (reason && !(reason === 'duplicate' && isNow)) return reason;
    items = await api.partyList();
    render();
    if (!isNow) return;
    const item = items.find((entry) => (entry.uri || entry.videoId) === song.id);
    if (item) return playItem(item);
    const track = ready.find((entry) => entry.uri === song.id);
    if (track) await playTrack(track);
  }

  // A request jumps the list and starts now.
  async function playItem(item) {
    await api.requestBump(item.id);
    items = await api.partyList();
    screens.playNext(items);
  }

  // "nu" behind a song in the lists; a second press while it starts does nothing.
  function nowButton(title, play) {
    const node = button('button small', 'nu', `${title} nu spelen`, async () => {
      node.disabled = true;
      await play();
      node.disabled = false;
    });
    return node;
  }

  async function playTrack(track) {
    await screens.playTrack(track);
  }

  // Spotify has this one already: it can only be started, not moved or taken out.
  function readyRow(track) {
    const row = element('li');
    row.append(picture(track), names(track.title, track.by, 'spotify'), element('span', 'tag', 'staat klaar bij spotify'),
      nowButton(track.title, () => playTrack(track)));
    return row;
  }

  // A song that was found: ask for it, or play it at once.
  function songRow(song, { number, tag, noPicture } = {}) {
    const row = element('li');
    if (number) row.append(element('span', 'number', String(number)));
    if (!noPicture && !number) row.append(picture(song));
    row.append(names(song.title, [number ? '' : song.channel, duration(song.duration)].filter(Boolean).join(' · '), number ? '' : sourceOf(song)));
    if (tag) row.append(element('span', 'tag', tag));
    if (isListed(song)) row.append(element('span', 'tag', 'staat in de lijst'));
    else {
      row.append(button('button secondary small', 'hierna', `${song.title} hierna`, () => add(song, false)),
        button('button small', 'nu', `${song.title} nu spelen`, () => add(song, true)));
    }
    return row;
  }

  // A song of the style of the evening; anything asked for goes before it.
  function suggestionRow(track, number) {
    const row = element('li', 'suggestion');
    row.append(element('span', 'number', String(number)), picture(track), names(track.title, `${track.artist} · stijl ${styleName}`, 'spotify'),
      element('span', 'tag', 'autopiloot'),
      nowButton(track.title, async () => {
        await playTrack(track);
        await api.autopilotRemove(track.uri);
      }),
      button('button secondary small icon', '✕', `${track.title} niet spelen`, () => api.autopilotRemove(track.uri)));
    return row;
  }

  function itemRow(item, index) {
    const row = element('li');
    row.append(element('span', 'number', String(index + 1)), picture(item), names(item.title, item.channel || ''),
      element('span', 'who', item.by), element('span', 'votes', `${item.votes} ▲`), sourceIcon(sourceOf(item)),
      nowButton(item.title, () => playItem(item)),
      button('button secondary small icon', '↑', `${item.title} omhoog`, () => api.requestBump(item.id)),
      button('button secondary small icon', '✕', `${item.title} uit de lijst`, () => api.requestRemove(item.id)));
    return row;
  }

  // A song from tonight is looked up again, then asked for like any other.
  async function replay(entry, isNow) {
    const requested = entry.artist.startsWith('aangevraagd door ');
    let song = entry.videoId ? { id: entry.videoId } : null;
    if (!song) {
      const found = await api.catalogSearch(requested ? entry.title : `${entry.title} ${entry.artist}`).catch(() => null);
      song = window.played.matchPlayed(entry, found?.songs || []);
    }
    const reason = song ? await add(song, isNow).catch(() => 'gone') : 'gone';
    if (reason === 'gone') window.toast(`${entry.title} niet teruggevonden`);
    else if (reason === 'duplicate') window.toast(`${entry.title} staat al in de lijst`);
    else if (!reason && !isNow) window.toast(`${entry.title} staat in de lijst`);
  }

  async function showPlayed() {
    const entries = window.played.collapsePlayed(await api.history());
    byId('playedList').replaceChildren(...entries.map((entry) => {
      const row = element('li');
      const time = element('time', '', new Date(entry.time).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }));
      const later = button('button secondary small', 'hierna', `${entry.title} hierna`, async () => {
        later.disabled = true;
        await replay(entry, false);
        later.disabled = false;
      });
      row.append(time, names(entry.title, entry.artist), later, nowButton(entry.title, () => replay(entry, true)));
      return row;
    }));
    byId('playedEmpty').hidden = entries.length > 0;
  }

  async function showTab(tab) {
    const chips = [...byId('requestTabs').querySelectorAll('button')];
    for (const chip of chips) chip.setAttribute('aria-pressed', String(chip.dataset.tab === tab));
    byId('requestTabs').style.setProperty('--at', chips.findIndex((chip) => chip.dataset.tab === tab));
    byId('queueView').hidden = tab !== 'queue';
    byId('playedView').hidden = tab !== 'played';
    if (tab === 'played') await showPlayed();
  }
  for (const chip of byId('requestTabs').querySelectorAll('button')) chip.addEventListener('click', () => showTab(chip.dataset.tab));

  function render() {
    screens.listChanged();
    byId('findNext').replaceChildren(...ready.map(readyRow), ...items.slice(0, Math.max(0, 5 - ready.length)).map((item) => {
      const row = element('li');
      row.append(picture(item), names(item.title, item.by, sourceOf(item)), nowButton(item.title, () => playItem(item)));
      return row;
    }), ...suggested.slice(0, Math.max(0, 5 - ready.length - items.length)).map((track) => {
      const row = element('li', 'suggestion');
      row.append(picture(track), names(track.title, `autopiloot · ${track.artist}`, 'spotify'), nowButton(track.title, () => playTrack(track)));
      return row;
    }));
    const count = ready.length + items.length;
    byId('findEmpty').hidden = count > 0 || suggested.length > 0;
    byId('openListCount').hidden = !count;
    byId('openListCount').textContent = count;
    byId('findCount').hidden = !count;
    byId('findCount').textContent = count;
    byId('requestList').replaceChildren(...ready.map(readyRow), ...items.map(itemRow),
      ...suggested.map((track, index) => suggestionRow(track, count + index + 1)));
    byId('requestEmpty').hidden = count > 0 || suggested.length > 0;
    byId('autopilotName').textContent = `autopiloot: ${styleName}`;
    for (const id of ['autopilotName', 'autopilotTurn', 'autopilotRefresh']) byId(id).hidden = !styleName;
  }

  // The song that plays now stands above what comes after it.
  function showNow() {
    const now = screens.nowPlaying();
    const rows = [];
    if (now) {
      const row = element('li', 'playing');
      row.append(picture({ cover: now.cover || byId('cover').getAttribute('src') }), names(now.title, now.artist, now.source || 'spotify'));
      // Three moving bars show that this one is playing.
      const bars = element('i', 'playing-bars');
      bars.setAttribute('aria-hidden', 'true');
      bars.append(element('i'), element('i'), element('i'));
      row.append(bars);
      rows.push(row);
    }
    byId('findNow').replaceChildren(...rows);
    byId('findNowTitle').hidden = !now;
  }

  // What Spotify plays after the requests, on both screens.
  async function showLater() {
    // With the autopilot on, Spotify's own list does not get a turn.
    const later = styleName ? [] : await api.upcomingTracks().catch(() => []);
    for (const [list, title] of [['findLater', 'findLaterTitle'], ['requestLater', 'requestLaterTitle']]) {
      byId(list).replaceChildren(...later.filter((track) => !ready.some((other) => other.uri === track.uri)).map((track) => {
        const row = element('li');
        row.append(picture(track), names(track.title, track.artist, 'spotify'), nowButton(track.title, () => playTrack(track)));
        return row;
      }));
      byId(title).hidden = !later.length;
    }
  }

  // Spotify moved on: the list on screen is read again.
  screens.trackChanged = () => {
    showNow();
    if (!byId('find').hidden || !byId('requests').hidden) showLater();
  };

  // The style screen tells what the autopilot has ready.
  screens.setAutopilot = (view) => {
    const name = view.styles.find((style) => style.id === view.active)?.name || '';
    const isOtherStyle = name !== styleName;
    styleName = name;
    suggested = view.suggestions;
    render();
    if (isOtherStyle) screens.trackChanged();
  };
  byId('autopilotRefresh').addEventListener('click', () => api.autopilotRefresh());

  api.onLine((tracks) => {
    ready = tracks;
    render();
  });
  api.onPartyQueue((list) => { items = list; render(); screens.trackChanged(); });

  // What was asked for changed from this screen itself.
  screens.refresh = async () => {
    items = await api.partyList();
    render();
  };

  screens.showSearch = async () => {
    await screens.refresh();
    screens.showSearchPage();
    byId('findQuery').focus();
    byId('findQuery').select();
    showNow();
    showLater();
  };

  screens.showRequests = async (tab = 'queue') => {
    await showTab(tab);
    items = await api.partyList();
    render();
    const now = screens.nowPlaying();
    byId('requestNow').textContent = now ? `${now.title} · ${now.artist} · speelt nu` : 'Er speelt niets.';
    await showLater();
  };

  screens.ui = { element, picture, names, button, sourceIcon, songRow, add };
  return screens;
})();
