// Cuts a sheet of YouTube's scrubbing frames into small pictures. It runs in the page because
// the sheets can be WebP, which the main process cannot read.
window.cutScrubFrames = async (base64, width, height, count) => {
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  const sheet = await createImageBitmap(new Blob([bytes]));
  const canvas = new OffscreenCanvas(24, 18);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const frames = [];
  for (let y = 0; y + height <= sheet.height; y += height) {
    for (let x = 0; x + width <= sheet.width && frames.length < count; x += width) {
      context.drawImage(sheet, x, y, width, height, 0, 0, canvas.width, canvas.height);
      frames.push(Array.from(context.getImageData(0, 0, canvas.width, canvas.height).data));
    }
  }
  return frames;
};
