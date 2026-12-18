// The games orbit can open. Three are known by name and address; an address can be changed on this PC,
// and any other game is kept there too.
const fs = require('node:fs');
const path = require('node:path');

const BUILT_IN = [
  { id: 'kurve-phi', name: 'Kurve Phi', url: 'https://kurve-phi.ar-c9c.workers.dev/' },
  { id: 'deadbeat-rally', name: 'Deadbeat Rally', url: 'https://deadbeat-rally.ar-c9c.workers.dev/' },
  { id: 'conquest-phi', name: 'Conquest Phi', url: 'https://conquest-phi.ar-c9c.workers.dev/' }
];
const MAX_CUSTOM = 12;

// Only a plain web address is accepted: no other kind of link and no name or password in it.
function cleanUrl(value) {
  if (typeof value !== 'string') return '';
  try {
    const url = new URL(value.trim());
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || !url.hostname) return '';
    return url.href.slice(0, 300);
  } catch {
    return '';
  }
}

const cleanName = (value) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, 40) : '');

// saved: { urls: { [id]: address }, custom: [{ id, name, url }] } as stored. Every game says if it can be removed.
function normalizeGames(saved) {
  // An address that was set on this PC wins; without one the game keeps its own.
  const built = BUILT_IN.map((game) => ({ ...game, url: cleanUrl(saved?.urls?.[game.id]) || game.url, custom: false }));
  const seen = new Set(BUILT_IN.map((game) => game.id));
  const custom = [];
  for (const game of Array.isArray(saved?.custom) ? saved.custom : []) {
    const name = cleanName(game?.name);
    if (!name || typeof game.id !== 'string' || !/^custom-[a-z0-9-]{1,40}$/.test(game.id) || seen.has(game.id) || custom.length >= MAX_CUSTOM) continue;
    seen.add(game.id);
    custom.push({ id: game.id, name, url: cleanUrl(game.url), custom: true });
  }
  return [...built, ...custom];
}

// A game may move around on its own site, but not leave it.
const isSameSite = (from, to) => {
  try { return new URL(from).origin === new URL(to).origin; } catch { return false; }
};

function createGames(folder) {
  const file = path.join(folder, 'games.json');
  const read = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; } };
  const write = (saved) => {
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(saved, null, 2));
  };
  const list = () => normalizeGames(read());
  // What is stored: the addresses of the known games and the games that were added.
  const stored = () => {
    const games = list();
    return { urls: Object.fromEntries(games.filter((game) => !game.custom).map((game) => [game.id, game.url])), custom: games.filter((game) => game.custom).map(({ id, name, url }) => ({ id, name, url })) };
  };
  return {
    list,
    urlOf: (id) => list().find((game) => game.id === id)?.url || '',
    // Returns the new list, or null when the game is unknown or the address is not usable (an empty one clears it).
    setUrl(id, value) {
      if (typeof value !== 'string') return null;
      const url = value.trim() ? cleanUrl(value) : '';
      if (value.trim() && !url) return null;
      const saved = stored();
      if (BUILT_IN.some((game) => game.id === id)) saved.urls[id] = url;
      else if (saved.custom.some((game) => game.id === id)) saved.custom = saved.custom.map((game) => (game.id === id ? { ...game, url } : game));
      else return null;
      write(saved);
      return list();
    },
    // A new game needs a name and a usable address.
    add(name, value) {
      const clean = cleanName(name);
      const url = cleanUrl(value);
      const saved = stored();
      if (!clean || !url || saved.custom.length >= MAX_CUSTOM) return null;
      const base = `custom-${clean.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'spel'}`;
      let id = base;
      for (let n = 2; list().some((game) => game.id === id); n++) id = `${base}-${n}`;
      write({ ...saved, custom: [...saved.custom, { id, name: clean, url }] });
      return list();
    },
    remove(id) {
      const saved = stored();
      if (!saved.custom.some((game) => game.id === id)) return null;
      write({ ...saved, custom: saved.custom.filter((game) => game.id !== id) });
      return list();
    }
  };
}

module.exports = {
  BUILT_IN, cleanUrl, normalizeGames, isSameSite, createGames };
