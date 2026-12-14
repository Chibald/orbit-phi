// Recognises a video that only shows a still picture (or a slideshow) before it is played: first from the
// three preview frames of YouTube, then from the many small frames it makes for scrubbing through a video.
const MAX_SAME_DIFFERENCE = 1.5; // average difference per colour value (0-255) caused by compression noise
const TIMEOUT_MS = 3000;
// Scrubbing frames are smaller and noisier. Moving clips had at most 23% nearly equal neighbours,
// still pictures and slideshows at least 90%.
const MAX_NEAR_DIFFERENCE = 4;
const STILL_SHARE = 0.6;
const MAX_SCRUB_CHECKS = 8; // each one is a request to YouTube

function difference(first, second) {
  let total = 0;
  for (let i = 0; i < first.length; i++) total += Math.abs(first[i] - second[i]);
  return total / first.length;
}

// Two preview frames in a row that look the same, far apart in the video, mean a still picture.
// (The first and the third may match in a looping animation, which does move.)
const isStillPicture = (frames) => frames.slice(1).some((frame, i) =>
  frame.length === frames[i].length && difference(frames[i], frame) < MAX_SAME_DIFFERENCE);

function isStillSequence(frames) {
  const near = frames.slice(1).filter((frame, i) => difference(frames[i], frame) < MAX_NEAR_DIFFERENCE).length;
  return near / (frames.length - 1) > STILL_SHARE;
}

// decode turns the bytes of a preview picture into pixel values; scrubFrames gives those of one video.
function createStillCheck(decode, scrubFrames, fetchPicture = fetch) {
  const known = new Map();

  async function previewStill(id) {
    const frames = await Promise.all([1, 2, 3].map(async (number) => {
      const response = await fetchPicture(`https://i.ytimg.com/vi/${id}/${number}.jpg`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      return response.ok ? decode(Buffer.from(await response.arrayBuffer())) : null;
    })).catch(() => []);
    const found = frames.filter((frame) => frame?.length);
    return found.length >= 2 && isStillPicture(found);
  }

  async function scrubStill(id) {
    const frames = await scrubFrames(id).catch(() => []);
    if (frames.length < 10) return false; // unknown: the check on screen still looks
    known.set(id, isStillSequence(frames));
    return known.get(id);
  }

  // The ids, out of these and in order of preference, that must not be shown.
  return async (ids) => {
    const valid = (Array.isArray(ids) ? ids : []).filter((id) => /^[\w-]{11}$/.test(id)).slice(0, 15);
    const previews = await Promise.all(valid.map((id) => (known.has(id) ? known.get(id) : previewStill(id))));
    const still = valid.filter((id, i) => previews[i]);
    still.forEach((id) => known.set(id, true));
    const rest = valid.filter((id) => !still.includes(id));
    const unchecked = rest.filter((id) => !known.has(id));
    const scrubbed = await Promise.all(unchecked.slice(0, MAX_SCRUB_CHECKS).map(scrubStill));
    // Too far down the list to check: leave those out this time.
    return [...still, ...unchecked.filter((id, i) => i >= MAX_SCRUB_CHECKS || scrubbed[i])];
  };
}

module.exports = { createStillCheck, isStillPicture, isStillSequence };
