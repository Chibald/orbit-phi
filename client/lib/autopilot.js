// Fills what comes next with songs from the style of the evening. Spotify comes in as arguments, so easy to test.
const { artistsFor } = require('./evening-styles');

const LIST_LENGTH = 5;
const PLAYLIST_SHARE = 0.5; // with playlists and artists both, about half comes from each
const MAX_ATTEMPTS = 25;

const plain = (text) => String(text ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// "Song - Remastered 2011" and "Song (live)" are the same song.
const songKey = ({ title, artist }) => `${plain(artist)}|${plain(String(title ?? '').split(' - ')[0].replace(/[([].*?[)\]]/g, ''))}`;

// account: { tracksByArtist(name), playlistTracks(id) }; current() gives the styles with the active one.
function createAutopilot({ account, current, history, taken = () => [], random = Math.random, changed = () => {} }) {
  let list = [];
  let generation = 0;
  let filling = null;
  const cache = new Map();
  const removed = new Set();

  const activeStyle = () => {
    const { active, tone, styles } = current();
    const style = styles.find((other) => other.id === active);
    return style ? { style, tone } : null;
  };
  const publish = () => changed(list.map((track) => ({ ...track })));
  const one = (items) => items[Math.floor(random() * items.length)];

  // Spotify is asked once per artist or playlist; a failed or empty answer is asked again later.
  async function remembered(key, ask) {
    if (cache.has(key)) return cache.get(key);
    const tracks = await ask().catch(() => []);
    if (tracks?.length) cache.set(key, tracks);
    return tracks || [];
  }

  // Everything that may not come up again: played tonight, asked for, taken out or already listed.
  const used = () => new Set([...history(), ...taken(), ...list].map(songKey));

  function drop() {
    const gone = new Set([...history(), ...taken()].map(songKey));
    const kept = list.filter((track) => !gone.has(songKey(track)));
    const isShorter = kept.length < list.length;
    list = kept;
    return isShorter;
  }

  async function pick(style, tone) {
    const names = artistsFor(style, tone);
    const counts = new Map();
    for (const track of list) counts.set(plain(track.artist), (counts.get(plain(track.artist)) || 0) + 1);
    const last = plain(list.at(-1)?.artist);
    const fromPlaylist = style.playlists.length && (!names.length || random() < PLAYLIST_SHARE);
    let tracks;
    if (fromPlaylist) {
      const playlist = one(style.playlists);
      tracks = await remembered(`list:${playlist.id}`, () => account.playlistTracks(playlist.id));
    } else {
      const name = one(names.filter((other) => (counts.get(plain(other)) || 0) < style.perArtist));
      if (!name) return null;
      tracks = await remembered(`artist:${plain(name)}`, () => account.tracksByArtist(name));
    }
    const seen = used();
    const free = tracks.filter((track) => !seen.has(songKey(track)) && !removed.has(track.uri)
      && (counts.get(plain(track.artist)) || 0) < style.perArtist && plain(track.artist) !== last);
    return one(free) || null;
  }

  async function fill(mine) {
    for (let attempt = 0; attempt < MAX_ATTEMPTS && mine === generation && list.length < LIST_LENGTH; attempt++) {
      const active = activeStyle();
      if (!active) return;
      const track = await pick(active.style, active.tone);
      if (mine !== generation) return;
      if (!track) continue;
      list.push(track);
      publish();
    }
  }

  // Tops the list up; a second call while one is running waits for that one.
  function refill() {
    if (drop()) publish();
    if (filling?.generation === generation) return filling.done;
    const mine = generation;
    const done = fill(mine).finally(() => { if (filling?.done === done) filling = null; });
    filling = { generation: mine, done };
    return done;
  }

  // Another style, direction or "ververs suggesties": start over.
  function reset() {
    generation++;
    list = [];
    publish();
    return refill();
  }

  return {
    list: () => list.map((track) => ({ ...track })),
    first: () => { drop(); return list[0] ? { ...list[0] } : null; },
    refill,
    reset,
    // Taken out by hand, or gone into Spotify's queue: either way it does not come back.
    remove(uri) {
      removed.add(uri);
      list = list.filter((track) => track.uri !== uri);
      publish();
      return refill();
    }
  };
}

module.exports = { createAutopilot, songKey };
