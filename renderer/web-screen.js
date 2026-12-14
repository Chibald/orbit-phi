// The controls of "direct op tv". The page itself is a separate view that the main process puts
// exactly over #webArea, so nothing of ours can be drawn on top of that area.
window.webScreen = (() => {
  const api = window.orbit;
  const stage = document.getElementById('stage');
  const root = document.createElement('section');
  root.id = 'webScreen';
  root.setAttribute('aria-label', 'Direct op tv');
  root.hidden = true;
  // Only fixed text in here; everything that comes from websites is added with textContent.
  root.innerHTML = `
    <form id="webBar">
      <button class="button secondary" type="button" id="webBack" aria-label="Terug" title="Terug" disabled>&#8592;</button>
      <button class="button secondary" type="button" id="webForward" aria-label="Vooruit" title="Vooruit" disabled>&#8594;</button>
      <button class="button secondary" type="button" id="webReload" aria-label="Opnieuw laden" title="Opnieuw laden" disabled>&#8635;</button>
      <input id="webAddress" maxlength="2000" autocomplete="off" spellcheck="false" aria-label="Adres of zoekterm" placeholder="adres of zoekterm">
      <button class="button" type="submit">ga</button>
      <button class="button secondary" type="button" id="webYouTube">youtube</button>
      <button class="button secondary" type="button" id="webHistoryButton" aria-expanded="false">geschiedenis</button>
      <button class="button secondary" type="button" id="webMusic" hidden>pauzeer muziek</button>
      <button class="button secondary" type="button" id="webClose">sluit</button>
    </form>
    <p id="webSharedBy" hidden></p>
    <div id="webArea"><p id="webMessage" role="status"></p></div>
    <aside id="webHistory" hidden><h2>vanavond bekeken</h2><div id="webSessions"></div></aside>`;
  stage.append(root);

  const find = (id) => root.querySelector(`#${id}`);
  const address = find('webAddress');
  let state = { open: false, url: '', error: '' };
  let shownUrl = '';
  const screen = {
    isOpen: false,
    // Set by the app.
    onOpen: null,
    onClose: null,
    onToggleMusic: null,
    open,
    close,
    setMusicPlaying
  };

  function setMusicPlaying(playing) {
    const button = find('webMusic');
    button.hidden = !screen.onToggleMusic;
    const text = playing ? 'pauzeer muziek' : 'start muziek';
    if (button.textContent !== text) button.textContent = text;
  }

  // Tell the main process where the view goes.
  function place() {
    if (!screen.isOpen) return;
    const box = find('webArea').getBoundingClientRect();
    const scale = stage.getBoundingClientRect().width / 1280;
    api.webBounds({ x: box.x, y: box.y, width: box.width, height: box.height }, scale);
  }

  function message(text) {
    const toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = text;
    toast.hidden = false;
    clearTimeout(message.timer);
    message.timer = setTimeout(() => { toast.hidden = true; }, 3000);
  }

  function update(next) {
    state = next;
    if (next.notice) message(next.notice);
    find('webBack').disabled = !next.canGoBack;
    find('webForward').disabled = !next.canGoForward;
    find('webReload').disabled = !next.url;
    find('webReload').textContent = next.loading ? '✕' : '↻';
    find('webReload').setAttribute('aria-label', next.loading ? 'Stop met laden' : 'Opnieuw laden');
    // Leave what someone is typing alone until the page really changes.
    if (next.url !== shownUrl) {
      shownUrl = next.url;
      address.value = next.url;
      if (!find('webHistory').hidden) showHistory();
    }
    find('webMessage').textContent = next.error || (next.url || next.loading ? '' : 'Typ een adres of zoekterm, en kijk samen op het grote scherm.');
  }

  async function go(input, kind) {
    const result = await api.webOpen(input, kind);
    if (result.ok) address.blur();
    else if (result.message) message(result.message);
  }

  // sharedBy: the guest who put this page on the TV from a phone.
  async function open(input, sharedBy) {
    find('webSharedBy').textContent = sharedBy ? `gedeeld door ${sharedBy}` : '';
    find('webSharedBy').hidden = !sharedBy;
    root.classList.toggle('shared', Boolean(sharedBy));
    if (!screen.isOpen) {
      screen.isOpen = true;
      root.hidden = false;
      document.body.classList.add('web-open');
      shownUrl = '';
      address.value = '';
      update(await api.webShow());
      place();
      screen.onOpen?.();
      address.focus();
    }
    if (typeof input === 'string') await go(input);
  }

  async function close() {
    if (!screen.isOpen) return;
    screen.isOpen = false;
    root.hidden = true;
    showPanel(false);
    document.body.classList.remove('web-open');
    await api.webCommand('close');
    screen.onClose?.();
  }

  // ---------- History ----------
  const clock = (time) => new Date(time).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
  const element = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  };

  async function showHistory() {
    const sessions = await api.webHistory();
    const list = find('webSessions');
    const expanded = new Set([...list.querySelectorAll('details[open]')].map((node) => node.dataset.id));
    const isFirstTime = !list.childElementCount;
    list.replaceChildren(...[...sessions].reverse().map((entry, index) => {
      const details = element('details');
      details.dataset.id = entry.id;
      details.open = expanded.has(String(entry.id)) || (isFirstTime && index === 0);
      const count = entry.pages.length;
      const summary = element('summary');
      summary.append(element('time', clock(entry.pages[0]?.time || entry.id)),
        element('b', entry.pages[0]?.title || entry.pages[0]?.url || ''),
        element('small', count === 1 ? '1 pagina' : `${count} pagina's`));
      const pages = element('ol');
      pages.append(...entry.pages.map((page) => {
        const item = element('li');
        const button = element('button');
        button.type = 'button';
        button.title = page.url;
        button.append(element('time', clock(page.time)), element('span', page.title || page.url));
        button.addEventListener('click', () => go(page.url));
        item.append(button);
        return item;
      }));
      details.append(summary, pages);
      return details;
    }));
    if (!sessions.length) list.append(element('p', 'Nog niets bekeken.'));
  }

  function showPanel(show) {
    find('webHistory').hidden = !show;
    find('webHistoryButton').setAttribute('aria-expanded', show);
    root.classList.toggle('with-history', show);
    if (show) showHistory();
    else find('webSessions').replaceChildren();
    place();
  }

  // ---------- Controls ----------
  find('webBar').addEventListener('submit', (event) => {
    event.preventDefault();
    if (address.value.trim()) go(address.value);
  });
  // With a term in the field this searches YouTube; otherwise it opens YouTube itself.
  find('webYouTube').addEventListener('click', () => {
    const term = address.value.trim();
    go(term && term !== shownUrl ? term : 'https://www.youtube.com/', 'youtube');
  });
  find('webBack').addEventListener('click', () => api.webCommand('back'));
  find('webForward').addEventListener('click', () => api.webCommand('forward'));
  find('webReload').addEventListener('click', () => api.webCommand(state.loading ? 'stop' : 'reload'));
  find('webClose').addEventListener('click', close);
  find('webHistoryButton').addEventListener('click', () => showPanel(find('webHistory').hidden));
  find('webMusic').addEventListener('click', () => screen.onToggleMusic?.());
  address.addEventListener('focus', () => address.select());

  // Before the app's own shortcuts: while this screen is open, they would work on what is hidden.
  addEventListener('keydown', (event) => {
    if (!screen.isOpen) return;
    if (event.key === 'Escape') {
      event.stopImmediatePropagation();
      if (!find('webHistory').hidden) showPanel(false);
      else close();
    } else if (['n', 'd', 'arrowleft', 'arrowright'].includes(event.key.toLowerCase())) {
      event.stopImmediatePropagation();
    }
  }, true);
  // After the app has scaled the stage.
  addEventListener('resize', () => requestAnimationFrame(place));
  api.onWebState((next) => { if (screen.isOpen) update(next); });

  return screen;
})();
