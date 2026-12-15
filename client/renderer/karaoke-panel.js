// The lyrics left of the clip, moving along with the song.
(function () {
  const TICK_MS = 100;
  const NOTICE_SECONDS = 8;
  const NO_LYRICS = 'geen karaoketekst voor dit nummer';
  const byId = (id) => document.getElementById(id);

  let song = '', lines = null, position = null, timer = null, drawn = '';

  function hide() {
    clearInterval(timer);
    timer = null;
    drawn = '';
    if (byId('karaoke').hidden) return;
    byId('karaoke').hidden = true;
    document.body.classList.remove('with-info');
  }

  function draw() {
    if (!position || !lines) return; // still on its way
    const now = position();
    const isEmpty = !lines.length;
    if (isEmpty && now > NOTICE_SECONDS) return hide();
    const rows = isEmpty ? [{ role: 'notice', text: NO_LYRICS }]
      : window.karaokeLines.view(lines, now);
    // Only music: the text fades away and the place stays empty.
    byId('karaoke').classList.toggle('quiet', !rows);
    if (!rows) return;
    const key = rows.map((row) => row.text).join('\n');
    if (key !== drawn) {
      drawn = key;
      byId('karaoke').replaceChildren(...rows.map((row) => {
        const line = document.createElement('p');
        line.className = row.role;
        line.textContent = row.text;
        return line;
      }));
    }
    byId('karaoke').hidden = false;
    document.body.classList.add('with-info');
  }

  async function load(key, track, duration) {
    const found = await window.orbit.lyricsGet(track.artist, track.title, duration).catch(() => null);
    if (song !== key) return;
    lines = found || [];
    if (timer) draw();
  }

  // Called on every render: track is null when nothing may be on screen.
  function update(track, getPosition, duration) {
    if (!track) return hide();
    const key = `${track.artist}|${track.title}`;
    if (key !== song) {
      hide();
      song = key;
      lines = null;
      load(key, track, duration);
    }
    position = getPosition;
    timer ||= setInterval(draw, TICK_MS);
    draw();
  }

  window.karaoke = { update };
})();
