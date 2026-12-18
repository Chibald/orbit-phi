// The titles at the bottom: the next song slides in, a new song pushes the old one out,
// and the status shows as an icon.
(function () {
  const byElementId = (id) => document.getElementById(id);
  const SLIDE = { duration: 800, easing: 'cubic-bezier(0.22, 0.8, 0.24, 1)' };
  // The golden section of the free width, measured inside the footer, and the width of the footer (set by fitStage).
  const size = (name, fallback) => parseFloat(getComputedStyle(document.getElementById('nowPlaying')).getPropertyValue(name)) || fallback;
  const OFF_LEFT = -760;
  const ICONS = {
    note: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
    pause: '<path d="M8 5v14M16 5v14"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
    novideo: '<path d="M3 3l18 18M10 6h5a1 1 0 0 1 1 1v3l5-3v10M16 16v1a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h2"/>',
    sound: '<path d="M4 9h4l5-4v14l-5-4H4zM17 8a6 6 0 0 1 0 8"/>',
    queue: '<path d="M4 6h11M4 12h11M4 18h7M18 15v6M15 18h6"/>',
    visual: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="9"/>'
  };
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const direction = window.trackSlide.createDirection();
  const footer = byElementId('nowPlaying');
  let key = '';
  let soon = false;
  let shownStatus = '';

  const animate = (element, frames) => element.animate(frames, reducedMotion.matches ? { duration: 0 } : SLIDE);

  // A copy of the song that leaves, so the real elements can take the new one right away.
  function pushOut(isBack) {
    const slot = byElementId('currentSlot');
    const ghost = document.createElement('div');
    ghost.className = 'ghost';
    ghost.setAttribute('aria-hidden', 'true');
    const names = slot.cloneNode(true);
    const bar = byElementId('timeline').querySelector('.progress-track').cloneNode(true);
    for (const copy of [names, bar]) {
      for (const element of [copy, ...copy.querySelectorAll('[id]')]) {
        if (element.id) element.dataset.was = element.id;
        element.removeAttribute('id');
      }
    }
    names.classList.add('slot');
    bar.style.width = `${byElementId('timeline').offsetWidth}px`;
    ghost.append(names, bar);
    footer.append(ghost);
    animate(ghost, [{ transform: 'translateX(0)', opacity: soon ? 0.55 : 1 }, { transform: `translateX(${isBack ? -OFF_LEFT : OFF_LEFT}px)`, opacity: 0 }])
      .finished.then(() => ghost.remove());
  }

  function setSoon(next, seconds) {
    soon = Boolean(next);
    footer.classList.toggle('soon', soon);
    if (!next) return;
    byElementId('nextTitle').textContent = next.title;
    byElementId('nextArtist').textContent = next.artist;
    const cover = byElementId('nextCover');
    if ((next.cover || '') !== (cover.getAttribute('src') || '')) cover.src = next.cover || '';
    cover.hidden = !next.cover;
    byElementId('soonSeconds').textContent = Math.max(0, Math.ceil(seconds));
  }

  window.nowPlaying = {
    // Call before anything else changes: the old title still has to be copied.
    change(newKey, { title, artist, cover }) {
      const isFirst = !key;
      if (newKey === key) return;
      key = newKey;
      const isBack = direction.visit(newKey) === 'back';
      if (!isFirst && !footer.hidden) pushOut(isBack);
      const [bar, gold] = [size('--bar-w', 1184), size('--gold', 743)];
      const from = isBack ? OFF_LEFT : soon ? gold : bar + 56;
      byElementId('title').textContent = title;
      byElementId('artist').textContent = artist;
      byElementId('cover').src = cover || '';
      // The announced song is now the current one: its slot disappears at once, without sliding back.
      footer.classList.add('instant');
      setSoon(null);
      byElementId('progress').style.width = '0';
      footer.offsetWidth; // apply before the transitions come back
      footer.classList.remove('instant');
      if (isFirst) return;
      animate(byElementId('currentSlot'), [{ transform: `translateX(${from}px)` }, { transform: 'translateX(0)' }]);
      animate(byElementId('timeline'), from === gold
        ? [{ transform: `translateX(${gold}px)`, width: `${bar - gold}px` }, { transform: 'translateX(0)', width: `${bar}px` }]
        : [{ transform: `translateX(${from}px)` }, { transform: 'translateX(0)' }]);
    },
    setSoon,
    get isSoon() { return soon; },
    // { icon, text } from track-status.js
    setStatus({ icon, text }) {
      if (shownStatus === `${icon}|${text}`) return;
      shownStatus = `${icon}|${text}`;
      const status = byElementId('playbackStatus');
      status.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[icon]}</svg>`;
      status.title = text;
      status.setAttribute('aria-label', text);
      status.classList.toggle('leading', icon === 'sound');
    }
  };
})();
