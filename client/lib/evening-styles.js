// The styles of the evening: which artists and playlists belong to each. No network or disk, so easy to test.
const MOODS = ['wave', 'pulse', 'spark', 'mist', 'block'];
const TONES = ['soft', 'hard'];
const MAX_ARTISTS = 40;
const MAX_PLAYLISTS = 20;
const PLAYLIST_ID = /^[A-Za-z0-9]{22}$/;

// A tone tells which way "rustiger" and "harder" go; an artist without one fits both.
const artists = (soft, hard, rest = []) => [
  ...soft.map((name) => ({ name, tone: 'soft' })),
  ...hard.map((name) => ({ name, tone: 'hard' })),
  ...rest.map((name) => ({ name, tone: '' }))
];

const DEFAULTS = [
  {
    id: 'rock', name: 'rock', mood: 'spark',
    artists: artists(['Foo Fighters', 'Royal Blood', 'Pearl Jam', 'Red Hot Chili Peppers', 'Queens of the Stone Age'],
      ['Slipknot', 'Pantera', 'System of a Down', 'Metallica', 'Rage Against the Machine'],
      ['The Offspring', 'Nirvana', 'Linkin Park', 'Green Day'])
  },
  {
    id: 'nederhop', name: 'nederhop', mood: 'block',
    artists: artists(['Typhoon', 'Postmen', 'Brainpower', 'The Opposites'], ['Kempi', 'Hef', 'Appa'],
      ['Opgezwolle', 'Sticks', 'Fresku', 'Lange Frans'])
  },
  {
    id: 'dnb', name: 'drum and bass / dubstep', mood: 'pulse',
    artists: artists(['Netsky', 'Camo & Krooked', 'Wilkinson', 'Dimension'], ['Noisia', 'Black Sun Empire', 'Skrillex', 'Andy C'],
      ['Chase & Status', 'Pendulum', 'Sub Focus', 'Flux Pavilion'])
  },
  {
    id: 'bigbeat', name: 'big beat', mood: 'pulse',
    artists: artists(['Fatboy Slim', 'Propellerheads'], ['The Prodigy', 'Overseer', 'Junkie XL'],
      ['The Chemical Brothers', 'The Crystal Method', 'Justice'])
  }
];

const text = (value, max) => String(value ?? '').trim().slice(0, max);

function normalizeArtists(list) {
  const seen = new Set();
  const result = [];
  for (const entry of Array.isArray(list) ? list : []) {
    const name = text(entry?.name, 80);
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    result.push({ name, tone: TONES.includes(entry.tone) ? entry.tone : '' });
  }
  return result.slice(0, MAX_ARTISTS);
}

function normalizePlaylists(list) {
  const result = [];
  for (const entry of Array.isArray(list) ? list : []) {
    if (!PLAYLIST_ID.test(entry?.id) || result.some((other) => other.id === entry.id)) continue;
    result.push({ id: entry.id, name: text(entry.name, 100), count: Math.max(0, Math.floor(entry.count) || 0) });
  }
  return result.slice(0, MAX_PLAYLISTS);
}

// What is saved, on top of the built-in styles.
function normalizeStyles(saved) {
  const styles = DEFAULTS.map((base) => {
    const own = saved?.styles?.find?.((style) => style?.id === base.id) || {};
    return {
      id: base.id,
      name: base.name,
      mood: MOODS.includes(own.mood) ? own.mood : base.mood,
      perArtist: [1, 2, 3, 4, 5].includes(own.perArtist) ? own.perArtist : 3,
      artists: own.artists ? normalizeArtists(own.artists) : base.artists.map((artist) => ({ ...artist })),
      playlists: normalizePlaylists(own.playlists)
    };
  });
  const active = styles.some((style) => style.id === saved?.active) ? saved.active : '';
  return { active, tone: active && TONES.includes(saved?.tone) ? saved.tone : '', styles };
}

// The artists to pick from, seen the chosen way.
const artistsFor = (style, tone) => style.artists.filter((artist) => !tone || !artist.tone || artist.tone === tone).map((artist) => artist.name);

// A playlist belongs to one style at most.
function linkPlaylist(state, playlist, styleId) {
  const styles = state.styles.map((style) => {
    const playlists = style.playlists.filter((other) => other.id !== playlist?.id);
    return { ...style, playlists: style.id === styleId ? [...playlists, playlist] : playlists };
  });
  return normalizeStyles({ ...state, styles });
}

module.exports = { normalizeStyles, artistsFor, linkPlaylist, MOODS, TONES };
