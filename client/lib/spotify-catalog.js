// What Spotify tells about tracks, artists and albums, in the shape orbit shows. No network, so easy to test.
const TRACK_URI = /^spotify:track:[A-Za-z0-9]{22}$/;
const CONTEXT_URI = /^spotify:(artist|album):[A-Za-z0-9]{22}$/;
const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;

// Spotify lists the largest image first; the second is enough for a card and the last for a row.
const card = (images) => images?.[1]?.url || images?.[0]?.url;

// A track as orbit shows it, or null when it is something else (a podcast, a broken answer).
function parseTrack(item) {
  const artist = item?.artists?.[0]?.name;
  if (item?.type !== 'track' || !TRACK_URI.test(item.uri) || !artist || !item.name) return null;
  const cover = item.album?.images?.at(-1)?.url;
  return { uri: item.uri, title: item.name, artist, duration: Math.round((item.duration_ms || 0) / 1000), ...(cover && { cover }) };
}

function parseArtist(item) {
  if (item?.type !== 'artist' || !SPOTIFY_ID.test(item.id) || !item.name) return null;
  const cover = card(item.images);
  return { id: item.id, uri: `spotify:artist:${item.id}`, name: item.name, ...(cover && { cover }) };
}

function parseAlbum(item) {
  if (item?.type !== 'album' || !SPOTIFY_ID.test(item.id) || !item.name) return null;
  const cover = card(item.images);
  return {
    id: item.id, uri: `spotify:album:${item.id}`, title: item.name, artist: item.artists?.[0]?.name || '',
    kind: item.album_type === 'single' ? 'single' : 'album', year: String(item.release_date || '').slice(0, 4), ...(cover && { cover })
  };
}

const plain = (text) => String(text).normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// The artist shown large above the results: only one whose name the search really is about.
function bestArtist(artists, query) {
  const wanted = plain(query);
  if (!wanted) return null;
  return artists.find((artist) => plain(artist.name) === wanted)
    || artists.find((artist) => wanted.length >= 3 && plain(artist.name).startsWith(wanted))
    || artists.find((artist) => plain(artist.name).length >= 3 && ` ${wanted} `.includes(` ${plain(artist.name)} `))
    || null;
}

module.exports = { parseTrack, parseArtist, parseAlbum, bestArtist, TRACK_URI, CONTEXT_URI, SPOTIFY_ID };
