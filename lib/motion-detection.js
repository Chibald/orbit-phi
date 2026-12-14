// Decides from a few small screenshots whether a video moves or only shows a still picture.
const MAX_STILL_DIFFERENCE = 1.5; // average difference per colour value (0-255) caused by compression noise

function difference(first, second) {
  let total = 0;
  for (let i = 0; i < first.length; i++) total += Math.abs(first[i] - second[i]);
  return total / first.length;
}

const hasChanged = (frames) => frames.some((frame, i) => i > 0 && difference(frames[i - 1], frame) > MAX_STILL_DIFFERENCE);

// controlFrames come from the visuals, which always move: if they did not, the screenshots are stale.
function judgeMotion(clipFrames, controlFrames) {
  if (clipFrames.length < 2 || clipFrames.some((frame) => !frame.length || frame.length !== clipFrames[0].length)) return 'unknown';
  if (hasChanged(clipFrames)) return 'moving';
  return controlFrames.some((frame, i) => i > 0 && difference(controlFrames[i - 1], frame) > 0) ? 'still' : 'unknown';
}

module.exports = { judgeMotion };
