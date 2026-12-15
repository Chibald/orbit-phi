// What was played tonight, as the wachtlijst screen shows it, and finding such a song again.
(function (root) {
  const REQUESTED = /^aangevraagd door /; // a queued YouTube video has no artist of its own

  const plain = (text) => String(text ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

  // Newest first; a song that was logged twice in a row (the app started again) counts once.
  function collapsePlayed(entries) {
    const same = (a, b) => plain(a.title) === plain(b.title) && plain(a.artist) === plain(b.artist);
    return [...entries].reverse().filter((entry, index, list) => index === 0 || !same(entry, list[index - 1]));
  }

  // The search result that is this song, or null. A YouTube result names the artist in its title or channel.
  function matchPlayed(entry, songs) {
    const title = plain(entry.title);
    const artist = REQUESTED.test(entry.artist) ? '' : plain(entry.artist);
    if (!title) return null;
    const about = (song) => ` ${plain(song.title)} ${plain(song.channel)} `;
    return songs.find((song) => plain(song.title) === title && (!artist || plain(song.channel) === artist))
      || songs.find((song) => about(song).includes(` ${title} `) && (!artist || about(song).includes(` ${artist} `)))
      || null;
  }

  const api = { collapsePlayed, matchPlayed };
  if (typeof module !== 'undefined') module.exports = api;
  else root.played = api;
})(this);
