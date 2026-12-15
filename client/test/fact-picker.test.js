const test = require('node:test');
const assert = require('node:assert');
const { factSlot, createPicker } = require('../renderer/fact-picker');

test('shows a card now and then, never around the start or the end', () => {
  assert.strictEqual(factSlot(5, 200), -1);
  assert.strictEqual(factSlot(8, 200), 0);
  assert.strictEqual(factSlot(27, 200), 0);
  assert.strictEqual(factSlot(29, 200), -1);
  assert.strictEqual(factSlot(48, 200), 1);
  assert.strictEqual(factSlot(170, 180), -1);
  assert.strictEqual(factSlot(48, 200, 1), -1);
  assert.strictEqual(factSlot(48, 200, 2), 1);
});

test('mixes song, band and album and does not repeat in one evening', () => {
  const facts = [
    { level: 'band', kind: 'name', text: 'a' }, { level: 'band', kind: 'origin', text: 'b' },
    { level: 'track', kind: 'video', text: 'c' }, { level: 'album', kind: 'title', text: 'd' }
  ];
  const picker = createPicker();
  assert.deepStrictEqual([1, 2, 3, 4].map(() => picker.pick(facts).text), ['c', 'a', 'd', 'b']);
  assert.strictEqual(picker.pick(facts), null);
});

test('goes past every kind before repeating one', () => {
  const picker = createPicker();
  const facts = ['anecdote', 'anecdote', 'anecdote', 'name', 'dutch'].map((kind, i) => ({ level: 'band', kind, text: String(i) }));
  assert.deepStrictEqual([1, 2, 3, 4].map(() => picker.pick(facts).kind), ['anecdote', 'name', 'dutch', 'anecdote']);
});

test('shows the least shown first', () => {
  const picker = createPicker({ a: 3 });
  assert.strictEqual(picker.pick([{ level: 'track', kind: 'video', text: 'a' }, { level: 'band', kind: 'name', text: 'b' }]).text, 'b');
});
