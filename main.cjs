// Entry point. Tells Theia where the bundled extensions and the settings live, then starts it.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { pathToFileURL } = require('url');
process.env.THEIA_DEFAULT_PLUGINS ||= `local-dir:${path.join(__dirname, 'plugins')}`;
process.env.THEIA_CONFIG_DIR ||= path.join(os.homedir(), '.copper', 'ide');
// The app was called Bench before version 0.2. Bring its settings over once.
const now = path.join(os.homedir(), '.copper', 'ide');
const old = path.join(os.homedir(), '.bench', 'ide');
if (!fs.existsSync(now) && fs.existsSync(old)) {
  try {
    fs.mkdirSync(now, { recursive: true });
    for (const f of ['settings.json', 'keymaps.json', 'recentworkspace.json']) {
      if (fs.existsSync(path.join(old, f))) {
        fs.writeFileSync(
          path.join(now, f),
          fs
            .readFileSync(path.join(old, f), 'utf8')
            .replace(/"bench\./g, '"copper.')
            .replace(/Bench (Dark|Light)/g, 'Copper $1'),
        );
      }
    }
  } catch (e) {
    console.error('Could not bring over the old settings:', e.message);
  }
}
// An app opened from the Dock does not get the PATH of a terminal, so programs from Homebrew would be missing.
if (process.platform === 'darwin') {
  const dirs = (process.env.PATH || '').split(':');
  const more = ['/opt/homebrew/bin', '/usr/local/bin'].filter(d => !dirs.includes(d));
  process.env.PATH = [...more, ...dirs].join(':');
}
// Keeps compiled code between starts, which saves CPU time at launch for Copper and its language servers.
process.env.NODE_COMPILE_CACHE ||= path.join(os.homedir(), '.copper', 'cache');
try {
  require('module').enableCompileCache(process.env.NODE_COMPILE_CACHE);
} catch {
  /* starts a little slower */
}
require('electron').app.on('session-created', s => s.setSpellCheckerEnabled(false)); // otherwise it downloads dictionaries that nothing here uses
if (process.platform === 'linux') {
  process.env.THEIA_NO_SPLASH ||= '1'; // the window shows the loading screen itself, because ChromeOS does not reliably show a separate one
  require('electron').app.commandLine.appendSwitch('enable-unsafe-swiftshader');
} // lets the 3D viewer draw without a graphics card, as in Linux on a Chromebook
require('electron').app.commandLine.appendSwitch(
  'js-flags',
  '--invocation-count-for-maglev=1500 --invocation-count-for-turbofan=10000 --min-semi-space-size=8',
); // less time spent tuning code that runs only while starting
// Lets an update close Copper and open the new version.
try {
  require('./resources/update/main.cjs').watch(path.join(os.homedir(), '.copper', 'updates'), [
    'THEIA_DEFAULT_PLUGINS',
    'THEIA_CONFIG_DIR',
    'THEIA_NO_SPLASH',
    'NODE_COMPILE_CACHE',
  ]);
} catch (e) {
  console.error('Updates need a restart by hand:', e.message);
}
import(pathToFileURL(path.join(__dirname, 'lib', 'backend', 'electron-main.js')).href);
