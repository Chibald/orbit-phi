// The bar that slides out of the logo, with its drop-downs.
(() => {
  const CLOSE_AFTER_MS = 10000;
  // Where the two rings of the logo stop, both with the opening to the right.
  const RINGS = [{ selector: '.a', target: 146, direction: 1 }, { selector: '.b', target: 32.5, direction: -1 }];
  const byId = (id) => document.getElementById(id);

  let menu;
  let logo;
  let options;
  let isOpen = false;
  let drop = null; // 'join', 'info', 'view', 'visuals', 'style', 'more' or nothing
  let qrKind = 'join';
  let closeTimer;
  let infoTimer;

  function angleOf(element) {
    const { a, b } = new DOMMatrixReadOnly(getComputedStyle(element).transform);
    return (Math.atan2(b, a) * 180) / Math.PI;
  }

  // From wherever the ring is, two extra rounds and then gently to its stop.
  function swing(ring, from, { target, direction }) {
    const distance = ((((target - from) * direction) % 360) + 360) % 360;
    ring.animate([{ transform: `rotate(${from}deg)` }, { transform: `rotate(${from + direction * (distance + 720)}deg)` }],
      { duration: 1500, easing: 'cubic-bezier(.16, 1, .3, 1)' });
  }

  function restartTimer() {
    clearTimeout(closeTimer);
    if (isOpen) closeTimer = setTimeout(close, CLOSE_AFTER_MS);
  }

  const DROPS = { join: 'menuJoin', more: 'menuMore', info: 'menuInfo', view: 'menuView', visuals: 'menuVisuals', style: 'menuStyle' };
  let isRetracting = false;

  // An open drop-down folds up into the bar first; only then the bar itself folds away.
  function setOpen(value) {
    if (value === isOpen) return;
    const hanging = drop && byId(DROPS[drop]);
    if (!value && hanging && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      if (isRetracting) return;
      isRetracting = true;
      clearTimeout(closeTimer);
      hanging.classList.add('leaving');
      const name = drop;
      let isDone = false;
      const finish = () => {
        if (isDone) return;
        isDone = true;
        isRetracting = false;
        hanging.classList.remove('leaving');
        if (drop === name) applyOpen(false);
        else restartTimer(); // another drop-down or Escape came in the meantime: the bar stays
      };
      hanging.addEventListener('animationend', finish, { once: true });
      setTimeout(finish, 700); // in case the animation never ends, for example in a hidden window
      return;
    }
    applyOpen(value);
  }

  function applyOpen(value) {
    const rings = RINGS.map((ring) => ({ ...ring, element: logo.querySelector(ring.selector) }));
    const angles = rings.map((ring) => angleOf(ring.element));
    isOpen = value;
    menu.classList.toggle('open', isOpen);
    menu.classList.add('was-open'); // only then there is something to fold away
    logo.setAttribute('aria-expanded', isOpen);
    rings.forEach((ring, index) => {
      ring.element.getAnimations().filter((animation) => !animation.animationName).forEach((animation) => animation.cancel());
      if (isOpen && !matchMedia('(prefers-reduced-motion: reduce)').matches) swing(ring.element, angles[index], ring);
    });
    if (!isOpen) showDrop(null);
    restartTimer();
  }

  function close() {
    setOpen(false);
  }

  // Escape: first the drop-down, then the bar.
  function back() {
    if (drop) showDrop(null);
    else close();
  }

  function showDrop(name) {
    drop = name;
    byId('menuJoin').hidden = drop !== 'join';
    byId('menuMore').hidden = drop !== 'more';
    byId('menuInfo').hidden = drop !== 'info';
    byId('menuView').hidden = drop !== 'view';
    byId('menuVisuals').hidden = drop !== 'visuals';
    byId('menuStyle').hidden = drop !== 'style';
    byId('styleToggle').setAttribute('aria-expanded', drop === 'style');
    byId('visualsToggle').setAttribute('aria-expanded', drop === 'visuals');
    byId('viewToggle').setAttribute('aria-expanded', drop === 'view');
    byId('infoToggle').setAttribute('aria-expanded', drop === 'info');
    byId('joinToggle').setAttribute('aria-expanded', drop === 'join');
    byId('moreToggle').setAttribute('aria-expanded', drop === 'more');
    if (drop === 'join') showQr();
    clearInterval(infoTimer);
    if (drop === 'info') {
      showInfo();
      infoTimer = setInterval(showInfo, 1000);
    }
  }

  // What plays and how, as rows of a label and a value.
  async function showInfo() {
    const rows = await options.info();
    if (drop !== 'info') return;
    byId('infoList').replaceChildren(...rows.map(([label, value]) => {
      const row = document.createElement('div');
      const term = document.createElement('dt');
      term.textContent = label;
      const description = document.createElement('dd');
      description.textContent = value;
      row.append(term, description);
      return row;
    }));
  }

  async function showQr() {
    const kind = qrKind;
    for (const button of menu.querySelectorAll('[data-qr]')) button.setAttribute('aria-pressed', button.dataset.qr === kind);
    const settings = options.settings();
    let source = '';
    let text = '';
    if (kind === 'wifi') {
      if (settings.ssid) {
        source = await options.api.wifiQr();
        text = `netwerk ${settings.ssid}` + (settings.showPassword && settings.security !== 'open' ? `\nwachtwoord ${settings.password}` : '');
      } else {
        text = 'Vul eerst het wifi-netwerk in bij instellingen.';
      }
    } else {
      const link = await options.api.partyJoin('guest');
      source = link?.qr || '';
      text = link ? 'Verbind met de wifi en scan de code.' : 'De telefoonserver kon niet starten.';
    }
    if (kind !== qrKind) return; // the other tab was chosen in the meantime
    byId('menuQr').hidden = !source;
    if (source) byId('menuQr').src = source;
    byId('menuQrText').textContent = text;
  }

  // The switches of the visuals menu show what is on; the automatic mode decides the two layers itself.
  function showVisuals(choices) {
    for (const button of menu.querySelectorAll('[data-visual]')) {
      const [group, key] = button.dataset.visual.split('.');
      button.setAttribute('aria-pressed', Boolean(choices[group][key]));
      button.disabled = choices.auto.enabled && (group === 'orbit' || group === 'milkdrop') && key === 'enabled';
    }
  }

  function showState({ extra, clips, queued }) {
    for (const button of menu.querySelectorAll('[data-extra]')) button.setAttribute('aria-pressed', button.dataset.extra === extra);
    for (const button of menu.querySelectorAll('[data-clips]')) button.setAttribute('aria-pressed', button.dataset.clips === clips);
    byId('queueCount').textContent = queued;
    byId('queueCount').hidden = !queued;
  }

  function showJoin() {
    setOpen(true);
    qrKind = 'join';
    showDrop('join');
  }

  function attach(given) {
    options = given;
    menu = byId('quickMenu');
    logo = byId('logo');
    logo.addEventListener('click', () => setOpen(!isOpen));
    byId('joinToggle').addEventListener('click', () => showDrop(drop === 'join' ? null : 'join'));
    byId('infoToggle').addEventListener('click', () => showDrop(drop === 'info' ? null : 'info'));
    byId('visualsToggle').addEventListener('click', () => showDrop(drop === 'visuals' ? null : 'visuals'));
    for (const button of menu.querySelectorAll('[data-visual]')) button.addEventListener('click', () => options.toggleVisual(button.dataset.visual));
    byId('styleToggle').addEventListener('click', () => showDrop(drop === 'style' ? null : 'style'));
    byId('viewToggle').addEventListener('click', () => showDrop(drop === 'view' ? null : 'view'));
    byId('moreToggle').addEventListener('click', () => showDrop(drop === 'more' ? null : 'more'));
    byId('menuFullscreen').addEventListener('click', () => options.api.fullscreen());
    byId('menuQrLarge').addEventListener('click', () => options.showPage(qrKind));
    for (const button of menu.querySelectorAll('[data-qr]')) {
      button.addEventListener('click', () => { qrKind = button.dataset.qr; showQr(); });
    }
    for (const button of menu.querySelectorAll('[data-extra]')) {
      button.addEventListener('click', () => options.setExtra(button.dataset.extra));
    }
    for (const button of menu.querySelectorAll('[data-clips]')) {
      button.addEventListener('click', () => options.setClips(button.dataset.clips));
    }
    addEventListener('pointerdown', (event) => { if (!menu.contains(event.target)) close(); });
    for (const type of ['pointermove', 'pointerdown', 'keydown']) addEventListener(type, restartTimer);
  }

  window.quickMenu = { attach, close, back, showState, showVisuals, showJoin, toggle: () => setOpen(!isOpen), get isOpen() { return isOpen; } };
})();
