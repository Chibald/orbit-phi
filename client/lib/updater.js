// Checks for a new version of orbit and downloads it quietly. It is installed when orbit closes,
// never in the middle of an evening. The updater comes in as an argument, so easy to test.
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const FIRST_CHECK_MS = 30 * 1000;

function createUpdater({ autoUpdater, isPackaged, notify, log = () => {}, setTimer = setInterval, later = setTimeout }) {
  if (!isPackaged) return { start: () => false }; // running from the sources: nothing to update
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-available', (info) => log(`update: versie ${info.version} wordt opgehaald`));
  autoUpdater.on('update-downloaded', (info) => {
    log(`update: versie ${info.version} staat klaar`);
    notify(info.version);
  });
  autoUpdater.on('error', (error) => log(`update: niet gelukt (${error?.message || error})`));
  const check = () => autoUpdater.checkForUpdates().catch((error) => log(`update: niet gelukt (${error?.message || error})`));
  return {
    start() {
      later(check, FIRST_CHECK_MS);
      setTimer(check, CHECK_EVERY_MS);
      return true;
    }
  };
}

module.exports = { createUpdater, CHECK_EVERY_MS };
