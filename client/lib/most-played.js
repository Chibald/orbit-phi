// What was played most on these parties, counted from the history of every evening.
const REQUESTED = /^aangevraagd door /; // a queued YouTube video has no artist of its own

function mostPlayed(entries, limit = 20) {
  const songs = new Map();
  for (const entry of entries) {
    if (!entry?.title || !entry.artist || REQUESTED.test(entry.artist)) continue;
    const key = `${entry.title}|${entry.artist}`.toLowerCase();
    const song = songs.get(key) || { title: entry.title, artist: entry.artist, count: 0, last: 0 };
    song.count++;
    song.last = Math.max(song.last, entry.time || 0);
    songs.set(key, song);
  }
  return [...songs.values()].sort((a, b) => b.count - a.count || b.last - a.last).slice(0, limit)
    .map(({ title, artist, count }) => ({ title, artist, count }));
}

module.exports = { mostPlayed };
