// Asks the shared server for the facts about a song and keeps a copy, so a party goes on without internet.
// Where the server is and the access code are in facts-server.json in orbit's own folder.
const fs = require('node:fs');
const path = require('node:path');
const { redirectLink } = require('./join-link');

const TIMEOUT_MS = 30000; // the server may still have to write them
const CACHE_LIMIT = 1000;

function createFactsClient({ folder, fetch = globalThis.fetch }) {
  const configFile = path.join(folder, 'facts-server.json');
  const cacheFile = path.join(folder, 'facts-cache.json');
  const asked = new Map(); // one request per song and run
  let cache;
  let redirectCheck = { time: 0, works: false };

  const readJson = (file, fallback) => {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
  };
  const config = () => {
    const { url, code } = readJson(configFile, {});
    return /^https:\/\/|^http:\/\/127\.0\.0\.1[:/]/.test(url || '') && code ? { url: url.replace(/\/$/, ''), code } : null;
  };
  const stored = () => (cache ||= readJson(cacheFile, {}));
  const write = () => {
    const keys = Object.keys(stored());
    for (const key of keys.slice(0, Math.max(0, keys.length - CACHE_LIMIT))) delete cache[key];
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(cacheFile, JSON.stringify(cache));
  };

  const call = async (route, options = {}) => {
    const server = config();
    if (!server) return null;
    const response = await fetch(server.url + route, { ...options, headers: { Authorization: `Bearer ${server.code}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    return response.ok ? response.json() : null;
  };

  async function load(key, artist, title, lang) {
    try {
      const answer = await call(`/facts?${new URLSearchParams({ artist, title, lang })}`);
      if (answer && (answer.bio || answer.facts?.length)) {
        delete stored()[key];
        stored()[key] = answer;
        write();
        return answer;
      }
    } catch (error) {
      console.error('orbit: facts are not available:', error.message);
    }
    return stored()[key] || null;
  }

  const originOf = (url) => { try { return new URL(url).origin; } catch { return ''; } };
  const isServerUrl = (url) => /^https:\/\/[^\s/]+|^http:\/\/127\.0\.0\.1[:/]/.test(url);

  return {
    // What is set up; the code itself never leaves this module.
    settings() {
      const { url, code } = readJson(configFile, {});
      return { url: url || '', hasCode: Boolean(code) };
    },
    // An empty code keeps the one that is there, but only for the same server: a code never goes to another address.
    // 'ok', 'invalid' (the address cannot be right) or 'code' (a new address needs its own code).
    configure({ url, code } = {}) {
      const old = readJson(configFile, {});
      const next = { url: String(url ?? '').trim().slice(0, 200).replace(/\/$/, ''), code: String(code ?? '').trim().slice(0, 200) };
      if (!isServerUrl(next.url)) return 'invalid';
      if (!next.code) {
        if (!old.code || originOf(old.url) !== originOf(next.url)) return 'code';
        next.code = old.code;
      }
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(configFile, JSON.stringify(next, null, 2));
      asked.clear();
      redirectCheck = { time: 0, works: false };
      return 'ok';
    },
    // The link for the QR code of "meedoen": through the server when that does its part, otherwise the address itself.
    // The server may be an older version that has no /go yet, so that is tried first.
    async joinLink(lanUrl) {
      const server = config();
      const link = server ? redirectLink(server.url, lanUrl) : lanUrl;
      if (link === lanUrl) return lanUrl;
      if (!(Date.now() - redirectCheck.time < 300000)) {
        try {
          const response = await fetch(`${server.url}/go?to=192.168.1.2:8898`, { redirect: 'manual', signal: AbortSignal.timeout(4000) });
          redirectCheck = { time: Date.now(), works: response.status === 302 || response.type === 'opaqueredirect' };
        } catch {
          redirectCheck = { time: Date.now(), works: false };
        }
      }
      return redirectCheck.works ? link : lanUrl;
    },
    // 'ok', 'none' (nothing set up), 'refused' (wrong code) or 'unreachable'.
    async check() {
      try {
        const server = config();
        if (!server) return 'none';
        const response = await fetch(`${server.url}/search?q=a`, { headers: { Authorization: `Bearer ${server.code}` }, signal: AbortSignal.timeout(8000) });
        if (response.status === 401 || response.status === 403) return 'refused';
        return response.ok ? 'ok' : 'unreachable';
      } catch {
        return 'unreachable';
      }
    },
    async search(query, lang = 'nl') {
      try {
        return await call(`/search?${new URLSearchParams({ q: String(query || '').slice(0, 100), lang: String(lang).slice(0, 5) })}`);
      } catch (error) {
        console.error('orbit: the facts cannot be searched:', error.message);
        return null;
      }
    },
    get(artist, title, lang = 'nl') {
      const values = [String(artist || '').slice(0, 150), String(title || '').slice(0, 150), String(lang).slice(0, 5)];
      if (!values[0]) return Promise.resolve(null);
      const key = values.join('|').toLowerCase();
      if (!asked.has(key)) asked.set(key, load(key, ...values));
      return asked.get(key);
    },
    // A wrong fact: gone here and on the server.
    async hide(id) {
      const number = Number(id);
      if (!Number.isInteger(number)) return false;
      for (const entry of Object.values(stored())) entry.facts = entry.facts.filter((fact) => fact.id !== number);
      write();
      asked.clear();
      try {
        return Boolean(await call('/facts/hide', { method: 'POST', body: JSON.stringify({ id: number }) }));
      } catch {
        return false;
      }
    }
  };
}

module.exports = { createFactsClient };
