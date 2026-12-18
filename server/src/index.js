// The shared orbit backend: stores facts in D1 and, with an API key, writes missing ones.
import { artistKey, LANGUAGES, normalizeName, trackKey, validBio, validFacts } from './facts.js';
import { writeFacts } from './generate.js';
import { findArtist, findTrack } from './sources.js';
import { goResponse } from './redirect.js';

const DAILY_LIMIT = 200; // subjects written per day, so a leaked code cannot empty the credit
const MAX_BODY = 200000;
// Songs for which nothing was found before this moment are looked up again: the search got better.
const SEARCH_IMPROVED = Date.parse('2026-12-14T23:30:00+01:00');

const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const text = (value, length = 150) => String(value ?? '').trim().slice(0, length);

async function isCode(given, expected) {
  if (!expected || !given) return false;
  const [a, b] = await Promise.all([given, expected].map(async (value) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))));
  return a.reduce((difference, byte, i) => difference | (byte ^ b[i]), 0) === 0;
}

async function save(db, { level, key, lang, artist, title = '', bio = '', sourceUrl = '', facts = [] }) {
  await db.batch([
    db.prepare('INSERT OR REPLACE INTO subjects (level, key, lang, artist, title, bio, source_url, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(level, key, lang, artist, title, validBio(bio), sourceUrl, Date.now()),
    // Facts somebody removed stay removed.
    db.prepare('DELETE FROM facts WHERE level = ? AND key = ? AND lang = ? AND hidden = 0').bind(level, key, lang),
    ...validFacts(facts).map((fact) => db.prepare('INSERT OR IGNORE INTO facts (level, key, lang, fact_level, kind, text) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(level, key, lang, fact.level, fact.kind, fact.text))
  ]);
}

async function load(db, level, key, lang) {
  const subject = await db.prepare('SELECT bio, source_url, updated FROM subjects WHERE level = ? AND key = ? AND lang = ?').bind(level, key, lang).first();
  if (!subject) return null;
  if (level === 'track' && !subject.source_url && subject.updated < SEARCH_IMPROVED) return null;
  const { results } = await db.prepare('SELECT id, fact_level, kind, text FROM facts WHERE level = ? AND key = ? AND lang = ? AND hidden = 0').bind(level, key, lang).all();
  return { bio: subject.bio, source: subject.source_url, facts: results.map((row) => ({ id: row.id, level: row.fact_level, kind: row.kind, text: row.text })) };
}

// What is stored about the artists and songs with these words; the newest when nothing is asked.
async function search(db, query, lang) {
  const { results } = await db.prepare('SELECT level, key, artist, title FROM subjects WHERE lang = ? AND key LIKE ? ORDER BY updated DESC LIMIT 20')
    .bind(lang, `%${normalizeName(query)}%`).all();
  const subjects = [];
  for (const { level, key, artist, title } of results) {
    const { bio, facts } = await load(db, level, key, lang);
    subjects.push({ level, artist, title, bio, facts });
  }
  return json({ subjects });
}

async function allowed(db) {
  const day = new Date().toISOString().slice(0, 10);
  const row = await db.prepare('INSERT INTO usage (day, written) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET written = written + 1 RETURNING written').bind(day).first();
  return row.written <= DAILY_LIMIT;
}

// Looks up the sources and writes the facts of one artist or song, once.
async function create(env, level, key, lang, artist, title) {
  if (!env.ANTHROPIC_API_KEY || !await allowed(env.DB)) return null;
  const found = level === 'band' ? await findArtist(artist, lang) : await findTrack(artist, title, lang);
  const subject = { level, key, lang, artist, title };
  if (!found?.texts.length) {
    await save(env.DB, subject); // remember that there is nothing
    return load(env.DB, level, key, lang);
  }
  const written = await writeFacts(env.ANTHROPIC_API_KEY, { ...subject, texts: found.texts });
  await save(env.DB, { ...subject, sourceUrl: found.texts[0].url, ...written });
  return load(env.DB, level, key, lang);
}

async function factsFor(env, url) {
  const artist = text(url.searchParams.get('artist'));
  const title = text(url.searchParams.get('title'));
  const lang = url.searchParams.get('lang') || 'nl';
  if (!artistKey(artist) || !LANGUAGES.includes(lang)) return json({ error: 'bad request' }, 400);
  const wanted = [['band', artistKey(artist), '']];
  if (title) wanted.push(['track', trackKey(artist, title), title]);
  const answer = { bio: '', sources: [], facts: [] };
  for (const [level, key, name] of wanted) {
    let found = await load(env.DB, level, key, lang);
    if (!found) {
      try {
        found = await create(env, level, key, lang, artist, name);
      } catch (error) {
        console.error('writing facts failed:', error.message);
      }
    }
    if (!found) continue;
    answer.bio ||= found.bio;
    if (found.source) answer.sources.push(found.source);
    // What the artist's article says about some other song or album is a fact about the band here.
    answer.facts.push(...(level === 'band' ? found.facts.map((fact) => ({ ...fact, level: 'band' })) : found.facts));
  }
  return json(answer);
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      // The only open address: it needs no code, because a guest's phone has none, and it only leads to the local network.
      if (request.method === 'GET' && url.pathname === '/go') return goResponse(url);
      const given = (request.headers.get('authorization') || '').replace(/^Bearer /, '');
      const isAdmin = await isCode(given, env.ADMIN_CODE);
      if (!isAdmin && !await isCode(given, env.ORBIT_CODE)) return json({ error: 'not allowed' }, 401);
      if (request.method === 'GET' && url.pathname === '/facts') return await factsFor(env, url);
      if (request.method === 'GET' && url.pathname === '/search') return await search(env.DB, text(url.searchParams.get('q'), 100), url.searchParams.get('lang') || 'nl');
      if (request.method !== 'POST') return json({ error: 'not found' }, 404);
      const raw = await request.text();
      if (raw.length > MAX_BODY) return json({ error: 'too large' }, 413);
      const body = JSON.parse(raw);
      if (url.pathname === '/facts/hide') {
        await env.DB.prepare('UPDATE facts SET hidden = 1 WHERE id = ?').bind(Number(body.id) || 0).run();
        return json({ ok: true });
      }
      if (url.pathname === '/admin/seed' && isAdmin) {
        let saved = 0;
        for (const item of (Array.isArray(body.subjects) ? body.subjects : []).slice(0, 25)) {
          const lang = LANGUAGES.includes(item.lang) ? item.lang : 'nl';
          const artist = text(item.artist), title = item.level === 'track' ? text(item.title) : '';
          if (!['band', 'track'].includes(item.level) || !artistKey(artist) || (item.level === 'track' && !title)) continue;
          const key = item.level === 'band' ? artistKey(artist) : trackKey(artist, title);
          await save(env.DB, { level: item.level, key, lang, artist, title, bio: item.bio, sourceUrl: text(item.sourceUrl, 400), facts: item.facts });
          saved++;
        }
        return json({ saved });
      }
      return json({ error: 'not found' }, 404);
    } catch (error) {
      console.error('request failed:', error.message);
      return json({ error: 'server error' }, 500);
    }
  }
};
