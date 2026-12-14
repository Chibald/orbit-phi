// What orbit learned per track and video: the shift, how it was found, and a thumb up or down.
const fs = require('node:fs');
const path = require('node:path');

// A later source only replaces the shift when it is at least as trustworthy.
const SOURCE_RANK = { estimate: 1, sponsorblock: 2, lyrics: 3, audio: 4, manual: 5 };
const RATINGS = ['up', 'down', ''];
// Points from how a clip was watched stay within these, so one evening cannot decide for ever.
const MIN_POINTS = -20;
const MAX_POINTS = 30;

module.exports = function createProfiles(folder) {
  const filePath = path.join(folder, 'profiles.json');
  let profiles;
  const load = () => {
    if (!profiles) {
      try { profiles = JSON.parse(fs.readFileSync(filePath, 'utf8')); } catch { profiles = {}; }
    }
    return profiles;
  };
  const save = () => {
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(`${filePath}.tmp`, JSON.stringify(load(), null, 2));
    fs.renameSync(`${filePath}.tmp`, filePath);
  };
  const clean = (text, length) => String(text || '').slice(0, length);

  function entry(trackKey, videoId, details = {}) {
    const track = (load()[clean(trackKey, 260)] ||= {});
    const video = (track[clean(videoId, 20)] ||= { offset: 0, source: '', confidence: 0, rating: '' });
    if (details.title) video.title = clean(details.title, 200);
    // Enough to play it again later without searching.
    if (details.duration > 0) video.duration = Number(details.duration);
    if (typeof details.match === 'boolean') video.match = details.match;
    if (Number.isFinite(details.score)) video.score = details.score;
    video.date = new Date().toISOString();
    return video;
  }

  return {
    forTrack: (trackKey) => ({ ...(load()[clean(trackKey, 260)] || {}) }),
    list: () => Object.entries(load()).flatMap(([trackKey, videos]) =>
      Object.entries(videos).map(([videoId, video]) => ({ trackKey, videoId, ...video }))),
    setOffset(trackKey, videoId, { offset, source, confidence = 1, ...details }) {
      if (!SOURCE_RANK[source] || !Number.isFinite(offset)) return false;
      const video = entry(trackKey, videoId, details);
      if (SOURCE_RANK[source] < (SOURCE_RANK[video.source] || 0)) return false;
      Object.assign(video, { offset, source, confidence });
      save();
      return true;
    },
    rate(trackKey, videoId, rating, details) {
      if (!RATINGS.includes(rating)) return;
      entry(trackKey, videoId, details).rating = rating;
      save();
    },
    addPoints(trackKey, videoId, points, details) {
      if (!Number.isFinite(points)) return 0;
      const video = entry(trackKey, videoId, details);
      video.points = Math.min(MAX_POINTS, Math.max(MIN_POINTS, (video.points || 0) + points));
      save();
      return video.points;
    },
    markGone(trackKey, videoId) {
      const video = load()[trackKey]?.[videoId];
      if (!video) return;
      video.gone = true;
      save();
    },
    remove(trackKey, videoId) {
      const track = load()[trackKey];
      if (!track) return;
      delete track[videoId];
      if (!Object.keys(track).length) delete load()[trackKey];
      save();
    }
  };
};
