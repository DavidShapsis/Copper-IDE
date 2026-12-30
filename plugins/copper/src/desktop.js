'use strict';
// The desktop of a Pi or server in a tab: screen, mouse, keyboard and clipboard, all through the SSH connection.
const vscode = require('vscode');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const path = require('path');

const U = require('./util');
const { q } = require('./ssh');

const MAX_CLIP = 1 << 20;
const open = new Map();

/** Runs on the other computer. Shares the desktop on a private socket file, and cleans up when the SSH connection ends. */
const SHARE = String.raw`
R="$XDG_RUNTIME_DIR"; [ -n "$R" ] || R="/run/user/$(id -u)"; [ -w "$R" ] || R=/tmp
D=$(mktemp -d "$R/copper-XXXXXX") || exit 1; chmod 700 "$D"; P=
trap 'trap - EXIT; [ -n "$P" ] && kill $P 2>/dev/null; rm -rf "$D"; exit 0' EXIT HUP INT TERM
export XDG_RUNTIME_DIR="$R"; W=; for w in "$R"/wayland-*; do [ -S "$w" ] && W=$(basename "$w") && break; done
X=; for x in /tmp/.X11-unix/X*; do [ -S "$x" ] && [ -O "$x" ] && X=":$(basename "$x" | cut -c2-)" && break; done
if [ -z "$W" ] && [ -z "$X" ]; then for x in /tmp/.X11-unix/X*; do [ -S "$x" ] && ps -u "$(id -un)" -o comm= | grep -qE 'openbox|lxsession|xfce4-session|mate-session|cinnamon|kwin_x11|gnome-shell|i3' && X=":$(basename "$x" | cut -c2-)" && break; done; fi
if [ -n "$W" ]; then
  command -v wayvnc >/dev/null || { echo "MISSING wayvnc"; exit; }
  echo enable_auth=false > "$D/conf"; export WAYLAND_DISPLAY="$W"
  if wayvnc --help 2>&1 | grep -q -- --unix-socket; then wayvnc -C "$D/conf" -S "$D/ctl" -u "$D/vnc" >"$D/log" 2>&1 & else wayvnc -C "$D/conf" -S "$D/ctl" "unix:$D/vnc" >"$D/log" 2>&1 & fi
elif [ -n "$X" ]; then
  command -v x11vnc >/dev/null || { echo "MISSING x11vnc"; exit; }
  export DISPLAY="$X"; [ -n "$XAUTHORITY" ] || { [ -f "$HOME/.Xauthority" ] && export XAUTHORITY="$HOME/.Xauthority"; }
  x11vnc -display "$X" -unixsock "$D/vnc" -rfbport 0 -no6 -nopw -forever -shared -noipv6 -repeat -quiet >"$D/log" 2>&1 &
else echo NODESKTOP; exit; fi
P=$!; i=0; while [ $i -lt 100 ]; do [ -S "$D/vnc" ] && break; kill -0 $P 2>/dev/null || break; sleep 0.1; i=$((i+1)); done
sleep 0.2; if [ -S "$D/vnc" ] && kill -0 $P 2>/dev/null; then echo "READY $D/vnc $([ -n "$W" ] && echo wayland || echo x11)"; else echo FAILED; tail -n 6 "$D/log"; exit; fi
cat >/dev/null`;

/** Starts sharing. Resolves with { path, stop }, or { missing } / { none } / { failed }. */
async function share(s) {
  const st = await s.pipe(`sh -c ${q(SHARE)}`);
  let text = '';
  st.on('data', d => {
    text += d;
  });
  st.stderr &&
    st.stderr.on('data', d => {
      text += d;
    });
  const ended = new Promise(r => st.on('close', () => r(true)));
  const t = Date.now();
  let over = false;
  ended.then(() => {
    over = true;
  });
  while (!over && !/READY .+\n/.test(text) && Date.now() - t < 20000) {
    await U.sleep(50);
  }
  const m = /READY (\S+) (\w+)\n/.exec(text);
  if (m) {
    return { path: m[1], wayland: m[2] === 'wayland', ended, stop: () => st.end() };
  }
  st.end();
  const miss = /MISSING (\w+)/.exec(text);
  return miss
    ? { missing: miss[1] }
    : /NODESKTOP/.test(text)
      ? { none: true }
      : { failed: text.replace(/^FAILED\n/m, '').trim() };
}

const css = U.asset('desktop.css');
const html = name =>
  `<div id="bar"><b>${U.esc(name)}</b><span id="st" class="dim" role="status">Connecting</span><button class="quiet" id="fit" aria-pressed="true" title="Scale the desktop to this tab">Fit</button><select id="q" aria-label="Picture quality" title="Picture quality"><option value="9">Sharp</option><option value="6">Balanced</option><option value="2">Fast</option></select><button class="quiet" id="clip" aria-pressed="true" title="Copy and paste work in both directions while this is on">Share clipboard</button><button class="quiet" id="type" title="Types your clipboard as key presses. Useful where paste does not work, such as a login screen">Type clipboard</button><button class="quiet" id="cad">Ctrl+Alt+Del</button><button class="quiet" id="max" title="Use the whole window. Double-click the tab to go back">Maximize</button></div><div id="scr"><div id="msg">Connecting</div></div>`;
const script = U.asset('desktop.js');

/** A door on this computer that only this tab can use: a random address, for one page origin, passed on through SSH. */
async function door(connect) {
  const { WebSocketServer } = require('ws');
  const token = crypto.randomBytes(24).toString('hex');
  const srv = http.createServer((q, r) => {
    r.statusCode = 404;
    r.end();
  });
  const wss = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false,
    maxPayload: 32 << 20,
  });
  const live = new Set();
  srv.on('upgrade', (q, sock, head) => {
    let host = '';
    try {
      host = new URL(q.headers.origin).hostname;
    } catch {
      /* no origin, no entry */
    }
    const a = Buffer.from(String(q.url).slice(1));
    const b = Buffer.from(token);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b) || !/(^|\.)localhost$/.test(host)) {
      return sock.destroy();
    }
    wss.handleUpgrade(q, sock, head, async ws => {
      live.add(ws);
      const early = [];
      let st;
      ws.on('message', d =>
        st ? st.write(d) || (ws.pause(), st.once('drain', () => ws.resume())) : early.push(d),
      );
      ws.on('close', () => {
        live.delete(ws);
        st && st.destroy();
      });
      ws.on('error', () => {});
      try {
        st = await connect();
      } catch (e) {
        U.log('Remote desktop:', e);
        return ws.close(1011);
      }
      if (ws.readyState !== 1) {
        return st.destroy();
      }
      for (const d of early) {
        st.write(d);
      }
      st.on('data', d => {
        ws.send(d);
        if (ws.bufferedAmount > 8 << 20) {
          st.pause();
          const t = setInterval(() => {
            if (ws.bufferedAmount < 1 << 20 || ws.readyState !== 1) {
              clearInterval(t);
              st.resume();
            }
          }, 15);
        }
      });
      st.on('end', () => ws.close());
      st.on('close', () => ws.close());
      st.on('error', () => ws.close());
    });
  });
  await new Promise((ok, no) => srv.once('error', no).listen(0, '127.0.0.1', ok));
  return {
    url: `ws://127.0.0.1:${srv.address().port}/${token}`,
    close: () => {
      for (const w of live) {
        w.terminate();
      }
      srv.close();
    },
  };
}

/** Opens the tab. `session` gives the shared SSH connection, `terminal` a terminal on that computer. */
async function show(name, { session, terminal, port }) {
  const id = port ? `${name}:${port}` : name;
  if (open.has(id)) {
    return open.get(id).reveal();
  }
  await session(name);
  const panel = vscode.window.createWebviewPanel(
    'copper.desktop',
    `${name} desktop`,
    vscode.ViewColumn.Active,
    { enableScripts: true },
  );
  const w = panel.webview;
  panel.iconPath = new vscode.ThemeIcon('vm');
  open.set(id, panel);
  let now;
  let job;
  let gone = false;
  const close = () => {
    if (now) {
      now.door.close();
      now.sh && now.sh.stop();
      now = undefined;
    }
  };

  const connect = async () => {
    const s = await session(name);
    let sh;
    if (!port) {
      w.postMessage({ wait: `Starting the desktop on ${name}` });
      sh = await share(s);
      if (sh.missing) {
        w.postMessage({ error: `${name} needs the program ${sh.missing} to share its desktop.` });
        if (
          (await vscode.window.showInformationMessage(
            `Install ${sh.missing} on ${name}? The terminal may ask for its password.`,
            'Install',
          )) === 'Install'
        ) {
          await terminal(
            name,
            `Install ${sh.missing}`,
            `sudo apt-get install -y ${sh.missing} && echo && echo "Done. Press Connect again in the desktop tab."`,
          );
        }
        return;
      }
      if (sh.none) {
        return void w.postMessage({
          error: `No desktop is running on ${name} for this user. Lite and server systems have none. On a Pi with a desktop, turn on Desktop Autologin in "sudo raspi-config" and restart it.`,
        });
      }
      if (!sh.path) {
        return void w.postMessage({
          error: `${name} could not share its desktop. ${/protocol|not supported|screencopy|virtual/i.test(sh.failed) ? 'Its desktop type does not allow this. Turn on Remote Desktop or VNC in its settings, then use "Connect to a VNC Server" in the Pi panel.' : ''}\n${sh.failed.split('\n').pop()}`,
        });
      }
    }
    if (gone) {
      return sh && sh.stop();
    }
    const mine = (now = { sh, door: await door(() => (sh ? s.socket(sh.path) : s.tcp(port))) });
    if (sh) {
      sh.ended.then(() => {
        if (now === mine) {
          close();
        }
      });
    }
  };

  /** Starts sharing when needed. Two requests at once share one start. */
  const go = fresh =>
    (job ||= (async () => {
      await null;
      /* so that job is set before it is cleared */ try {
        if (fresh) {
          close();
        }
        if (!now) {
          await connect();
        }
        if (now) {
          w.postMessage({ url: now.door.url, wayland: now.sh && now.sh.wayland });
        }
      } catch (e) {
        w.postMessage({ error: e.message });
      } finally {
        job = undefined;
      }
    })());
  w.onDidReceiveMessage(async m => {
    if (m.ready) {
      await go();
    }
    if (m.again) {
      await go(true);
    }
    if (m.max) {
      await vscode.commands.executeCommand('core.toggleMaximized');
    }
    if (m.clip) {
      const t = await vscode.env.clipboard.readText();
      w.postMessage(
        m.clip === 'type' ? { type: t.slice(0, 5000) } : { sync: t.length > MAX_CLIP ? '' : t },
      );
    }
    if (typeof m.copied === 'string' && m.copied && m.copied.length <= MAX_CLIP) {
      await vscode.env.clipboard.writeText(m.copied);
    }
  });
  panel.onDidDispose(() => {
    gone = true;
    open.delete(id);
    close();
  });
  w.html = U.page(
    html(name),
    fs.readFileSync(path.join(U.ctx.extensionPath, 'media', 'novnc.js'), 'utf8') + '\n;' + script,
    css,
    'ws://127.0.0.1:*',
  );
}

module.exports = { show, share, door };
