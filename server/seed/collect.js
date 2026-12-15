// Collects the songs orbit saw and fetches the source texts for them. Can be stopped and run again.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { artistKey, trackKey } from '../src/facts.js';
import { fetchJson, findArtist, findTrack } from '../src/sources.js';

const DATA = new URL('./data/', import.meta.url).pathname;
const SOURCES = path.join(DATA, 'sources');
const HISTORY = process.env.ORBIT_DATA || path.join(os.homedir(), 'Library/Application Support/orbit');
const slug = (key) => key.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 90);

const tracks = new Map();
for (const file of fs.readdirSync(HISTORY).filter((name) => /^history-[\d-]+\.json$/.test(name))) {
  for (const entry of JSON.parse(fs.readFileSync(path.join(HISTORY, file), 'utf8'))) {
    // Requests are listed under the guest's name, not the artist.
    if (!entry.artist || entry.artist.startsWith('aangevraagd door')) continue;
    tracks.set(trackKey(entry.artist, entry.title), { artist: entry.artist.split(',')[0].trim(), title: entry.title });
  }
}
const artists = new Map([...tracks.values()].map((track) => [artistKey(track.artist), track.artist]));

// Gently: one request at a time.
let last = 0;
const get = async (url) => {
  for (let attempt = 1; ; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, last + 1500 - Date.now())));
    last = Date.now();
    try {
      return await fetchJson(url);
    } catch (error) {
      // A busy server: wait longer and ask again.
      if (![429, 503].includes(error.status) || attempt === 6) throw error;
      last = Date.now() + Math.max(attempt * 5000, (error.retryAfter || 0) * 1000);
    }
  }
};

fs.mkdirSync(SOURCES, { recursive: true });
let written = 0, empty = 0, failed = 0;
async function save(name, make) {
  const file = path.join(SOURCES, name);
  const none = path.join(DATA, 'none', name);
  if (fs.existsSync(file) || fs.existsSync(none)) return;
  try {
    const found = await make();
    if (found?.texts?.length) {
      fs.writeFileSync(file, JSON.stringify(found, null, 1));
      written++;
    } else {
      fs.mkdirSync(path.dirname(none), { recursive: true });
      fs.writeFileSync(none, JSON.stringify(found || null));
      empty++;
    }
  } catch (error) {
    failed++;
    console.error(name, error.message);
  }
}

console.log(`${artists.size} artists, ${tracks.size} songs`);
for (const [key, artist] of artists) {
  await save(`artist-${slug(key)}.json`, async () => {
    const found = await findArtist(artist, 'nl', get);
    return found && { level: 'band', artist, key, lang: 'nl', ...found };
  });
}
console.log(`artists done: ${written} with text, ${empty} without, ${failed} failed`);
for (const [key, track] of tracks) {
  await save(`track-${slug(key)}.json`, async () => {
    const found = await findTrack(track.artist, track.title, 'nl', get);
    return found && { level: 'track', artist: track.artist, title: track.title, key, lang: 'nl', ...found };
  });
}
console.log(`klaar: ${written} with text, ${empty} without, ${failed} failed`);
