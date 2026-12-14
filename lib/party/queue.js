// The songs guests asked for: votes, limits and the order. No network or DOM, so easy to test.
const crypto = require('node:crypto');

const MAX_PENDING_PER_GUEST = 2;
const MAX_QUEUE_LENGTH = 100;

// `voter` identifies the phone: joining again under a new name gives no extra votes or songs.
function createQueue({ maxPending = MAX_PENDING_PER_GUEST, maxLength = MAX_QUEUE_LENGTH } = {}) {
  let items = [];
  let added = 0;

  const ordered = () => [...items].sort((a, b) => b.boost - a.boost || b.votes.size - a.votes.size || a.order - b.order);
  const pending = ({ id, voter }) => items.filter((item) => item.guest.id === id || item.voter === voter).length;
  const toPublic = (item) => ({
    id: item.id, videoId: item.videoId, title: item.title, channel: item.channel, duration: item.duration,
    by: item.guest.name, votes: item.votes.size,
    // A Spotify request has no video of its own: Spotify plays it, with a clip like any other song.
    ...(item.uri && { uri: item.uri, cover: item.cover })
  });

  // Why this guest cannot add this video now, or '' when it is allowed.
  function refusal(guest, videoId) {
    if (items.some((item) => item.videoId === videoId)) return 'duplicate';
    if (pending(guest) >= maxPending) return 'limit';
    if (items.length >= maxLength) return 'full';
    return '';
  }

  return {
    maxPending,
    pending,
    refusal,
    add(guest, video) {
      const reason = refusal(guest, video.id);
      if (reason) return reason;
      items.push({
        id: crypto.randomBytes(9).toString('base64url'), videoId: video.id, title: video.title,
        channel: video.channel || '', duration: video.duration, guest, voter: guest.voter, votes: new Set(), order: added++, boost: 0,
        ...(video.uri && { uri: video.uri, cover: video.cover || '' })
      });
      return '';
    },
    // Voting again takes the vote back.
    vote(guest, itemId) {
      const item = items.find((entry) => entry.id === itemId);
      if (!item) return false;
      if (!item.votes.delete(guest.voter)) item.votes.add(guest.voter);
      return true;
    },
    // The host moves a song to the front.
    bump(itemId) {
      const item = items.find((entry) => entry.id === itemId);
      if (!item) return false;
      item.boost = Math.max(...items.map((entry) => entry.boost)) + 1;
      return true;
    },
    remove(itemId) {
      const before = items.length;
      items = items.filter((item) => item.id !== itemId);
      return items.length < before;
    },
    takeNext() {
      const [next] = ordered();
      if (!next) return null;
      items = items.filter((item) => item !== next);
      return toPublic(next);
    },
    list: () => ordered().map(toPublic),
    listFor: (guest) => ordered().map((item) =>
      ({ ...toPublic(item), voted: item.votes.has(guest.voter), mine: item.guest.id === guest.id }))
  };
}

module.exports = { createQueue, MAX_PENDING_PER_GUEST };
