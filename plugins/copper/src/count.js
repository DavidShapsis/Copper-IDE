'use strict';
// Counts how many people use Copper, without knowing who. Once a day each Copper downloads a tiny file from the releases on
// GitHub, and GitHub shows how often a file was downloaded. Nothing is sent along. Who opts out is counted one last time,
// with another file, and never again.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const U = require('./util');

const FILES =
  process.env.COPPER_COUNT_TEST ||
  'https://github.com/DavidShapsis/Copper-IDE/releases/download/counter/';
const README = 'https://github.com/DavidShapsis/Copper-IDE#counting-users';
const HIDE = 'Hide Forever';
const OUT = 'Opt Out';
const MORE = 'Details';

const file = () => path.join(U.dataDir('count'), 'state.json');
const allowed = () => U.cfg().get('countMe', true);
const today = () => new Date().toISOString().slice(0, 10);

/** What all windows share: { day, hidden, out }. */
function state(change) {
  let s = {};
  try {
    s = JSON.parse(fs.readFileSync(file(), 'utf8'));
  } catch {
    /* first time */
  }
  if (change) {
    s = { ...s, ...change };
    fs.writeFileSync(file(), JSON.stringify(s));
  }
  return s;
}

/** Automatic tests are not people. */
const isTest = () => !!process.env.CI && !process.env.COPPER_COUNT_TEST;

async function get(name) {
  const r = await fetch(FILES + name, { signal: AbortSignal.timeout(20000) });
  await r.arrayBuffer(); // GitHub counts whole downloads
  if (!r.ok) {
    throw new Error(`${name}: ${r.status}`);
  }
}

async function leave() {
  if (state().out || isTest()) {
    return;
  }
  state({ out: true }); // first, so that two windows do not both count it
  await get('opted-out.txt').catch(e => {
    state({ out: false });
    throw e;
  });
}

async function daily() {
  const before = state().day;
  if (!allowed() || isTest() || before === today()) {
    return;
  }
  state({ day: today() });
  const { version } = U.ctx.extension.packageJSON;
  try {
    await get(`active-${version}-${process.platform}-${process.arch}.txt`);
  } catch (e) {
    state({ day: before }); // offline: later today
    throw e;
  }
  if (state().hidden) {
    return;
  }
  const answer = await vscode.window.showInformationMessage(
    'Copper counted you as one of its users today. It is anonymous and only for my metrics. - David',
    HIDE,
    OUT,
    MORE,
  );
  if (answer === HIDE) {
    state({ hidden: true });
  } else if (answer === OUT) {
    await U.cfg().update('countMe', false, vscode.ConfigurationTarget.Global); // goes on below
    vscode.window.showInformationMessage(
      'You opted out. Copper counts that once and then never counts you again.',
    );
  } else if (answer === MORE) {
    vscode.env.openExternal(vscode.Uri.parse(README));
  }
}

function activate(ctx) {
  const log = e => U.log('Count:', e.message);
  const look = () => {
    // also for who opts out in the settings, or was offline then
    (allowed() ? daily() : leave()).catch(log);
  };
  const soon = setTimeout(look, 12000); // not while Copper is still starting
  const hourly = setInterval(look, 3600 * 1000);
  ctx.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration('copper.countMe') && !allowed()) {
        leave().catch(log);
      }
    }),
    {
      dispose() {
        clearTimeout(soon);
        clearInterval(hourly);
      },
    },
  );
}

module.exports = { activate };
