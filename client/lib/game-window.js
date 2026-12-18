// A game opens in a window of its own on top of orbit: no access to orbit, Escape closes it again.
const { isSameSite } = require('./games');

function createGameWindow({ BrowserWindow, session, getMainWindow }) {
  let win;

  function open(url, title) {
    if (win && !win.isDestroyed()) win.close();
    const main = getMainWindow();
    win = new BrowserWindow({
      width: 1280, height: 720, backgroundColor: '#000', title, autoHideMenuBar: true, fullscreen: Boolean(main?.isFullScreen()),
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'games' }
    });
    win.removeMenu();
    // Phones join with their own browser, so the game itself needs nothing from this computer.
    session.fromPartition('games').setPermissionRequestHandler((contents, permission, done) => done(false));
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event, target) => { if (!isSameSite(url, target)) event.preventDefault(); });
    win.webContents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && input.key === 'Escape') { event.preventDefault(); win.close(); }
    });
    win.loadURL(url);
  }

  return { open, close: () => { if (win && !win.isDestroyed()) win.close(); } };
}

module.exports = { createGameWindow };
