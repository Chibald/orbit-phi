// Text search and single video details for guests (youtubei.js, unofficial).
const { isVideoId } = require('./links');

const TIMEOUT_MS = 15000;
let client;

// A request that hangs would otherwise keep the phone waiting forever.
const withTimeout = (promise) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('timed out')), TIMEOUT_MS);
  promise.finally(() => clearTimeout(timer)).then(resolve, reject);
});

function connect() {
  client ||= import('youtubei.js').then(({ Innertube, Log }) => {
    Log.setLevel(Log.Level.NONE);
    return Innertube.create();
  });
  return client;
}

// After a failure the next request starts with a new client.
const guarded = (work) => withTimeout(work()).catch((error) => {
  client = null;
  throw error;
});

const searchOnce = (text) => guarded(async () => {
  const result = await (await connect()).search(String(text).slice(0, 100), { type: 'video' });
  return [...result.videos].map((video) => ({
    id: video.video_id || video.id,
    title: video.title?.toString() || '',
    channel: video.author?.name || '',
    duration: video.duration?.seconds || 0
  }));
});

// A session that YouTube answers with empty lists stays that way: ask once more with a new one.
async function retryWhenEmpty(attempt, reset) {
  const found = await attempt();
  if (found.length) return found;
  reset();
  return attempt();
}

const search = (text) => retryWhenEmpty(() => searchOnce(text), () => { client = null; });

async function lookup(videoId) {
  if (!isVideoId(videoId)) return null;
  const info = await guarded(async () => (await connect()).getBasicInfo(videoId)).catch(() => null);
  const details = info?.basic_info;
  if (details?.title && details.duration && !details.is_live) return { id: videoId, title: details.title, duration: details.duration };
  // YouTube sometimes withholds the details of a single video; a search for its id still finds it.
  const found = (await search(videoId)).find((video) => video.id === videoId);
  return found?.duration ? { id: videoId, title: found.title, duration: found.duration } : null;
}

// Whether YouTube lets this video play outside its own site, from what it says about the video.
// A refusal because it takes us for a robot says nothing about the video.
function mayEmbed(status) {
  if (!status) return true;
  if (status.status === 'ERROR') return false; // removed or private
  if (status.status === 'OK') return status.embeddable !== false;
  return !/\bage\b|inappropriate/i.test(status.reason || '');
}

// True when in doubt: the player still skips a video it cannot show.
const playable = (videoId) => guarded(async () => mayEmbed((await (await connect()).getBasicInfo(videoId)).playability_status))
  .catch(() => true);

module.exports = { search, lookup, mayEmbed, playable, retryWhenEmpty };
