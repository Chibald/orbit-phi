const test = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('node:events');
const { createUpdater } = require('../lib/updater');

const fake = (answer = 'none') => Object.assign(new EventEmitter(), {
  checks: 0, installed: 0,
  async checkForUpdates() {
    this.checks++;
    this.emit('checking-for-update');
    if (answer === 'error') throw new Error('geen internet');
    if (answer === 'none') return this.emit('update-not-available', {});
    this.emit('update-available', { version: '0.2.0' });
    this.emit('update-downloaded', { version: '0.2.0' });
  },
  quitAndInstall() { this.installed++; }
});

test('from the sources nothing is checked', async () => {
  const autoUpdater = fake();
  const updater = createUpdater({ autoUpdater, isPackaged: false, notify() {} });
  assert.equal(updater.start(), false);
  assert.equal((await updater.check()).state, 'dev');
  assert.equal(autoUpdater.checks, 0);
  assert.equal(updater.install(), false);
});

test('a downloaded version is announced and installed when orbit closes or when asked', async () => {
  const autoUpdater = fake('new');
  const told = [];
  const states = [];
  const timers = [];
  const updater = createUpdater({ autoUpdater, isPackaged: true, notify: (version) => told.push(version), changed: ({ state }) => states.push(state),
    setTimer: (run, ms) => timers.push(['every', ms, run]), later: (run, ms) => timers.push(['first', ms, run]) });
  assert.equal(updater.start(), true);
  assert.equal(autoUpdater.autoInstallOnAppQuit, true);
  assert.equal(updater.install(), false); // nothing ready yet
  await timers.find(([name]) => name === 'first')[2]();
  assert.deepEqual(told, ['0.2.0']);
  assert.deepEqual(states, ['checking', 'downloading', 'ready']);
  assert.deepEqual(updater.status(), { state: 'ready', version: '0.2.0' });
  assert.equal((await updater.check()).state, 'ready'); // no second check while one is waiting
  assert.equal(autoUpdater.checks, 1);
  assert.equal(updater.install(), true);
  assert.equal(autoUpdater.installed, 1);
});

test('asking by hand says when you have the newest version', async () => {
  const updater = createUpdater({ autoUpdater: fake('none'), isPackaged: true, notify() {} });
  assert.equal((await updater.check()).state, 'latest');
});

test('a failing check is logged, shown and does not crash', async () => {
  const lines = [];
  const updater = createUpdater({ autoUpdater: fake('error'), isPackaged: true, notify() {}, log: (line) => lines.push(line) });
  assert.equal((await updater.check()).state, 'error');
  assert.match(lines[0], /geen internet/);
});
