// Searches YouTube with youtubei.js (unofficial: may break when YouTube changes).
const { selectClips } = require('./clip-selection');

const TIMEOUT_MS = 15000;
const cache = new Map();
let client;

// A request that hangs would otherwise block every retry.
const withTimeout = (promise) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('timed out')), TIMEOUT_MS);
  promise.finally(() => clearTimeout(timer)).then(resolve, reject);
});

function connect() {
  if (!client) {
    client = import('youtubei.js').then(({ Innertube, Log }) => {
      Log.setLevel(Log.Level.NONE);
      return Innertube.create();
    });
  }
  return client;
}

async function request(query) {
  const result = await (await connect()).search(query, { type: 'video' });
  return [...result.videos].map((video) => ({
    id: video.video_id || video.id,
    title: video.title?.toString() || '',
    channel: video.author?.name || '',
    duration: video.duration?.seconds || 0
  }));
}

// After a failure the next search starts with a new client.
const search = (query) => withTimeout(request(query)).catch((error) => {
  client = null;
  throw error;
});

async function findClips(track) {
  const artist = String(track?.artist || '').slice(0, 100);
  const title = String(track?.title || '').slice(0, 150);
  if (!artist) return [];
  const key = `${artist}|${title}`.toLowerCase();
  if (cache.has(key)) return cache.get(key);
  try {
    // Search plainly and for the official video at once; one of the two may fail.
    const results = await Promise.allSettled([search(`${artist} ${title}`), search(`${artist} ${title} official video`)]);
    const failed = results.filter((result) => result.status === 'rejected');
    if (failed.length === results.length) throw failed[0].reason;
    let videos = results.flatMap((result) => result.value || []);
    let clips = selectClips({ ...track, artist, title }, videos);
    let complete = !failed.length; // use what we have, but search again next time
    if (clips.length < 4) {
      try {
        videos = videos.concat(await search(`${artist} official music video`));
        clips = selectClips({ ...track, artist, title }, videos);
      } catch (error) {
        console.error('YouTube search failed:', error.message);
        complete = false;
      }
    }
    // YouTube sometimes answers with an empty list: start over with a new client next time.
    if (!videos.length || !clips.length) client = null;
    console.log(`orbit: ${clips.length} clips (${videos.length} results) for ${artist} - ${title}`);
    // Nothing usable out of real results: show what came back, to see why.
    if (!clips.length && videos.length) console.log('orbit: rejected, for example', JSON.stringify(videos.slice(0, 3)));
    if (clips.length && complete) cache.set(key, clips);
    return clips;
  } catch (error) {
    console.error('YouTube search failed:', error.message);
    return [];
  }
}

// What YouTube says about one video, to judge whether it is the right clip. Null when it cannot be read.
async function describeVideo(id) {
  if (!/^[\w-]{11}$/.test(id)) return null;
  try {
    const info = (await withTimeout(connect().then((youtube) => youtube.getBasicInfo(id)))).basic_info;
    if (!info?.title) return null;
    return {
      channel: info.author || '',
      duration: info.duration || 0,
      views: info.view_count || 0,
      description: String(info.short_description || '').slice(0, 2000)
    };
  } catch (error) {
    console.error('YouTube video info failed:', error.message);
    return null;
  }
}

// The sheet of small frames YouTube shows while scrubbing through a video. Null when there is none.
async function findScrubSheet(id) {
  const info = await withTimeout(connect().then((youtube) => youtube.getBasicInfo(id)));
  const boards = info.storyboards?.boards || [];
  const board = boards.find((each) => each.thumbnail_width >= 70 && each.thumbnail_width <= 90) || boards[0];
  if (!board) return null;
  return { url: board.template_url.replace('$M', '0'), width: board.thumbnail_width, height: board.thumbnail_height, count: board.columns * board.rows };
}

// Videos disappear or stop allowing other sites to play them. Only a clear "no" from YouTube counts:
// without a connection we simply try to play it.
async function isAvailable(id, request = fetch) {
  if (!/^[\w-]{11}$/.test(id)) return false;
  const address = encodeURIComponent(`https://www.youtube.com/watch?v=${id}`);
  try {
    const response = await request(`https://www.youtube.com/oembed?format=json&url=${address}`, { signal: AbortSignal.timeout(2500) });
    return ![400, 401, 403, 404].includes(response.status);
  } catch {
    return true;
  }
}

module.exports = { findClips, describeVideo, findScrubSheet, isAvailable };
