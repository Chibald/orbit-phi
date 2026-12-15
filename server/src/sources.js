// Finds what Wikipedia says about an artist and a song. The artist is looked up in Wikidata first,
// because a name like "Korn" or "Blur" also means other things.
import { artistKey, cleanTitle, normalizeName } from './facts.js';

const USER_AGENT = 'orbit/0.1';
const MAX_TEXT = 20000;
const SHORT_ARTICLE = 1500;

export async function fetchJson(url) {
  const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  if (!response.ok) {
    const retryAfter = Number(response.headers.get('retry-after')) || 0;
    throw Object.assign(new Error(`HTTP ${response.status} from ${new URL(url).host}`), { status: response.status, retryAfter });
  }
  return response.json();
}

const wiki = (lang, params) => `https://${lang}.wikipedia.org/w/api.php?${new URLSearchParams({ ...params, format: 'json', formatversion: '2' })}`;
const pageUrl = (lang, title) => `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;

async function extract(get, lang, title) {
  const body = await get(wiki(lang, { action: 'query', prop: 'extracts', explaintext: '1', redirects: '1', titles: title }));
  const page = body?.query?.pages?.[0];
  if (!page || page.missing || !page.extract) return null;
  return { lang, title: page.title, url: pageUrl(lang, page.title), text: page.extract.slice(0, MAX_TEXT) };
}

const wikidata = (params) => `https://www.wikidata.org/w/api.php?${new URLSearchParams({ ...params, format: 'json' })}`;

// Wikidata knows which of the things with this name is a musician: only those have a MusicBrainz id (P434).
export async function findArtist(name, lang = 'nl', get = fetchJson) {
  const wanted = artistKey(name);
  if (!wanted) return null;
  const hits = (await get(wikidata({ action: 'wbsearchentities', search: String(name).slice(0, 150), language: 'en', type: 'item', limit: '10' })))?.search || [];
  if (!hits.length) return null;
  const entities = (await get(wikidata({ action: 'wbgetentities', ids: hits.map((hit) => hit.id).join('|'), props: 'labels|aliases|sitelinks|claims', languages: 'en|nl' })))?.entities || {};
  const isNamed = (entity) => [...Object.values(entity.labels || {}), ...Object.values(entity.aliases || {}).flat()].some((each) => artistKey(each.value) === wanted);
  const entity = hits.map((hit) => entities[hit.id]).find((each) => each?.claims?.P434 && isNamed(each));
  if (!entity) return null;
  const inception = entity.claims.P571?.[0]?.mainsnak?.datavalue?.value?.time;
  const about = { name, year: Number(/^\+(\d{4})/.exec(inception || '')?.[1]) || null, texts: [] };
  for (const language of [...new Set([lang, 'en'])]) {
    const title = entity.sitelinks?.[`${language}wiki`]?.title;
    const page = title && await extract(get, language, title);
    if (page) about.texts.push(page);
    if (about.texts.some((each) => each.text.length >= SHORT_ARTICLE)) break;
  }
  return about;
}

// The paragraphs of an article that name the song. A title of one word must be written the same,
// or "Twijfel" would also match every "twijfel" in the text.
export function passagesAbout(text, song) {
  const escaped = song.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const named = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, /\s/.test(song) ? 'iu' : 'u');
  return String(text).split('\n').filter((paragraph) => named.test(paragraph) && paragraph.length > 80).join('\n');
}

// An article named after the song that also names the artist; without one, what the artist's article says about it.
export async function findTrack(artist, title, lang = 'nl', get = fetchJson) {
  const song = cleanTitle(title);
  const wanted = normalizeName(song);
  if (!wanted) return null;
  const performer = String(artist).split(',')[0].trim();
  const texts = [];
  for (const language of [...new Set([lang, 'en'])]) {
    const hits = (await get(wiki(language, { action: 'query', list: 'search', srsearch: `"${song.replace(/"/g, ' ')}" ${performer}`, srlimit: '5' })))?.query?.search || [];
    const hit = hits.find((each) => normalizeName(each.title.replace(/\s*\([^)]*\)$/, '')) === wanted);
    const page = hit && await extract(get, language, hit.title);
    if (page && ` ${normalizeName(page.text)} `.includes(` ${artistKey(performer)} `)) texts.push(page);
    if (texts.some((each) => each.text.length >= SHORT_ARTICLE)) break;
  }
  if (!texts.length) {
    const about = await findArtist(performer, lang, get);
    for (const page of about?.texts || []) {
      const passages = passagesAbout(page.text, song);
      if (passages) texts.push({ ...page, text: passages });
    }
  }
  return texts.length ? { name: song, texts } : null;
}
