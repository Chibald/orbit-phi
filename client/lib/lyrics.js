// Line-timed lyrics for karaoke, from LRCLIB. Kept in memory only: not stored and not shared.
const { pickLyrics } = require('./sync-estimate');

const TIMEOUT_MS = 8000;
const CACHE_LIMIT = 100;
const MAX_LINES = 400;

// The lines as they are written; an empty one marks a part without singing.
function parseLines(text) {
  const lines = [];
  for (const row of String(text || '').split('\n')) {
    const stamps = [...row.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    const line = row.replace(/\[[^\]]*\]/g, '').trim().slice(0, 200);
    for (const stamp of stamps) lines.push({ time: Number(stamp[1]) * 60 + Number(stamp[2]), text: line });
  }
  return lines.sort((a, b) => a.time - b.time).slice(0, MAX_LINES);
}

function createLyrics({ fetch = globalThis.fetch } = {}) {
  const cache = new Map();

  async function load(artist, title, duration) {
    const query = new URLSearchParams({
      artist_name: artist.split(/,| feat\.? | ft\.? /i)[0],
      track_name: title.split(' - ')[0]
    });
    const response = await fetch(`https://lrclib.net/api/search?${query}`, { headers: { 'User-Agent': 'orbit/0.1' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const [best] = pickLyrics(await response.json(), duration);
    return best ? parseLines(best.syncedLyrics) : [];
  }

  // An empty list when there are none; null when LRCLIB could not be asked.
  return function get(artist, title, duration) {
    const values = [String(artist || '').slice(0, 150), String(title || '').slice(0, 150), Number(duration) || 0];
    if (!values[0] || !values[1]) return Promise.resolve([]);
    const key = `${values[0]}|${values[1]}|${Math.round(values[2])}`.toLowerCase();
    if (!cache.has(key)) {
      cache.set(key, load(...values).catch((error) => {
        console.error('orbit: lyrics are not available:', error.message);
        cache.delete(key); // ask again next time
        return null;
      }));
      if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
    }
    return cache.get(key);
  };
}

module.exports = { createLyrics, parseLines };
