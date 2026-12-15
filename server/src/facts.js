// The shape of a fact, shared by the Worker and the seed scripts.
export const KINDS = {
  band: ['origin', 'name', 'members', 'side', 'dutch', 'awards', 'anecdote'],
  album: ['recording', 'title', 'success', 'hidden'],
  track: ['meaning', 'guests', 'charts', 'video', 'use', 'covers']
};
export const LANGUAGES = ['nl', 'en'];
export const MAX_FACT_LENGTH = 180;
export const MAX_BIO_LENGTH = 300;
const MAX_FACTS = 20;

export const normalizeName = (text) => String(text ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 150);

// "Song - 2011 Remaster" and "Song (feat. X)" are the same song as "Song".
export const cleanTitle = (title) => String(title ?? '')
  .replace(/\s+-\s+.*\b(remaster(ed)?|version|edit|mix|mono|stereo|live|from)\b.*$/i, '')
  .replace(/\s*[([](feat|ft|with|met)\b[^)\]]*[)\]]/gi, '')
  .trim();

export const artistKey = (artist) => normalizeName(String(artist ?? '').split(',')[0]);
export const trackKey = (artist, title) => `${artistKey(artist)}|${normalizeName(cleanTitle(title))}`;

const clean = (text) => String(text ?? '').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim();

// Facts that do not fit are dropped, never cut off halfway.
export function validFacts(list) {
  const seen = new Set();
  const result = [];
  for (const item of Array.isArray(list) ? list : []) {
    const text = clean(item?.text);
    if (!Object.hasOwn(KINDS, item?.level) || !KINDS[item.level].includes(item.kind)) continue;
    if (text.length < 20 || text.length > MAX_FACT_LENGTH || seen.has(text.toLowerCase())) continue;
    seen.add(text.toLowerCase());
    result.push({ level: item.level, kind: item.kind, text });
    if (result.length === MAX_FACTS) break;
  }
  return result;
}

export function validBio(text) {
  const bio = clean(text);
  return bio.length >= 20 && bio.length <= MAX_BIO_LENGTH ? bio : '';
}
