const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('node:events');
const { createUpdater } = require('../lib/updater');

const fake = () => Object.assign(new EventEmitter(), { checks: 0, checkForUpdates() { this.checks++; return Promise.resolve(); } });

test('from the sources nothing is checked', () => {
  const autoUpdater = fake();
  assert.equal(createUpdater({ autoUpdater, isPackaged: false, notify() {} }).start(), false);
  assert.equal(autoUpdater.listenerCount('update-downloaded'), 0);
});

test('a downloaded version is announced and installed when orbit closes', () => {
  const autoUpdater = fake();
  const told = [];
  const timers = [];
  const updater = createUpdater({ autoUpdater, isPackaged: true, notify: (version) => told.push(version),
    setTimer: (run, ms) => timers.push(['every', ms, run]), later: (run, ms) => timers.push(['first', ms, run]) });
  assert.equal(updater.start(), true);
  assert.equal(autoUpdater.autoInstallOnAppQuit, true);
  assert.equal(autoUpdater.autoDownload, true);
  autoUpdater.emit('update-downloaded', { version: '0.2.0' });
  assert.deepEqual(told, ['0.2.0']);
  timers.find(([name]) => name === 'first')[2]();
  assert.equal(autoUpdater.checks, 1);
});

test('a failing check is logged and does not crash', async () => {
  const autoUpdater = fake();
  autoUpdater.checkForUpdates = () => Promise.reject(new Error('geen internet'));
  const lines = [];
  let check;
  createUpdater({ autoUpdater, isPackaged: true, notify() {}, log: (line) => lines.push(line), later: (run) => { check = run; }, setTimer() {} }).start();
  check();
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(lines[0], /geen internet/);
  autoUpdater.emit('error', new Error('kapot'));
  assert.match(lines[1], /kapot/);
});
