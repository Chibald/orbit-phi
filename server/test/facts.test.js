import test from 'node:test';
import assert from 'node:assert';
import { artistKey, trackKey, validBio, validFacts } from '../src/facts.js';
import { passagesAbout } from '../src/sources.js';

test('gives versions of a song the same key', () => {
  assert.strictEqual(trackKey('Blur', 'Song 2 - 2012 Remaster'), trackKey('BLUR', 'Song 2'));
  assert.strictEqual(trackKey('Gorillaz, De La Soul', 'Feel Good Inc. (feat. De La Soul)'), 'gorillaz|feel good inc');
  assert.strictEqual(artistKey('Sticks & ART'), 'sticks and art');
});

test('keeps only facts that fit', () => {
  const text = 'Gorillaz bestaat uit vier stripfiguren.';
  const facts = validFacts([
    { level: 'band', kind: 'members', text },
    { level: 'band', kind: 'members', text },
    { level: 'band', kind: 'charts', text: 'Dit soort hoort bij een nummer, niet bij de band.' },
    { level: 'band', kind: 'name', text: 'x'.repeat(181) },
    { level: 'nope', kind: 'name', text },
    null
  ]);
  assert.deepStrictEqual(facts, [{ level: 'band', kind: 'members', text }]);
  assert.strictEqual(validBio('kort'), '');
});

test('takes the paragraphs about a song from the artist article', () => {
  const article = [
    'In die tijd was er veel twijfel over de toekomst van de groep en over alles wat daarna nog zou komen.',
    'In maart verscheen het nummer Twijfel, waarin de rapper vertelt over de onzekerheid aan het begin van de loopbaan.',
    'Twijfel.'
  ].join('\n');
  assert.strictEqual(passagesAbout(article, 'Twijfel'), article.split('\n')[1]);
  assert.strictEqual(passagesAbout(article, 'Iets Anders'), '');
});
