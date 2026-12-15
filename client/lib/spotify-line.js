// What orbit put in Spotify's own queue and has not started yet. Spotify plays that queue in order and
// nothing can be taken out of it again, so orbit keeps track. Spotify comes in as arguments, so easy to test.
const FIND_TRIES = 8;
const FIND_WAIT_MS = 400;
const SETTLE_MS = 600; // Spotify on this computer hears of a queued track a little later than Spotify itself
const SKIP_WAIT_MS = 350;
const LAG_MS = 10000; // how long a track just queued may be missing from what Spotify tells
const KEEP_MS = 20 * 60000;
const MAX_STRANGERS = 5; // tracks queued in the Spotify app that orbit is willing to skip past

const plain = (text) => String(text ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// account: { queueTrack(uri), queuedUris() }; skip and play control Spotify on this computer.
function createSpotifyLine({ account, skip, play, changed = () => {}, wait = delay, now = Date.now }) {
  let line = [];
  let chain = Promise.resolve();
  // One thing at a time: two quick presses must not queue the same track twice.
  const inTurn = (work) => {
    const result = chain.then(work);
    chain = result.catch(() => {});
    return result;
  };

  function list() {
    line = line.filter((entry) => now() - entry.at < KEEP_MS);
    return line.map(({ uri, title, by, cover }) => ({ uri, title, by, cover }));
  }
  const publish = () => changed(list());
  const countIn = (uris, uri) => (uris || []).filter((other) => other === uri).length;

  async function put({ uri, title, by = '', cover = '' }) {
    list();
    if (line.some((entry) => entry.uri === uri)) return true;
    const before = countIn(await account.queuedUris(), uri);
    if (!await account.queueTrack(uri)) return false;
    line.push({ uri, title, by, cover, before, at: now() });
    publish();
    return true;
  }

  // What Spotify plays next, once the track is in it; null when it stays away.
  async function find(entry) {
    for (let attempt = 0; attempt < FIND_TRIES; attempt++) {
      if (attempt) await wait(FIND_WAIT_MS);
      const uris = await account.queuedUris();
      // The playlist may hold the same track, so a new one has to show up once more than before.
      const known = now() - entry.at < LAG_MS ? entry.before : 0;
      if (countIn(uris, entry.uri) > known) return uris;
    }
    return null;
  }

  // Starts this track now: 'ok', 'refused' by Spotify, or 'waiting' when it is queued but not there yet.
  async function start(track) {
    if (!await put(track)) return 'refused';
    const entry = line.find((other) => other.uri === track.uri);
    const uris = await find(entry);
    const index = uris ? uris.indexOf(entry.uri) : -1;
    if (index < 0 || index >= line.length + MAX_STRANGERS) {
      // Queued long ago and nowhere to be seen: forget it, so the next press queues it again.
      if (!uris && now() - entry.at >= LAG_MS) {
        line = line.filter((other) => other !== entry);
        publish();
      }
      return 'waiting';
    }
    const ahead = uris.slice(0, index);
    const passed = line.filter((other) => other !== entry && ahead.includes(other.uri));
    await wait(SETTLE_MS);
    for (let i = 0; i <= index; i++) {
      if (i) await wait(SKIP_WAIT_MS);
      await skip();
    }
    await play();
    // What was skipped on the way goes in again, behind the rest.
    line = line.filter((other) => !passed.includes(other));
    for (const other of passed) await put(other);
    publish();
    return 'ok';
  }

  return {
    list,
    has: (uri) => list().some((entry) => entry.uri === uri),
    add: (track) => inTurn(() => put(track)),
    jump: (track) => inTurn(() => start(track)),
    // Spotify started a song; when it came from the line it is no longer waiting.
    started({ title, artist }) {
      const same = (entry) => plain(entry.title) === plain(title);
      const near = (entry) => {
        const [mine, theirs] = [plain(entry.title), plain(title)];
        return mine && theirs && (mine.startsWith(theirs) || theirs.startsWith(mine)); // "Song - Remastered 2011"
      };
      const byArtist = (entry) => plain(entry.by).includes(plain(artist)) || plain(artist).includes(plain(entry.by));
      // The name under a track is the artist, but a guest's name for a request: the title decides then.
      const titles = line.filter(same);
      const close = titles.length ? titles : line.filter(near);
      const entry = close.find(byArtist) || (close.length === 1 ? close[0] : null);
      if (!entry) return;
      line = line.filter((other) => other !== entry);
      publish();
    }
  };
}

module.exports = { createSpotifyLine };
