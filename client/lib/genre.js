// Looks up the genre of a track in the iTunes Search API and maps it to a visual mood.
const { normalize } = require('./clip-selection');

const SEARCH_URL = 'https://itunes.apple.com/search';
const TIMEOUT_MS = 5000;
const MAX_INPUT_LENGTH = 120;
const MAX_CACHE_SIZE = 200;
const MAX_CALLS_PER_MINUTE = 20;
// Whole words only ("trap" is not "rap"). The first hit wins: "Alternative Rap" is block, "Klassieke rock" is spark.
const MOOD_WORDS = [
  ['block', ['hip hop', 'hiphop', 'rap', 'r b', 'rnb', 'soul', 'reggae', 'dancehall']],
  ['pulse', ['dance', 'electronic', 'electronica', 'elektronisch', 'elektronische', 'house', 'techno']],
  ['spark', ['rock', 'hardrock', 'metal', 'punk', 'alternative', 'alternatief', 'alternatieve']],
  ['mist', ['jazz', 'classical', 'klassiek', 'klassieke', 'ambient', 'easy listening', 'singer songwriter', 'new age', 'soundtrack', 'soundtracks', 'filmmuziek']],
];

const cache = new Map();
let callTimes = [];

const clip = (text) => String(text || '').slice(0, MAX_INPUT_LENGTH);
// For "A feat. B" or "A & B" the first name counts; for "Song - Remastered 2011" only "Song".
const firstArtist = (artist) => clip(artist).split(/,|&|[\s([]+(?:feat|ft|featuring)\b\.?/i)[0].trim();
const shortTitle = (title) => clip(title).split(' - ')[0].replace(/[([].*?[)\]]/g, '').trim();

function moodForGenre(genre) {
  const words = ` ${normalize(genre)} `;
  const found = MOOD_WORDS.find(([, names]) => names.some((name) => words.includes(` ${name} `)));
  return found ? found[0] : 'wave';
}

// Stays under the API limit; a skipped lookup is simply tried again next time.
function takeCallSlot() {
  const now = Date.now();
  callTimes = callTimes.filter((time) => now - time < 60000);
  if (callTimes.length >= MAX_CALLS_PER_MINUTE) return false;
  callTimes.push(now);
  return true;
}

async function findGenre(track) {
  const unknown = { genre: null, mood: 'wave' };
  try {
    const artist = firstArtist(track.artist);
    const title = shortTitle(track.title);
    const wanted = normalize(artist);
    if (!wanted || !normalize(title)) return unknown;
    const key = `${wanted}|${normalize(title)}`;
    if (cache.has(key)) return { ...cache.get(key) };
    if (!takeCallSlot()) return unknown;
    const query = new URLSearchParams({ term: `${artist} ${title}`, entity: 'song', country: 'NL', limit: '5' });
    const response = await fetch(`${SEARCH_URL}?${query}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) return unknown;
    const { results } = await response.json();
    const match = results.find((result) => result.primaryGenreName && normalize(firstArtist(result.artistName)) === wanted);
    if (!match) return unknown;
    const found = { genre: match.primaryGenreName, mood: moodForGenre(match.primaryGenreName) };
    if (cache.size >= MAX_CACHE_SIZE) cache.delete(cache.keys().next().value);
    cache.set(key, found);
    return { ...found };
  } catch {
    return unknown;
  }
}

module.exports = { findGenre, moodForGenre };
