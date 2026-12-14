// How far a video clip is shifted against the Spotify track: clipPosition = spotifyPosition + offset.
// Tries synced lyrics against the video captions, then SponsorBlock, then a guess from the lengths.
const { createHash } = require('node:crypto');
const { normalize } = require('./clip-selection');

const TIMEOUT_MS = 8000;
const CACHE_LIMIT = 500;
// YouTube blocks a computer that asks for many captions: after a refusal we leave it alone for a while.
const CAPTION_PAUSE_MS = 30 * 60000;
const USER_AGENT = 'orbit/0.1';
const MAX_VERSION_DIFFERENCE = 3; // lyrics of another version have other timestamps
const MAX_CAPTION_TRACKS = 2;
const CLUSTER_SECONDS = 1.5;
const MIN_LINES = 4;
const SAME_LENGTH_SECONDS = 2;
// The clients whose caption addresses still answer; the web client returns empty files.
const CAPTION_CLIENTS = ['IOS', 'ANDROID_VR'];

// ---------- Synced lyrics ----------
const words = (text) => normalize(text).split(' ').filter(Boolean);

function parseLrc(text) {
  const lines = [];
  for (const row of String(text || '').split('\n')) {
    const stamps = [...row.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    const words_ = words(row.replace(/\[[^\]]*\]/g, ''));
    if (!words_.length) continue;
    for (const stamp of stamps) lines.push({ time: Number(stamp[1]) * 60 + Number(stamp[2]), words: words_ });
  }
  return lines.sort((a, b) => a.time - b.time);
}

// YouTube's json3 captions as a list of words with the moment each one is shown.
function parseCaptions(json) {
  const result = [];
  for (const event of json?.events || []) {
    const segments = (event.segs || []).map((segment) => ({
      at: segment.tOffsetMs || 0,
      // Descriptions such as [Music] or (applause) are not sung.
      words: words(String(segment.utf8 || '').replace(/\[[^\]]*\]|\([^)]*\)/g, ' '))
    })).filter((segment) => segment.words.length);
    const count = segments.reduce((sum, segment) => sum + segment.words.length, 0);
    if (!count) continue;
    // Automatic captions time every word; written ones only the whole caption, so spread the words over it.
    const isTimed = segments.some((segment) => segment.at > 0);
    let index = 0;
    for (const segment of segments) {
      for (const word of segment.words) {
        const at = isTimed ? segment.at : (Math.min(event.dDurationMs || 0, count * 600) * index) / count;
        result.push({ word, time: ((event.tStartMs || 0) + at) / 1000 });
        index += 1;
      }
    }
  }
  return result.sort((a, b) => a.time - b.time);
}

// Longest common subsequence; also tells where in the captions the first word of the line was found.
function matchLine(line, captions, start) {
  const window = captions.slice(start, start + line.length + 1);
  const table = Array.from({ length: line.length + 1 }, () => new Array(window.length + 1).fill(0));
  for (let i = line.length - 1; i >= 0; i--) {
    for (let j = window.length - 1; j >= 0; j--) {
      table[i][j] = line[i] === window[j].word ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  let i = 0, j = 0;
  while (i < line.length && j < window.length) {
    if (line[i] === window[j].word) return { count: table[0][0], lineIndex: i, time: window[j].time };
    if (table[i + 1][j] >= table[i][j + 1]) i += 1; else j += 1;
  }
  return { count: 0 };
}

// Every lyric line votes for the shifts at which it appears in the captions; the shift most
// different lines agree on wins. A repeated chorus alone therefore never decides.
function matchLyrics(lyrics, captions) {
  const lines = lyrics.filter((line) => line.words.length >= 3);
  const candidates = [];
  lines.forEach((line, index) => {
    const found = [];
    const wanted = new Set(line.words.slice(0, 2));
    for (let start = 0; start < captions.length; start++) {
      if (!wanted.has(captions[start].word)) continue;
      const match = matchLine(line.words, captions, start);
      // Only a match near the start of the line says when the line begins.
      if (match.count / line.words.length < 0.7 || match.lineIndex > 1) continue;
      const offset = match.time - match.lineIndex * 0.3 - line.time;
      if (!found.some((other) => Math.abs(other - offset) < 1)) found.push(offset);
    }
    for (const offset of found) candidates.push({ index, text: line.words.join(' '), offset });
  });

  const cluster = (center) => {
    const members = new Map();
    for (const candidate of candidates) {
      const distance = Math.abs(candidate.offset - center);
      if (distance <= CLUSTER_SECONDS && !(members.get(candidate.index)?.distance <= distance)) {
        members.set(candidate.index, { ...candidate, distance });
      }
    }
    const list = [...members.values()];
    const texts = new Set(list.map((member) => member.text)).size;
    return { center, list, texts, score: texts + 0.25 * (list.length - texts) };
  };
  const clusters = candidates.map((candidate) => cluster(candidate.offset)).sort((a, b) => b.score - a.score);
  const best = clusters[0];
  if (!best) return null;
  const second = clusters.find((other) => Math.abs(other.center - best.center) > 4)?.score || 0;
  const coverage = best.list.length / lines.length;
  if (best.texts < MIN_LINES || coverage < 0.2 || best.score < second * 1.3) return null;
  const offsets = best.list.map((member) => member.offset).sort((a, b) => a - b);
  return {
    offset: offsets[Math.floor(offsets.length / 2)],
    confidence: Math.min(0.95, 0.4 + 0.4 * coverage + 0.25 * (1 - second / best.score)),
    lines: best.list.length
  };
}

// The synced lyrics of the same version as the Spotify track.
function pickLyrics(results, duration) {
  if (!Array.isArray(results)) return [];
  const difference = (entry) => Math.abs(entry.duration - duration);
  return results
    .filter((entry) => entry?.syncedLyrics && (!duration || difference(entry) <= MAX_VERSION_DIFFERENCE))
    .sort((a, b) => (duration ? difference(a) - difference(b) : 0));
}

// ---------- SponsorBlock ----------
// `segments` are the parts of the video without music, as SponsorBlock returns them.
function sponsorOffset(segments, videoDuration, trackDuration) {
  const usable = (segments || [])
    .filter((item) => item.category === 'music_offtopic' && item.votes >= -1 && item.segment?.[1] > item.segment[0])
    // Segments made for an earlier upload of another length do not fit.
    .filter((item) => !item.videoDuration || !videoDuration || Math.abs(item.videoDuration - videoDuration) <= 3)
    .map((item) => item.segment)
    .sort((a, b) => a[0] - b[0]);
  if (!usable.length) return null;
  let before = 0, total = 0, end = 0;
  for (const [from, to] of usable) {
    const length = to - Math.max(from, end);
    if (length <= 0) continue;
    total += length;
    // Part of the intro: it follows right on the previous one, or starts early in the video.
    if (from <= end + 2 || from < videoDuration * 0.25) before += from <= 2 && !before ? to : length;
    end = to;
  }
  // Does what is left over have the length of the track?
  const left = trackDuration > 0 && videoDuration > 0 ? videoDuration - total - trackDuration : Infinity;
  const confidence = Math.abs(left) <= 3 ? 0.85 : Math.abs(left) <= 10 ? 0.65 : 0.4;
  return { offset: before, confidence };
}

// ---------- Guess from the lengths ----------
// Sampled clips: a little extra length is mostly silence or credits at the end, a lot of extra
// length is mostly an intro, but rarely all of it.
function guessOffset(videoDuration, trackDuration) {
  if (!(videoDuration > 0) || !(trackDuration > 0)) return null;
  const difference = videoDuration - trackDuration;
  if (Math.abs(difference) <= SAME_LENGTH_SECONDS) return { offset: 0, confidence: 0.7 };
  // Shorter than the track: a shortened edit, we cannot know what was cut.
  if (difference < 0) return { offset: 0, confidence: 0.2 };
  return { offset: 0, confidence: difference <= 15 ? 0.4 : 0.15 };
}

// ---------- Network ----------
function withTimeout(promise, ms = TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timed out')), ms);
    promise.finally(() => clearTimeout(timer)).then(resolve, reject);
  });
}

// Null when the server has nothing; throws when it could not be asked.
async function fetchJson(url) {
  const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (response.status === 404) return null;
  if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

let client;
async function captionTracks(videoId) {
  if (!client) {
    client = import('youtubei.js').then(({ Innertube, Log }) => {
      Log.setLevel(Log.Level.NONE);
      return Innertube.create();
    });
  }
  try {
    const youtube = await withTimeout(client);
    let failure;
    for (const name of CAPTION_CLIENTS) {
      try {
        const info = await withTimeout(youtube.getBasicInfo(videoId, { client: name }));
        if (info.playability_status?.status !== 'OK') throw new Error(`video is ${info.playability_status?.status}`);
        return (info.captions?.caption_tracks || []).map((track) => ({
          url: track.base_url, language: track.language_code, isAutomatic: track.kind === 'asr'
        }));
      } catch (error) {
        failure = error;
      }
    }
    throw failure;
  } catch (error) {
    client = null;
    throw error;
  }
}

async function fetchCaptions(url) {
  const address = new URL(url);
  address.searchParams.set('fmt', 'json3');
  return fetchJson(address.href);
}

// Automatic captions are in the sung language; written ones may be a translation.
function orderTracks(tracks) {
  const automatic = tracks.filter((track) => track.isAutomatic);
  const written = tracks.filter((track) => !track.isAutomatic);
  const original = automatic[0]?.language;
  const rank = (track) => (track.language === original ? 0 : track.language?.startsWith('en') ? 1 : 2);
  written.sort((a, b) => rank(a) - rank(b));
  return [...written.slice(0, MAX_CAPTION_TRACKS - Math.min(1, automatic.length)), ...automatic.slice(0, 1)];
}

function createEstimator(network = { fetchJson, captionTracks, fetchCaptions }, now = Date.now, { lyrics: useLyrics = true } = {}) {
  const cache = new Map();
  let captionsPausedUntil = 0;

  async function fromLyrics(track, video) {
    if (now() < captionsPausedUntil) throw new Error('captions are paused after a refusal');
    // Lyrics first: without them there is no reason to ask YouTube anything.
    const query = new URLSearchParams({
      artist_name: String(track.artist).split(/,| feat\.? | ft\.? /i)[0],
      track_name: String(track.title).split(' - ')[0]
    });
    const versions = pickLyrics(await network.fetchJson(`https://lrclib.net/api/search?${query}`), track.duration);
    if (!versions.length) return null;
    const tracks = orderTracks(await network.captionTracks(video.id));
    // Contributed timestamps are sometimes off: let a few versions have their say.
    const lyrics = versions.slice(0, 3).map((version) => parseLrc(version.syncedLyrics));
    let best = null;
    for (const captionTrack of tracks) {
      let captions;
      try {
        captions = parseCaptions(await network.fetchCaptions(captionTrack.url));
      } catch (error) {
        if (error.status === 429) captionsPausedUntil = now() + CAPTION_PAUSE_MS;
        throw error;
      }
      const found = lyrics.map((lines) => matchLyrics(lines, captions)).filter(Boolean);
      if (!found.length) continue;
      found.sort((a, b) => a.offset - b.offset);
      const middle = found[Math.floor((found.length - 1) / 2)];
      if (!best || middle.confidence > best.confidence) best = middle;
      if (best.confidence >= 0.7) break;
    }
    if (!best || best.offset < -30 || (video.duration && best.offset > video.duration - 30)) return null;
    return { offset: best.offset, confidence: best.confidence };
  }

  async function fromSponsorBlock(track, video) {
    // Only the first characters of a hash are sent, so the server does not learn which video it is.
    const prefix = createHash('sha256').update(video.id).digest('hex').slice(0, 4);
    const query = new URLSearchParams({ categories: '["music_offtopic"]' });
    const found = await network.fetchJson(`https://sponsor.ajay.app/api/skipSegments/${prefix}?${query}`);
    const segments = Array.isArray(found) ? found.find((entry) => entry.videoID === video.id)?.segments : null;
    return sponsorOffset(segments, video.duration, track.duration);
  }

  async function estimate(track, video) {
    let complete = true;
    const sources = [...(useLyrics ? [['lyrics', fromLyrics]] : []), ['sponsorblock', fromSponsorBlock]];
    for (const [source, find] of sources) {
      try {
        const found = await find(track, video);
        if (found) return { result: { offset: Math.round(found.offset * 10) / 10, source, confidence: Math.round(found.confidence * 100) / 100 }, complete };
      } catch (error) {
        complete = false;
        console.error(`orbit: ${source} shift failed:`, error.message);
      }
    }
    const guess = guessOffset(video.duration, track.duration);
    return { result: guess && { ...guess, source: 'estimate' }, complete };
  }

  return async function estimateOffset(track, video) {
    try {
      if (!video?.id || !track?.artist || !track?.title) return null;
      const key = `${track.artist}|${track.title}|${Math.round(track.duration || 0)}|${video.id}`.toLowerCase();
      if (!cache.has(key)) {
        const pending = estimate(track, video).then(({ result, complete }) => {
          if (!complete) cache.delete(key); // a source was unreachable: ask again next time
          return result;
        });
        cache.set(key, pending);
        if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
      }
      const result = await cache.get(key);
      return result && { ...result };
    } catch (error) {
      console.error('orbit: estimating the shift failed:', error.message);
      return null;
    }
  };
}

module.exports = {
  // Lyrics matching is off until it has worked on real captions: YouTube refuses bursts of caption requests.
  estimateOffset: createEstimator(undefined, undefined, { lyrics: process.env.ORBIT_LYRICS === '1' }), createEstimator,
  parseLrc, parseCaptions, matchLyrics, pickLyrics, sponsorOffset, guessOffset, orderTracks
};
