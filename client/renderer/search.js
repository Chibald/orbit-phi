// The search screen: songs, artists and albums, with a page for each artist and album.
(() => {
  const api = window.orbit;
  const screens = window.requestScreens;
  const { element, picture, names, button, sourceIcon, songRow, add } = screens.ui;
  const byId = (id) => document.getElementById(id);
  const SEARCH_DELAY_MS = 400;
  const RECENT_KEY = 'orbit:recentSearches';
  const MAX_RECENT = 6;
  const FEW = 4;

  let filter = 'all';
  let found = null; // the answer to what is in the field
  let top = [];
  let allTop = false;
  let trail = []; // the artist and album pages on top of the search
  let searches = 0;
  let timer;

  const query = () => byId('findQuery').value.trim();
  const plain = (title, artist) => `${title}|${artist}`.toLowerCase();

  function recent() {
    try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch { return []; }
  }
  // Only a search someone did something with is worth remembering, not every half typed word.
  function keepSearch() {
    const text = query();
    if (text.length < 2) return;
    localStorage.setItem(RECENT_KEY, JSON.stringify([text, ...recent().filter((other) => other.toLowerCase() !== text.toLowerCase())].slice(0, MAX_RECENT)));
  }

  function heading(text, more, onMore) {
    const row = element('div', 'find-heading');
    row.append(element('h3', '', text));
    if (more) row.append(button('find-more', `${more} ›`, more, onMore));
    return row;
  }

  function list(rows) {
    const node = element('ol', 'song-list');
    node.append(...rows);
    return node;
  }

  function row(song, options) {
    const node = songRow(song, options);
    node.addEventListener('click', (event) => { if (event.target.closest('button')) keepSearch(); });
    return node;
  }

  function cover(item, round) {
    const image = picture({ cover: item.cover });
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

  // Three albums side by side, small enough to stay in view under the songs.
  function albumStrip(albums) {
    const strip = element('div', 'album-strip');
    strip.append(...albums.slice(0, 3).map((album) => {
      const node = button('album', '', `album ${album.title}`, () => openAlbum(album));
      node.append(cover(album), names(album.title, albumLine(album)));
      return node;
    }));
    return strip;
  }

  function artistCard(artist) {
    const node = button('artist-card', '', `artiest ${artist.name}`, () => openArtist(artist));
    node.append(cover(artist, true), names(artist.name, 'artiest · albums en nummers'), element('i', 'arrow', '›'));
    return node;
  }

  // ---------- Before typing ----------
  function startView() {
    const parts = [];
    const searched = recent();
    if (searched.length) {
      const pills = element('div', 'recent');
      pills.append(...searched.map((text) => button('pill', text, `zoek ${text}`, () => {
        byId('findQuery').value = text;
        search(text);
      })));
      parts.push(heading('net gezocht'), pills);
    }
    if (top.length) {
      parts.push(heading('hier vaak gedraaid', top.length > FEW && !allTop ? 'meer' : '', () => { allTop = true; draw(); }),
        list((allTop ? top : top.slice(0, FEW)).map(topRow)));
    }
    if (!parts.length) parts.push(element('p', 'hint', 'Typ een nummer, artiest of album.'));
    return parts;
  }

  // The history only knows names, so the song is looked up when someone wants it.
  async function playAgain(song, isNow) {
    const answer = await api.catalogSearch(`${song.title} ${song.artist}`).catch(() => null);
    if (!answer?.songs.length) return window.toast('dat nummer is niet meer te vinden');
    await add(answer.songs[0], isNow);
  }

  function topRow(song) {
    const node = element('li');
    node.append(names(song.title, song.artist), element('span', 'tag', `${song.count}× gedraaid`),
      button('button secondary small', 'hierna', `${song.title} hierna`, () => playAgain(song, false)),
      button('button small', 'nu', `${song.title} nu spelen`, () => playAgain(song, true)));
    return node;
  }

  // ---------- Results ----------
  function resultsView() {
    if (!found) return [];
    const { songs, artists, albums, best } = found;
    if (filter === 'songs') return [list(songs.map((song) => row(song)))];
    if (filter === 'artists') return [list(artists.map((artist) => {
      const node = element('li');
      node.append(artistCard(artist));
      return node;
    }))];
    if (filter === 'albums') return [albumGrid(albums)];
    const parts = [];
    if (best) parts.push(artistCard(best));
    if (songs.length) parts.push(heading('nummers', songs.length > 2 ? 'alle nummers' : '', () => setFilter('songs')), list(songs.slice(0, 2).map((song) => row(song))));
    if (albums.length) parts.push(heading('albums', albums.length > 3 ? 'alle albums' : '', () => setFilter('albums')), albumStrip(albums));
    return parts;
  }

  // ---------- Artist and album pages ----------
  function pageHead(item, line, round, actions) {
    const head = element('div', 'find-hero');
    const words = element('div', 'words');
    words.append(element('h2', '', item.name || item.title), element('span', 'line', line));
    words.querySelector('.line').prepend(sourceIcon('spotify'));
    head.append(cover(item, round), words, ...actions);
    return head;
  }

  // Starts an artist or album as a whole; a second press while it starts does nothing.
  function playButton(text, uri) {
    const node = button('button small', text, '', async () => {
      node.disabled = true;
      keepSearch();
      if (!await screens.playContext(uri)) window.toast('spotify doet het niet: speelt er iets, en is de koppeling goed?');
      node.disabled = false;
    });
    return node;
  }

  function artistView(view) {
    const { artist, songs, albums } = view;
    const counts = new Map(top.map((song) => [plain(song.title, song.artist), song.count]));
    const shown = view.allSongs ? songs : songs.slice(0, FEW);
    const parts = [pageHead(artist, 'artiest', true, [playButton('speel artiest', artist.uri)])];
    if (view.loading) return [...parts, element('p', 'hint', 'laden…')];
    if (songs.length) {
      parts.push(heading('nummers', songs.length > FEW && !view.allSongs ? 'meer' : '', () => { view.allSongs = true; draw(); }),
        list(shown.map((song, index) => {
          const count = counts.get(plain(song.title, song.channel));
          return row(song, { number: index + 1, tag: count ? `${count}× hier gedraaid` : '' });
        })));
    }
    if (albums.length) parts.push(heading('albums en singles', view.more ? 'meer albums' : '', () => moreAlbums(view)), albumGrid(albums));
    if (!songs.length && !albums.length) parts.push(element('p', 'hint', 'Spotify geeft nu niets over deze artiest.'));
    return parts;
  }

  async function addAlbum(songs, node) {
    node.disabled = true;
    keepSearch();
    let added = 0;
    for (const song of songs) if (await api.requestAdd(song.id) === '') added++;
    await screens.refresh();
    window.toast(added ? `${added} ${added === 1 ? 'nummer' : 'nummers'} in de lijst` : 'deze nummers staan al in de lijst');
    node.disabled = false;
  }

  function albumView(view) {
    const { album, songs } = view;
    const later = button('button secondary small', 'album hierna', '', () => addAlbum(songs, later));
    later.disabled = !songs.length;
    const parts = [pageHead(album, [album.artist, albumLine(album)].filter(Boolean).join(' · '), false, [later, playButton('speel album', album.uri)])];
    if (view.loading) return [...parts, element('p', 'hint', 'laden…')];
    if (!songs.length) return [...parts, element('p', 'hint', 'Spotify geeft nu geen nummers van dit album.')];
    return [...parts, list(songs.map((song, index) => row(song, { number: index + 1, noPicture: true })))];
  }

  async function openArtist(artist) {
    keepSearch();
    const view = { type: 'artist', name: artist.name, artist, songs: [], albums: [], more: false, loading: true };
    trail.push(view);
    draw('forward');
    const [songs, albums] = await Promise.all([
      api.catalogArtist(artist.id, artist.name).catch(() => []),
      api.catalogAlbums(artist.id, 0).catch(() => null)
    ]);
    Object.assign(view, { songs: songs || [], albums: albums?.albums || [], more: Boolean(albums?.more), loading: false });
    if (trail.at(-1) === view) draw('fresh');
  }

  async function moreAlbums(view) {
    if (view.busy) return;
    view.busy = true;
    const next = await api.catalogAlbums(view.artist.id, view.albums.length).catch(() => null);
    view.busy = false;
    view.albums = [...view.albums, ...(next?.albums || [])];
    view.more = Boolean(next?.more);
    draw();
  }

  async function openAlbum(album) {
    keepSearch();
    const view = { type: 'album', name: album.title, album, songs: [], loading: true };
    trail.push(view);
    draw('forward');
    view.songs = await api.catalogAlbum(album.id, album.cover || '').catch(() => null) || [];
    view.loading = false;
    if (trail.at(-1) === view) draw('fresh');
  }

  // ---------- The screen ----------
  // The new content slides in: from the right going deeper, from the left going back.
  function enter(body, direction) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const from = { forward: 'translateX(36px)', back: 'translateX(-36px)', fresh: 'translateY(14px)' }[direction];
    const blocks = [...body.children].flatMap((part) => (part.matches('ol, .album-grid') ? [...part.children] : [part]));
    blocks.forEach((block, index) => block.animate([{ opacity: 0, transform: from }, { opacity: 1, transform: 'none' }],
      { duration: 360, delay: Math.min(index, 9) * 35, easing: 'cubic-bezier(.16, 1, .3, 1)', fill: 'backwards' }));
  }

  function draw(direction) {
    const view = trail.at(-1);
    const back = byId('findBack');
    back.hidden = !view;
    if (view) back.querySelector('span').textContent = trail.at(-2)?.name || 'zoeken';
    byId('findTitle').hidden = Boolean(view);
    byId('findQuery').hidden = Boolean(view);
    byId('findStatus').hidden = Boolean(view);
    // Only Spotify has artists and albums to filter on.
    byId('findFilters').hidden = Boolean(view) || Boolean(found && !found.artists.length && !found.albums.length);
    const chips = [...byId('findFilters').querySelectorAll('button')];
    for (const chip of chips) chip.setAttribute('aria-pressed', String(chip.dataset.filter === filter));
    byId('findFilters').style.setProperty('--at', chips.findIndex((chip) => chip.dataset.filter === filter));
    const body = byId('findBody');
    const scroll = body.scrollTop;
    const parts = view ? (view.type === 'artist' ? artistView(view) : albumView(view)) : query().length < 2 ? startView() : resultsView();
    body.replaceChildren(...parts);
    body.scrollTop = direction ? 0 : scroll;
    if (direction) enter(body, direction);
  }

  function setFilter(value) {
    filter = value;
    draw('fresh');
  }

  async function search(text) {
    const number = ++searches;
    byId('findStatus').textContent = 'zoeken…';
    draw();
    const answer = await api.catalogSearch(text).catch(() => null);
    if (number !== searches) return;
    found = answer;
    // Without artists and albums there is nothing to filter on.
    if (!answer?.artists.length && !answer?.albums.length) filter = 'all';
    const empty = answer && !answer.songs.length && !answer.artists.length && !answer.albums.length;
    byId('findStatus').textContent = answer === null ? 'Zoeken lukt nu niet.' : empty ? 'Niets gevonden.' : '';
    draw('fresh');
  }

  // One step back; false when this already is the search itself.
  screens.back = () => {
    if (!trail.length) return false;
    trail.pop();
    draw('back');
    if (!trail.length) byId('findQuery').focus();
    return true;
  };

  byId('findBack').addEventListener('click', screens.back);
  for (const chip of byId('findFilters').querySelectorAll('button')) chip.addEventListener('click', () => setFilter(chip.dataset.filter));
  byId('findQuery').addEventListener('keydown', (event) => { if (event.key === 'Enter') keepSearch(); });
  byId('findQuery').addEventListener('input', () => {
    clearTimeout(timer);
    const text = query();
    if (text.length < 2) {
      searches++;
      found = null;
      byId('findStatus').textContent = '';
      return draw('fresh');
    }
    timer = setTimeout(() => search(text), SEARCH_DELAY_MS);
  });

  screens.listChanged = () => { if (!byId('find').hidden) draw(); };

  screens.showSearchPage = async () => {
    trail = [];
    allTop = false;
    draw();
    top = await api.topPlayed().catch(() => []) || [];
    draw('fresh');
  };
})();
