// The card with a fact about the band, album or song, left of the clip.
(function () {
  const COUNTS_KEY = 'orbit.factCounts';
  const byId = (id) => document.getElementById(id);

  let counts = {};
  try { counts = JSON.parse(localStorage.getItem(COUNTS_KEY)) || {}; } catch { /* count from zero */ }
  const picker = window.factPicker.createPicker(counts);
  let song = '', facts = [], slot = -1, shown = null;

  // The explanation also slides out on a click, for a screen without a mouse pointer over it.
  byId('factIcon').addEventListener('click', () => byId('factHead').classList.toggle('open'));

  function hide() {
    if (byId('factCard').hidden) return; // the karaoke lines may be using the space
    byId('factCard').hidden = true;
    document.body.classList.remove('with-info');
  }

  async function load(key, artist, title) {
    const answer = await window.orbit.factsGet(artist, title).catch(() => null);
    if (song !== key || !answer) return;
    const bio = answer.bio ? [{ level: 'band', kind: 'bio', text: answer.bio }] : [];
    facts = [...bio, ...(answer.facts || [])];
  }

  // Called on every render: track is null when nothing may be on screen.
  function update(track, position, duration, limit) {
    if (!track) return hide();
    const key = `${track.artist}|${track.title}`;
    if (key !== song) {
      song = key;
      facts = [];
      slot = -1;
      shown = null;
      load(key, track.artist, track.title);
    }
    const now = window.factPicker.factSlot(position, duration, limit);
    if (now < 0) return hide();
    if (now !== slot) {
      const next = picker.pick(facts);
      if (!next) return hide(); // may still be on its way
      slot = now;
      shown = next;
      try { localStorage.setItem(COUNTS_KEY, JSON.stringify(picker.counts)); } catch { /* memory only */ }
      byId('factText').textContent = next.text;
      const [about, shape] = window.factKinds[next.kind] || window.factKinds.bio;
      byId('factAbout').textContent = about;
      byId('factIcon').setAttribute('aria-label', about);
      byId('factIconShape').setAttribute('d', shape);
      byId('factHead').classList.remove('open');
      byId('factCard').hidden = true; // so it slides in again
      void byId('factCard').offsetWidth;
    }
    if (!shown) return hide();
    byId('factCard').hidden = false;
    document.body.classList.add('with-info');
  }

  // For a fact that is wrong: it does not come back.
  function removeShown() {
    if (byId('factCard').hidden || !shown?.id) return false;
    window.orbit.factsHide(shown.id);
    facts = facts.filter((fact) => fact !== shown);
    shown = null;
    hide();
    return true;
  }

  window.factCard = { update, removeShown };
})();
