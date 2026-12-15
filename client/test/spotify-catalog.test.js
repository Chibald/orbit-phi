const test = require('node:test');
const assert = require('node:assert');
const { parseArtist, parseAlbum, bestArtist } = require('../lib/spotify-catalog');
const { mostPlayed } = require('../lib/most-played');

const ID = '2BmuuTWuav0qIsnuqOaCSp';

test('artists and albums come in the shape orbit shows', () => {
  const images = [{ url: 'large' }, { url: 'middle' }, { url: 'small' }];
  assert.deepEqual(parseArtist({ type: 'artist', id: ID, name: 'Opgezwolle', images }),
    { id: ID, uri: `spotify:artist:${ID}`, name: 'Opgezwolle', cover: 'middle' });
  assert.deepEqual(parseAlbum({ type: 'album', id: ID, name: 'Vloeistof', album_type: 'album', release_date: '2003-05-01', artists: [{ name: 'Opgezwolle' }] }),
    { id: ID, uri: `spotify:album:${ID}`, title: 'Vloeistof', artist: 'Opgezwolle', kind: 'album', year: '2003' });
  assert.equal(parseArtist({ type: 'track', id: ID, name: 'x' }), null);
  assert.equal(parseAlbum({ type: 'album', id: 'short', name: 'x' }), null);
});

test('only an artist the search is about is shown large', () => {
  const artists = [{ name: 'Sticks & Rico' }, { name: 'Opgezwolle' }, { name: 'Fresku' }];
  assert.equal(bestArtist(artists, 'opgezwolle').name, 'Opgezwolle');
  assert.equal(bestArtist(artists, 'opgez').name, 'Opgezwolle');
  assert.equal(bestArtist(artists, 'fresku twijfel').name, 'Fresku');
  assert.equal(bestArtist(artists, 'regendans'), null);
  assert.equal(bestArtist(artists, ''), null);
});

test('most played counts every evening and leaves queued videos out', () => {
  const entries = [
    { title: 'Twijfel', artist: 'Fresku', time: 1 }, { title: 'Regendans', artist: 'Opgezwolle', time: 2 },
    { title: 'twijfel', artist: 'fresku', time: 3 }, { title: 'Video', artist: 'aangevraagd door de tv', time: 4 }, null
  ];
  assert.deepEqual(mostPlayed(entries), [{ title: 'Twijfel', artist: 'Fresku', count: 2 }, { title: 'Regendans', artist: 'Opgezwolle', count: 1 }]);
  assert.equal(mostPlayed(entries, 1).length, 1);
});
