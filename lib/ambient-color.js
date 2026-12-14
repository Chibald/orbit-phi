// The colour that stands out in a small screenshot of the clip, for the ambilight setting.
const HUES = 24;
const MIN_SHARE = 0.04; // of the picture has to be colourful, else it counts as grey or dark

// bitmap: four bytes per pixel, blue first (nativeImage.toBitmap).
// Returns [red, green, blue] as 0..1, bright enough to draw with, or null.
function pickColor(bitmap) {
  const weights = new Array(HUES).fill(0);
  const sums = Array.from({ length: HUES }, () => [0, 0, 0]);
  const pixels = Math.floor(bitmap.length / 4);
  for (let i = 0; i < pixels; i++) {
    const blue = bitmap[i * 4] / 255, green = bitmap[i * 4 + 1] / 255, red = bitmap[i * 4 + 2] / 255;
    const max = Math.max(red, green, blue), spread = max - Math.min(red, green, blue);
    if (max < 0.18 || spread / max < 0.25) continue;
    let hue;
    if (max === red) hue = ((green - blue) / spread + 6) % 6;
    else if (max === green) hue = (blue - red) / spread + 2;
    else hue = (red - green) / spread + 4;
    const at = Math.floor((hue / 6) * HUES) % HUES;
    const weight = spread * max;
    weights[at] += weight;
    sums[at][0] += red * weight;
    sums[at][1] += green * weight;
    sums[at][2] += blue * weight;
  }
  // Neighbouring hues count together, so one colour that falls on a border is not split up.
  const around = (i) => weights[(i + HUES - 1) % HUES] + weights[i] + weights[(i + 1) % HUES];
  let best = 0;
  for (let i = 1; i < HUES; i++) if (around(i) > around(best)) best = i;
  if (!pixels || around(best) / pixels < MIN_SHARE) return null;
  const color = [0, 1, 2].map((c) => [HUES - 1, 0, 1].reduce((sum, d) => sum + sums[(best + d) % HUES][c], 0) / around(best));
  // Stretched to the same brightness and strength as orbit's own ember.
  const max = Math.max(...color), min = Math.min(...color);
  return color.map((value) => 0.21 + (0.92 - 0.21) * ((value - min) / (max - min)));
}

module.exports = { pickColor };
