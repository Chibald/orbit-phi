// Reads and controls Spotify on this computer. No account or key needed.
const { execFile, spawn } = require('node:child_process');
const path = require('node:path');

const COMMANDS = ['play', 'pause', 'next', 'previous', 'seek'];
const UNAVAILABLE = { available: false };

const MAC_STATE_SCRIPT = `
if application "Spotify" is not running then return ""
tell application "Spotify"
  set sep to character id 31
  set t to current track
  return (player state as string) & sep & name of t & sep & artist of t & sep & (duration of t) & sep & (player position) & sep & (artwork url of t)
end tell`;

const osascript = (script) => new Promise((resolve) =>
  execFile('osascript', ['-e', script], { timeout: 4000 }, (error, out) => resolve(error ? '' : out.trim())));

// AppleScript formats numbers with the decimal separator of the locale.
const toNumber = (text) => Number(String(text).replace(',', '.'));

function parseMacState(out) {
  const [status, title, artist, duration, position, cover] = out.split('\u001f');
  if (!title) return UNAVAILABLE;
  return { available: true, playing: status === 'playing', title, artist, duration: toNumber(duration) / 1000, position: toNumber(position), cover };
}

// Windows: a PowerShell process that reports the state twice a second.
const STALE_AFTER_MS = 5000;
const HUNG_AFTER_MS = 20000; // starting PowerShell can take a while on a slow PC
const RESTART_DELAY_MS = 5000;
let reader;
let isStopped = false;
let latestState = UNAVAILABLE;
let lastSeenAt = 0;
let lastOutputAt = 0;
let startedAt = 0;
let cover = { track: '', url: '' };
const WINDOWS_SCRIPT = path.join(__dirname, 'spotify-windows.ps1').replace('app.asar', 'app.asar.unpacked');
const powershellArgs = (args) => ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', WINDOWS_SCRIPT, ...args];

function readLine(line) {
  let state;
  try { state = JSON.parse(line); } catch { return; /* not JSON: skip */ }
  lastSeenAt = Date.now();
  if (!state?.available) {
    latestState = UNAVAILABLE;
    return;
  }
  // The cover is only sent now and then; never show it with another track.
  const track = `${state.artist}|${state.title}`;
  if (state.cover) cover = { track, url: state.cover };
  latestState = { ...state, cover: cover.track === track ? cover.url : '' };
}

function startReader() {
  const child = spawn('powershell.exe', powershellArgs(['watch']), { windowsHide: true });
  reader = child;
  startedAt = lastOutputAt = Date.now();
  let buffer = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    if (reader !== child) return;
    lastOutputAt = Date.now();
    const lines = (buffer + chunk).split('\n');
    buffer = lines.pop();
    lines.forEach(readLine);
  });
  child.stderr.on('data', (chunk) => console.error('spotify-windows:', String(chunk)));
  const forget = (reason) => {
    if (reader !== child) return;
    console.error('spotify-windows stopped:', reason);
    reader = null;
    latestState = UNAVAILABLE;
    lastSeenAt = 0;
  };
  child.on('exit', (code) => forget(`exit code ${code}`));
  child.on('error', (error) => forget(error.message));
}

// Starts the reader when it is not running and replaces it when it hangs.
function watchReader() {
  const now = Date.now();
  if (reader && now - lastOutputAt > HUNG_AFTER_MS) {
    reader.kill();
    reader = null;
    lastSeenAt = 0;
  }
  if (!reader && !isStopped && now - startedAt >= RESTART_DELAY_MS) startReader();
}

async function getState() {
  if (process.platform === 'darwin') return parseMacState(await osascript(MAC_STATE_SCRIPT));
  if (process.platform !== 'win32') return UNAVAILABLE;
  watchReader();
  return Date.now() - lastSeenAt < STALE_AFTER_MS ? latestState : UNAVAILABLE;
}

// The AppleScript for a command. Whole seconds, so the decimal separator of the locale does not matter.
function macCommand(name, seconds) {
  if (name === 'seek') return `set player position to ${seconds}`;
  return name === 'next' || name === 'previous' ? `${name} track` : name;
}

async function sendCommand(name, value) {
  if (!COMMANDS.includes(name)) return;
  const seconds = Math.max(0, Math.round(Number(value) || 0));
  if (process.platform === 'darwin') {
    const verb = macCommand(name, seconds);
    await osascript(`if application "Spotify" is running then tell application "Spotify" to ${verb}`);
  } else if (process.platform === 'win32') {
    await new Promise((resolve) => execFile('powershell.exe', powershellArgs(name === 'seek' ? [name, String(seconds)] : [name]), { windowsHide: true, timeout: 8000 }, (error, out, errorOutput) => {
      if (error) console.error(`spotify ${name} failed:`, errorOutput || error.message);
      resolve();
    }));
  }
}

function stop() {
  isStopped = true;
  if (reader) reader.kill();
}

module.exports = { getState, sendCommand, stop, parseMacState, macCommand };
