// Starts the app. On a Mac, an app started from a terminal counts as part of that terminal for the
// privacy permissions, and then hears only silence. Opening Electron as an app of its own avoids that.
const { spawn, spawnSync, execFileSync } = require('child_process');
const path = require('path');

const electron = require('electron'); // the path of the binary
const folder = path.join(__dirname, '..');

function run(command, args) {
  return spawn(command, args, { stdio: 'inherit' }).on('exit', (code) => process.exit(code ?? 0));
}

if (process.platform !== 'darwin') {
  run(electron, [folder]);
} else {
  const marker = `--orbit-run=${process.pid}`; // to stop exactly this app on Ctrl+C
  const options = ['-n', '-W'];
  if (process.stdout.isTTY) {
    const terminal = execFileSync('tty', { stdio: ['inherit', 'pipe', 'ignore'] }).toString().trim();
    options.push('--stdout', terminal, '--stderr', terminal);
  }
  for (const [name, value] of Object.entries(process.env)) {
    if (name.startsWith('ORBIT_')) options.push('--env', `${name}=${value}`);
  }
  run('open', [...options, path.resolve(electron, '../../..'), '--args', folder, marker]);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => spawnSync('pkill', ['-f', '--', `${marker}$`]));
  }
}
