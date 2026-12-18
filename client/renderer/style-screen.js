// The style of the evening: the drop-down in the menu, the screen to change the styles and "andere kant op".
window.styleScreen = (() => {
  const api = window.orbit;
  const byId = (id) => document.getElementById(id);
  const MOOD_LABELS = { wave: 'wave (rustig)', pulse: 'pulse (past bij dance)', spark: 'spark (past bij rock)', mist: 'mist (heel rustig)', block: 'block (past bij hiphop)' };
  let view = { active: '', tone: '', styles: [], suggestions: [], canRead: false, canDrive: false };
  let editing = ''; // the style being changed, or nothing for the overview
  let playlists; // undefined: not asked yet, null: Spotify does not give them
  let searchTimer;
  let options = {};

  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const button = (className, text, onClick, label) => {
    const node = element('button', className, text);
    node.type = 'button';
    if (label) node.setAttribute('aria-label', label);
    node.addEventListener('click', onClick);
    return node;
  };
  const select = (choices, value, label, onChange) => {
    const node = element('select');
    node.setAttribute('aria-label', label);
    node.append(...choices.map(([key, text]) => new Option(text, key)));
    node.value = value;
    node.addEventListener('change', () => onChange(node.value));
    return node;
  };

  const activeStyle = () => view.styles.find((style) => style.id === view.active);
  function summary(style) {
    const names = style.artists.map((artist) => artist.name);
    const rest = names.length - 3;
    return names.slice(0, 3).join(', ') + (rest > 0 ? ` en ${rest} meer` : '');
  }

  // ---------- The drop-down ----------
  function choice(id, title, line) {
    const node = button('style-option', undefined, () => api.chooseStyle(id));
    node.setAttribute('aria-pressed', String(view.active === id));
    node.append(element('b', '', title), element('small', '', line));
    return node;
  }

  function renderDrop() {
    byId('styleOptions').replaceChildren(choice('', 'uit', 'alleen aanvragen, daarna spotify zelf'),
      ...view.styles.map((style) => choice(style.id, style.name, summary(style))));
    byId('styleHint').hidden = view.canDrive;
    byId('turnButton').hidden = !view.active;
    byId('styleToggle').classList.toggle('on', Boolean(view.active));
  }

  // ---------- The styles screen ----------
  function overview() {
    const list = element('ol', 'song-list');
    list.append(...view.styles.map((style) => {
      const row = element('li');
      const names = element('span', 'names');
      const lists = style.playlists.length ? ` · ${style.playlists.length} playlist${style.playlists.length > 1 ? 's' : ''}` : '';
      names.append(element('b', '', style.name), element('span', '', `${style.artists.length} artiesten${lists} · ${summary(style)}`));
      row.append(names, button('button secondary small', 'aanpassen', () => { editing = style.id; render(); }, `${style.name} aanpassen`));
      return row;
    }));
    const left = element('div', 'style-column wide');
    left.append(element('h3', '', 'stijlen'), list);
    const right = element('div', 'style-column');
    right.append(element('h3', '', 'playlists koppelen'), ...linking());
    return [left, right];
  }

  // Which of your own playlists belongs to which style.
  function linking() {
    if (!view.canDrive) return [element('p', 'hint', 'Koppel eerst spotify bij instellingen.')];
    if (!view.canRead) {
      return [element('p', 'hint', 'Orbit mag je playlists nog niet lezen. Koppel spotify één keer opnieuw: orbit vraagt dan alleen om je playlists te mogen lezen. Aanpassen of verwijderen kan het nooit.'),
        button('button small', 'opnieuw koppelen', relink)];
    }
    if (playlists === undefined) return [element('p', 'hint', 'Playlists ophalen…')];
    if (playlists === null) return [element('p', 'hint', 'Spotify geeft de playlists nu niet.'), button('button small', 'opnieuw proberen', loadPlaylists)];
    if (!playlists.length) return [element('p', 'hint', 'Je hebt nog geen playlists.')];
    const list = element('ol', 'song-list');
    const choices = [['', 'geen stijl'], ...view.styles.map((style) => [style.id, style.name])];
    list.append(...playlists.map((playlist) => {
      const row = element('li');
      const names = element('span', 'names');
      names.append(element('b', '', playlist.name), element('span', '', `${playlist.count} nummers`));
      const linked = view.styles.find((style) => style.playlists.some((other) => other.id === playlist.id));
      row.append(names, select(choices, linked?.id || '', `stijl van ${playlist.name}`, (id) => api.linkPlaylist(playlist, id)));
      return row;
    }));
    return [list, element('p', 'hint', 'Van playlists die je niet zelf maakte geeft spotify de nummers niet aan orbit.')];
  }

  async function relink() {
    const account = await api.accountStatus();
    window.toast('Esc sluit het aanmelden');
    const after = await api.accountConnect(account.clientId);
    if (after.problem) window.toast(after.problem);
    view = { ...view, ...await api.styles() };
    await loadPlaylists();
  }

  async function loadPlaylists() {
    playlists = undefined;
    render();
    if (view.canRead) playlists = await api.playlists().catch(() => null);
    render();
  }

  function editor(style) {
    const change = (part) => api.saveStyle({ ...style, ...part });
    const chips = element('div', 'chips');
    chips.append(...style.artists.map((artist) => {
      const chip = element('span', 'chip', artist.name);
      chip.append(button('', '✕', () => change({ artists: style.artists.filter((other) => other !== artist) }), `${artist.name} weghalen`));
      return chip;
    }));

    const found = element('div', 'chips');
    const add = (name) => change({ artists: [...style.artists, { name, tone: '' }] });
    const query = element('input');
    query.type = 'search';
    query.maxLength = 80;
    query.placeholder = 'artiest toevoegen, zoeken op spotify';
    query.setAttribute('aria-label', 'Artiest toevoegen');
    query.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(async () => {
        const text = query.value.trim();
        const artists = text ? await api.findArtists(text).catch(() => null) : [];
        if (query.value.trim() !== text) return;
        found.replaceChildren(...(artists || []).slice(0, 5).map(({ name }) => button('chip add', `+ ${name}`, () => add(name))));
      }, 300);
    });

    const left = element('div', 'style-column wide');
    left.append(element('h3', '', `artiesten (${style.artists.length})`), query, found, chips,
      element('p', 'hint', `Orbit zet per artiest hoogstens ${style.perArtist} nummers klaar en kiest niets dat vanavond al gespeeld is.`));
    const right = element('div', 'style-column');
    right.append(element('h3', '', 'dit hoort erbij'),
      element('label', '', 'sfeer van de visuals'),
      select(Object.entries(MOOD_LABELS), style.mood, 'sfeer van de visuals', (mood) => change({ mood })),
      element('label', '', 'nummers per artiest'),
      select([1, 2, 3, 4, 5].map((count) => [String(count), `hoogstens ${count}`]), String(style.perArtist), 'nummers per artiest', (value) => change({ perArtist: Number(value) })),
      element('h3', '', 'playlists in deze stijl'),
      ...(style.playlists.length ? style.playlists.map((playlist) => {
        const chip = element('span', 'chip', `${playlist.name} · ${playlist.count}`);
        chip.append(button('', '✕', () => api.linkPlaylist(playlist, ''), `${playlist.name} loskoppelen`));
        return chip;
      }) : [element('p', 'hint', 'Geen. Koppel ze op het overzicht van alle stijlen.')]));
    return [left, right];
  }

  function render() {
    renderDrop();
    renderTurn();
    if (byId('styles').hidden) return;
    const style = view.styles.find((other) => other.id === editing);
    byId('stylesTitle').textContent = style ? `stijl: ${style.name}` : 'stijl van de avond';
    byId('stylesBack').hidden = !style;
    // A search that is being typed survives the screen being drawn again.
    const old = byId('stylesBody').querySelector('input[type=search]');
    const typed = old && document.activeElement === old ? old.value : null;
    byId('stylesBody').replaceChildren(...(style ? editor(style) : overview()));
    const fresh = byId('stylesBody').querySelector('input[type=search]');
    if (typed !== null && fresh) {
      fresh.value = typed;
      fresh.focus();
    }
  }

  // ---------- Andere kant op ----------
  function turnCard(title, line, note, onClick, isChosen) {
    const node = button('turn-card', undefined, onClick);
    if (isChosen !== undefined) node.setAttribute('aria-pressed', String(isChosen));
    node.append(element('b', '', title), element('span', '', line), element('small', '', note));
    return node;
  }

  function renderTurn() {
    const style = activeStyle();
    byId('turnIntro').textContent = style
      ? `Je speelt nu ${style.name}. Kies een richting: orbit vervangt de autopiloot-nummers, wat gasten hebben aangevraagd blijft staan.`
      : 'Kies eerst een stijl in de balk.';
    if (!style) return byId('turnCards').replaceChildren();
    const leaning = (tone) => {
      const names = style.artists.filter((artist) => !artist.tone || artist.tone === tone).map((artist) => artist.name);
      return `${names.slice(0, 2).join(', ')}${names.length > 2 ? `, nog ${names.length - 2}` : ''}`;
    };
    const others = view.styles.filter((other) => other.id !== style.id);
    const turn = async (work) => {
      await work();
      options.close?.();
    };
    byId('turnCards').replaceChildren(
      turnCard('rustiger', leaning('soft'), `binnen ${style.name}: minder hard`, () => turn(() => api.leanStyle(view.tone === 'soft' ? '' : 'soft')), view.tone === 'soft'),
      turnCard('harder', leaning('hard'), `binnen ${style.name}: zwaarder`, () => turn(() => api.leanStyle(view.tone === 'hard' ? '' : 'hard')), view.tone === 'hard'),
      turnCard('andere stijl', others.map((other) => other.name).join(', '), 'wisselt ook de sfeer van de visuals',
        () => turn(() => api.chooseStyle(others[(others.findIndex((other) => view.styles.indexOf(other) > view.styles.indexOf(style)) + others.length) % others.length].id))),
      turnCard('drie andere', 'zelfde stijl', 'nieuwe suggesties', () => turn(api.autopilotRefresh)));
  }

  async function show() {
    view = { ...view, ...await api.styles() };
    editing = '';
    await loadPlaylists();
  }

  function attach(given) {
    options = given;
    byId('stylesBack').addEventListener('click', () => { editing = ''; render(); });
    const update = (next) => {
      view = { ...view, ...next };
      render();
      options.changed?.(view);
    };
    api.onStyles(update);
    api.styles().then(update);
  }

  return { attach, show, render };
})();
