// Checks for a new version of orbit and downloads it quietly. It is installed when orbit closes,
// never in the middle of an evening, unless somebody asks for it. The updater comes in as an argument, so easy to test.
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const FIRST_CHECK_MS = 30 * 1000;

// state: 'dev' (running from the sources), 'idle', 'checking', 'latest', 'downloading', 'ready' or 'error'
function createUpdater({ autoUpdater, isPackaged, notify, changed = () => {}, log = () => {}, setTimer = setInterval, later = setTimeout }) {
  let status = { state: isPackaged ? 'idle' : 'dev', version: '' };
  const set = (state, version = status.version) => {
    status = { state, version };
    changed(status);
  };
  if (!isPackaged) return { start: () => false, check: async () => status, install: () => false, status: () => status };

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => { if (status.state !== 'ready') set('checking'); });
  autoUpdater.on('update-not-available', () => { if (status.state !== 'ready') set('latest'); });
  autoUpdater.on('update-available', (info) => {
    log(`update: versie ${info.version} wordt opgehaald`);
    set('downloading', info.version);
  });
  autoUpdater.on('update-downloaded', (info) => {
    log(`update: versie ${info.version} staat klaar`);
    set('ready', info.version);
    notify(info.version);
  });
  autoUpdater.on('error', (error) => {
    log(`update: niet gelukt (${error?.message || error})`);
    if (status.state !== 'ready') set('error');
  });

  async function check() {
    if (['checking', 'downloading', 'ready'].includes(status.state)) return status;
    try {
      await autoUpdater.checkForUpdates();
    } catch (error) {
      log(`update: niet gelukt (${error?.message || error})`);
      set('error');
    }
    return status;
  }

  return {
    start() {
      later(check, FIRST_CHECK_MS);
      setTimer(check, CHECK_EVERY_MS);
      return true;
    },
    check,
    // Closes orbit and installs the version that is ready; false when nothing is ready.
    install() {
      if (status.state !== 'ready') return false;
      autoUpdater.quitAndInstall();
      return true;
    },
    status: () => status
  };
}

module.exports = { createUpdater, CHECK_EVERY_MS };
