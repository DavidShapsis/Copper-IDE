// The part of an update that the app itself has to do: close Copper, let a small script swap the files, open it again.
// plugins/copper/src/update.js finds and downloads new versions, and asks for this by writing restart.json.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { app, BrowserWindow } = require('electron');

/** Closing can be refused, for example to save a file first. After this long, the request no longer counts. */
const PATIENCE = 120000;

exports.watch = (dir, ownVariables) => {
  const file = path.join(dir, 'restart.json');
  fs.mkdirSync(dir, { recursive: true });
  fs.rmSync(file, { force: true });
  let request;

  fs.watch(dir, (_, name) => {
    if (name && name !== 'restart.json') {
      return;
    }
    try {
      request = { ...JSON.parse(fs.readFileSync(file, 'utf8')), at: Date.now() };
      fs.rmSync(file, { force: true });
    } catch {
      return; // not there, or not complete yet
    }
    for (const w of BrowserWindow.getAllWindows()) {
      w.close(); // asks about unsaved files
    }
  });

  app.on('quit', () => {
    if (!request || Date.now() - request.at > PATIENCE) {
      return;
    }
    for (const name of ownVariables) {
      delete process.env[name]; // the new version sets its own
    }
    // The folder is left out, because Copper opens the last one by itself.
    const flags = process.argv.slice(1).filter(a => a.startsWith('--') && a !== '--open-url');
    const win = process.platform === 'win32';
    // The script runs from a copy, because its own folder is replaced.
    const script = path.join(dir, win ? 'swap.ps1' : 'swap.sh');
    fs.writeFileSync(script, fs.readFileSync(path.join(__dirname, path.basename(script))));
    const env = {
      ...process.env,
      COPPER_APP: request.app || '',
      COPPER_NEW: request.swap || '', // empty on Linux, where the package is already installed
      COPPER_UPDATES: dir,
      COPPER_PID: String(process.pid),
      COPPER_FLAGS: flags.join(' '),
      COPPER_SCRIPT: script,
      COPPER_FREE: '',
    };
    const options = { env, cwd: dir, detached: true, stdio: 'ignore', windowsHide: true };
    if (win) {
      // PowerShell quits at once without a console, so "start" gives it one, minimized.
      const shell = '%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
      const hidden = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden';
      const line = `/d /s /c "start "" /min "${shell}" ${hidden} -File "%COPPER_SCRIPT%""`;
      const cmd = path.join(process.env.SystemRoot, 'System32', 'cmd.exe');
      spawn(cmd, [line], { ...options, windowsVerbatimArguments: true }).unref();
    } else {
      spawn('/bin/bash', [script], options).unref();
    }
  });
};
