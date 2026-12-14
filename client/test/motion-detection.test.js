const test = require('node:test');
const assert = require('node:assert');
const { judgeMotion } = require('../lib/motion-detection');

const frame = (value) => Buffer.alloc(16, value);
const alive = [frame(0), frame(9)];

test('a changing picture is moving', () => {
  assert.equal(judgeMotion([frame(10), frame(10), frame(80)], alive), 'moving');
});

test('compression noise does not count as movement', () => {
  assert.equal(judgeMotion([frame(10), frame(11), frame(10)], alive), 'still');
});

test('stale or empty screenshots give no verdict', () => {
  assert.equal(judgeMotion([frame(10), frame(10)], [frame(5), frame(5)]), 'unknown');
  assert.equal(judgeMotion([Buffer.alloc(0), Buffer.alloc(0)], alive), 'unknown');
});
