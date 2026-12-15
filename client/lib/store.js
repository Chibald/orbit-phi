// Settings and tonight's history, stored as files on this PC.
const fs = require('node:fs');
const path = require('node:path');
const { normalizeVisualSettings } = require('../renderer/visual-settings');

const DEFAULTS = { ssid: '', password: '', security: 'wpa', showPassword: true, audio: 'auto', audioSync: true, extra: 'facts', factsPerTrack: 0, clips: true };

module.exports = function createStore(folder, safeStorage) {
  const filePath = (name) => path.join(folder, name);
  const readJson = (name, fallback) => {
    try { return JSON.parse(fs.readFileSync(filePath(name), 'utf8')); } catch { return fallback; }
  };
  const writeJson = (name, value) => {
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(filePath(name), JSON.stringify(value, null, 2));
  };
  const historyFile = () => {
    // A party runs past midnight: until 6 a.m. still counts as the previous day.
    const date = new Date(Date.now() - 6 * 3600 * 1000);
    return `history-${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}.json`;
  };
  const canEncrypt = () => safeStorage?.isEncryptionAvailable();

  return {
    settings() {
      const saved = readJson('settings.json', {});
      let password = saved.password || '';
      if (saved.secret && canEncrypt()) {
        try { password = safeStorage.decryptString(Buffer.from(saved.secret, 'base64')); } catch { password = ''; }
      }
      const { secret, ...rest } = saved;
      return { ...DEFAULTS, ...rest, password };
    },
    saveSettings(input) {
      const value = {};
      for (const key of Object.keys(DEFAULTS)) if (typeof input?.[key] === typeof DEFAULTS[key]) value[key] = input[key];
      if (canEncrypt() && value.password) {
        value.secret = safeStorage.encryptString(value.password).toString('base64');
        delete value.password;
      }
      writeJson('settings.json', value);
    },
    isVisualsOnly: (trackKey) => readJson('visuals-only.json', []).includes(trackKey),
    setVisualsOnly(trackKey, value) {
      const rest = readJson('visuals-only.json', []).filter((key) => key !== trackKey);
      writeJson('visuals-only.json', value ? [...rest, String(trackKey).slice(0, 300)] : rest);
    },
    visualSettings: () => normalizeVisualSettings(readJson('visuals.json', {})),
    saveVisualSettings: (input) => writeJson('visuals.json', normalizeVisualSettings(input)),
    history: () => readJson(historyFile(), []),
    // Every evening there is a history of.
    allHistory() {
      let names = [];
      try { names = fs.readdirSync(folder).filter((name) => /^history-\d{4}-\d{2}-\d{2}\.json$/.test(name)); } catch { /* nothing yet */ }
      return names.flatMap((name) => readJson(name, []));
    },
    addHistory(entry) {
      const list = readJson(historyFile(), []);
      const added = { time: Date.now(), title: String(entry.title).slice(0, 150), artist: String(entry.artist).slice(0, 100) };
      if (/^[\w-]{11}$/.test(entry.videoId)) added.videoId = entry.videoId;
      // Starting the app again during a song does not count it a second time.
      const last = list.at(-1);
      if (last && last.title === added.title && last.artist === added.artist && added.time - last.time < 10 * 60 * 1000) return;
      writeJson(historyFile(), [...list, added]);
    }
  };
};
