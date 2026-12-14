const test = require('node:test');
const assert = require('node:assert');
const { pickColor } = require('../lib/ambient-color');

// A picture of 100 pixels; each part is [share, red, green, blue].
function picture(...parts) {
  const bytes = [];
  for (const [share, red, green, blue] of parts) for (let i = 0; i < share; i++) bytes.push(blue, green, red, 255);
  return Uint8Array.from(bytes);
}

const strongest = (color) => color.indexOf(Math.max(...color));

test('takes the colour that fills most of the picture', () => {
  assert.equal(strongest(pickColor(picture([70, 30, 60, 200], [30, 200, 40, 40]))), 2);
  assert.equal(strongest(pickColor(picture([20, 30, 60, 200], [60, 40, 190, 60], [20, 9, 9, 9]))), 1);
});

test('a small bright patch beats a grey or dark rest', () => {
  assert.equal(strongest(pickColor(picture([10, 220, 30, 30], [50, 128, 128, 128], [40, 5, 5, 5]))), 0);
});

test('grey and dark pictures give no colour', () => {
  assert.equal(pickColor(picture([100, 120, 120, 125])), null);
  assert.equal(pickColor(picture([100, 30, 2, 2])), null);
  assert.equal(pickColor(new Uint8Array(0)), null);
});

test('the colour is bright enough to draw with', () => {
  const color = pickColor(picture([100, 90, 20, 30]));
  assert.ok(Math.max(...color) > 0.9);
  assert.ok(color.every((value) => value >= 0.2 && value <= 1));
});
