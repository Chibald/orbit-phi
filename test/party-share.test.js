const test = require('node:test');
const assert = require('node:assert');
const { createShare, parsePhoto, MAX_PHOTOS } = require('../lib/party/share');

const noor = { id: 'a', name: 'Noor', voter: '10.0.0.2' };
const bo = { id: 'b', name: 'Bo', voter: '10.0.0.3' };
const host = { id: 'h', name: 'Kai', voter: '10.0.0.4' };
const PHOTO = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]).toString('base64')}`;

function setup() {
  let time = 1000000;
  const share = createShare({ now: () => time });
  return { share, pass: (ms) => { time += ms; } };
}

test('a guest may share one site every two minutes, the newest one wins', () => {
  const { share, pass } = setup();
  assert.equal(share.site(noor, 'https://a.example/'), '');
  assert.equal(share.site(noor, 'https://b.example/'), 'wait');
  assert.equal(share.site(bo, 'https://c.example/'), '');
  assert.equal(share.current().url, 'https://c.example/');
  assert.equal(share.current().by, 'Bo');
  pass(2 * 60 * 1000);
  assert.equal(share.site(noor, 'https://b.example/'), '');
});

test('the host can switch sharing off, which also takes it off the TV', () => {
  const { share } = setup();
  share.site(noor, 'https://a.example/');
  share.setEnabled(false);
  assert.equal(share.current(), null);
  assert.equal(share.site(bo, 'https://a.example/'), 'off');
  assert.equal(share.addPhoto(bo, PHOTO, { isFirst: true }), 'off');
  assert.equal(share.site(host, 'https://a.example/', true), '');
  assert.equal(share.stateFor(bo, false).allowed, false);
});

test('the host can block one guest', () => {
  const { share } = setup();
  share.site(noor, 'https://a.example/');
  const [entry] = share.stateFor(host, true).sharers;
  assert.equal(entry.name, 'Noor');
  assert.equal(share.block(entry.id, true), true);
  assert.equal(share.current(), null);
  assert.equal(share.site(noor, 'https://a.example/'), 'blocked');
  assert.equal(share.site({ ...noor, id: 'new', name: 'Anders' }, 'https://a.example/'), 'blocked');
  assert.equal(share.site(bo, 'https://a.example/'), '');
  share.block(entry.id, false);
  assert.equal(share.stateFor(noor, false).allowed, true);
});

test('guests do not see who else shared', () => {
  const { share } = setup();
  share.site(noor, 'https://a.example/');
  assert.equal('sharers' in share.stateFor(bo, false), false);
});

test('only the one who shared the photos, or the host, browses and closes them', () => {
  const { share } = setup();
  assert.equal(share.addPhoto(noor, PHOTO, { isFirst: true }), '');
  assert.equal(share.addPhoto(noor, PHOTO), '');
  assert.equal(share.show(bo, 1), false);
  assert.equal(share.show(noor, 1), true);
  assert.equal(share.show(noor, 2), false);
  assert.equal(share.show(noor, 0.5), false);
  assert.equal(share.done(bo), false);
  assert.equal(share.show(host, 0, true), true);
  assert.equal(share.done(noor), true);
  assert.equal(share.current(), null);
});

test('a set holds ten photos and makes way for a newer one', () => {
  const { share } = setup();
  share.addPhoto(noor, PHOTO, { isFirst: true });
  for (let i = 1; i < MAX_PHOTOS; i++) assert.equal(share.addPhoto(noor, PHOTO), '');
  assert.equal(share.addPhoto(noor, PHOTO), 'full');
  assert.equal(share.addPhoto(bo, PHOTO, { isFirst: true }), '');
  assert.equal(share.addPhoto(noor, PHOTO), 'gone');
  assert.equal(share.current().by, 'Bo');
});

test('photos disappear after ten minutes without anyone looking through them', () => {
  const { share, pass } = setup();
  share.addPhoto(noor, PHOTO, { isFirst: true });
  pass(9 * 60 * 1000);
  assert.equal(share.show(noor, 0), true);
  pass(9 * 60 * 1000);
  assert.ok(share.current());
  pass(2 * 60 * 1000);
  assert.equal(share.current(), null);
});

test('only small JPEG pictures are photos', () => {
  assert.equal(parsePhoto(PHOTO), PHOTO);
  assert.equal(parsePhoto(PHOTO.split(',')[1]), PHOTO);
  assert.equal(parsePhoto('data:image/svg+xml;base64,PHN2Zz4='), null);
  assert.equal(parsePhoto(Buffer.from('<script>').toString('base64')), null);
  assert.equal(parsePhoto(`/9j/${'A'.repeat(900000)}`), null);
  assert.equal(parsePhoto(7), null);
});
