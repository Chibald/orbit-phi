// What guests may put on the TV (a website or a few photos) and who may not. Kept in memory only.
const crypto = require('node:crypto');

const MAX_PHOTOS = 10;
const MAX_PHOTO_BYTES = 600 * 1024;
const SITE_WAIT_MS = 2 * 60 * 1000;
const PHOTOS_EXPIRE_MS = 10 * 60 * 1000; // counted from the last time somebody did something with them
const MAX_KNOWN_SHARERS = 300;

// A phone sends a photo as base64; only a real JPEG of a modest size is kept.
function parsePhoto(data) {
  if (typeof data !== 'string' || data.length > MAX_PHOTO_BYTES * 1.4) return null;
  const base64 = data.replace(/^data:image\/jpeg;base64,/, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return null;
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.length > MAX_PHOTO_BYTES || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return null;
  return `data:image/jpeg;base64,${base64}`;
}

// A guest is { id, name, voter }; `voter` identifies the phone, so joining again changes nothing.
function createShare({ now = Date.now } = {}) {
  let isEnabled = true;
  const sharers = new Map(); // voter -> { id, name, isBlocked, siteAt }
  let shown = null; // { kind: 'site' | 'photos', voter, url, photos, index, at }

  function sharer(guest) {
    let entry = sharers.get(guest.voter);
    if (!entry) {
      entry = { id: crypto.randomBytes(9).toString('base64url'), name: guest.name, isBlocked: false, siteAt: -Infinity };
      sharers.set(guest.voter, entry);
      if (sharers.size > MAX_KNOWN_SHARERS) sharers.delete(sharers.keys().next().value);
    }
    entry.name = guest.name;
    return entry;
  }

  function expire() {
    if (shown?.kind === 'photos' && now() - shown.at > PHOTOS_EXPIRE_MS) shown = null;
  }

  // '' when this guest may share now, else 'off', 'blocked' or 'wait'. The host may always.
  function refusal(guest, kind, isHost = false) {
    if (isHost) return '';
    if (!isEnabled) return 'off';
    const entry = sharers.get(guest.voter);
    if (entry?.isBlocked) return 'blocked';
    if (kind === 'site' && entry && now() - entry.siteAt < SITE_WAIT_MS) return 'wait';
    return '';
  }

  const isOwn = (guest, isHost) => Boolean(shown) && (isHost || shown.voter === guest.voter);

  return {
    refusal,
    // The newest one wins.
    site(guest, url, isHost = false) {
      const reason = refusal(guest, 'site', isHost);
      if (reason) return reason;
      sharer(guest).siteAt = now();
      shown = { kind: 'site', voter: guest.voter, url, at: now() };
      return '';
    },
    // Photos come one at a time; the first one of a new set replaces what was there.
    addPhoto(guest, photo, { isFirst = false, isHost = false } = {}) {
      expire();
      const reason = refusal(guest, 'photos', isHost);
      if (reason) return reason;
      if (isFirst || shown?.kind !== 'photos' || shown.voter !== guest.voter) {
        if (!isFirst) return 'gone'; // somebody else took over while this set was still on its way
        sharer(guest);
        shown = { kind: 'photos', voter: guest.voter, photos: [], index: 0, at: now() };
      }
      if (shown.photos.length >= MAX_PHOTOS) return 'full';
      shown.photos.push(photo);
      shown.at = now();
      return '';
    },
    show(guest, index, isHost = false) {
      expire();
      if (shown?.kind !== 'photos' || !isOwn(guest, isHost)) return false;
      if (!Number.isInteger(index) || index < 0 || index >= shown.photos.length) return false;
      shown.index = index;
      shown.at = now();
      return true;
    },
    done(guest, isHost = false) {
      if (!isOwn(guest, isHost)) return false;
      shown = null;
      return true;
    },
    // The TV closed it itself.
    clear() { shown = null; },
    setEnabled(value) {
      isEnabled = Boolean(value);
      if (!isEnabled) shown = null;
    },
    block(id, isBlocked) {
      for (const [voter, entry] of sharers) {
        if (entry.id !== id) continue;
        entry.isBlocked = Boolean(isBlocked);
        if (entry.isBlocked && shown?.voter === voter) shown = null;
        return true;
      }
      return false;
    },
    // What is on the TV now, for the TV itself.
    current() {
      expire();
      if (!shown) return null;
      const by = sharers.get(shown.voter)?.name || '';
      return shown.kind === 'site' ? { kind: 'site', by, url: shown.url, at: shown.at } : { kind: 'photos', by, photos: shown.photos, index: shown.index };
    },
    // What one phone needs to know.
    stateFor(guest, isHost) {
      expire();
      const mine = Boolean(shown) && shown.voter === guest.voter;
      return {
        allowed: isHost || (isEnabled && !sharers.get(guest.voter)?.isBlocked),
        shown: shown && { kind: shown.kind, mine, by: sharers.get(shown.voter)?.name || '', count: shown.photos?.length || 0, index: shown.index || 0 },
        ...(isHost && { enabled: isEnabled, sharers: [...sharers.values()].map(({ id, name, isBlocked }) => ({ id, name, blocked: isBlocked })) })
      };
    }
  };
}

module.exports = { createShare, parsePhoto, MAX_PHOTOS, MAX_PHOTO_BYTES };
