// Added to Theia's webviews-main.js by patch-theia.cjs. Panels whose type starts with "copper.popup." open as a window in front of
// the app instead of a tab. Clicking a side button named in COPPER_BUTTONS opens the popup instead of the side panel.
const COPPER_BUTTONS = {
  'copper-envs': 'copper.env.reveal',
  'shell-tab-scm-view-container': 'copper.git.open',
};
// Types with "float" in the name do not cover the app: they can be moved, resized and used beside the code.
const isCopperPopup = widget => /(^|-)copper\.popup\./.test(String(widget.viewType || ''));

function showCopperPopup(widget) {
  if (widget.copperPopup) {
    widget.activate();
    return;
  }
  const before = document.activeElement;
  const back = document.createElement('div');
  const box = document.createElement('div');
  const head = document.createElement('div');
  const title = document.createElement('h2');
  const x = document.createElement('button');
  const body = document.createElement('div');
  back.className = 'copper-popup';
  box.className = 'copper-popup-box';
  head.className = 'copper-popup-head';
  body.className = 'copper-popup-body';
  x.className = 'codicon codicon-close';
  x.title = 'Close (Esc)';
  x.setAttribute('aria-label', 'Close');
  title.textContent = widget.title.label;
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', widget.title.label);
  head.append(title, x);
  box.append(head, body);
  back.append(box);
  document.body.append(back);
  widget.copperPopup = back;
  const close = () => widget.isDisposed || widget.dispose();
  const key = e => {
    if (
      e.key === 'Escape' &&
      !back.classList.contains('float') &&
      !e.defaultPrevented &&
      !document.querySelector('.dialogOverlay') &&
      back.contains(e.target)
    ) {
      e.stopPropagation();
      close();
    }
  };
  x.addEventListener('click', close);
  back.addEventListener('mousedown', e => {
    if (e.target === back && !back.classList.contains('float')) {
      e.preventDefault();
      close();
    }
  });
  back.addEventListener('keydown', key);
  widget.title.changed.connect(() => {
    title.textContent = widget.title.label;
  });
  if (/\.float\./.test(widget.viewType)) {
    floatCopperPopup(back, box, head, x);
  }
  if (/\.wide\./.test(widget.viewType)) {
    box.classList.add('wide');
  }
  LuminoWidget.attach(widget, body);
  widget.show();
  const size = new ResizeObserver(() => {
    if (widget.isAttached) {
      MessageLoop.sendMessage(widget, LuminoWidget.ResizeMessage.UnknownSize);
    }
  });
  size.observe(body);
  widget.disposed.connect(() => {
    size.disconnect();
    back.remove();
    if (before && before.isConnected && before.focus) {
      before.focus();
    }
  });
  widget.activate();
}

/** A window that is dragged by its title and resized at every edge. It remembers its place. */
function floatCopperPopup(back, box, head, close) {
  back.classList.add('float');
  box.setAttribute('aria-modal', 'false');
  const key = 'copper.float';
  const min = [420, 300];
  let r;
  let full = false;
  try {
    r = JSON.parse(localStorage.getItem(key));
  } catch {
    /* start in the middle */
  }
  if (!r || r.length !== 4 || !r.every(Number.isFinite)) {
    const w = Math.min(980, innerWidth * 0.8);
    const h = Math.min(680, innerHeight * 0.8);
    r = [(innerWidth - w) / 2, (innerHeight - h) / 2, w, h];
  }
  const fit = () => {
    r[2] = Math.max(min[0], Math.min(r[2], innerWidth));
    r[3] = Math.max(min[1], Math.min(r[3], innerHeight));
    r[0] = Math.max(120 - r[2], Math.min(r[0], innerWidth - 120));
    r[1] = Math.max(0, Math.min(r[1], innerHeight - 48));
    const q = full ? [0, 36, innerWidth, innerHeight - 36] : r;
    ['left', 'top', 'width', 'height'].forEach((k, i) => {
      box.style[k] = q[i] + 'px';
    });
  };

  const drag = (e, move) => {
    if (e.button) {
      return;
    }
    e.preventDefault();
    const from = [...r];
    const x = e.clientX;
    const y = e.clientY;
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    box.classList.add('moving');
    const go = m => {
      move(from, m.clientX - x, m.clientY - y);
      fit();
    };

    const end = () => {
      el.removeEventListener('pointermove', go);
      box.classList.remove('moving');
      try {
        localStorage.setItem(key, JSON.stringify(r));
      } catch {
        /* not kept */
      }
    };
    el.addEventListener('pointermove', go);
    el.addEventListener('lostpointercapture', end, { once: true });
  };
  head.addEventListener('pointerdown', e => {
    if (!full && !e.target.closest('button')) {
      drag(e, (f, dx, dy) => {
        r[0] = f[0] + dx;
        r[1] = f[1] + dy;
      });
    }
  });
  for (const d of ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']) {
    const h = document.createElement('div');
    h.className = 'copper-popup-edge ' + d;
    h.addEventListener('pointerdown', e =>
      drag(e, (f, dx, dy) => {
        if (d.includes('e')) {
          r[2] = Math.max(min[0], f[2] + dx);
        }
        if (d.includes('s')) {
          r[3] = Math.max(min[1], f[3] + dy);
        }
        if (d.includes('w')) {
          r[2] = Math.max(min[0], f[2] - dx);
          r[0] = f[0] + f[2] - r[2];
        }
        if (d.includes('n')) {
          r[3] = Math.max(min[1], f[3] - dy);
          r[1] = f[1] + f[3] - r[3];
        }
      }),
    );
    box.append(h);
  }
  const big = document.createElement('button');
  big.className = 'codicon codicon-chrome-maximize';
  big.title = 'Maximize';
  big.setAttribute('aria-label', 'Maximize');
  const toggle = () => {
    full = !full;
    box.classList.toggle('full', full);
    big.className = 'codicon codicon-chrome-' + (full ? 'restore' : 'maximize');
    big.title = full ? 'Restore' : 'Maximize';
    fit();
  };
  big.addEventListener('click', toggle);
  head.insertBefore(big, close);
  head.addEventListener('dblclick', e => {
    if (!e.target.closest('button')) {
      toggle();
    }
  });
  const again = () => {
    if (back.isConnected) {
      fit();
    } else {
      window.removeEventListener('resize', again);
    }
  };
  window.addEventListener('resize', again);
  close.title = 'Close';
  fit();
}

/** A click is never lost: before Copper's extension is up it waits, and if there is no answer it says so and offers a way out. */
let copperNote;

function sayCopper(text, button, act) {
  if (copperNote) {
    copperNote.remove();
    copperNote = undefined;
  }
  if (!text) {
    return;
  }
  const n = (copperNote = document.createElement('div'));
  const t = document.createElement('span');
  n.className = 'copper-note';
  n.setAttribute('role', 'status');
  t.textContent = text;
  n.append(t);
  if (button) {
    const b = document.createElement('button');
    b.className = 'theia-button main';
    b.textContent = button;
    b.addEventListener('click', act);
    const x = document.createElement('button');
    x.className = 'codicon codicon-close';
    x.setAttribute('aria-label', 'Close');
    x.addEventListener('click', () => sayCopper());
    n.append(b, x);
  }
  document.body.append(n);
}

let copperAsk = 0;

async function runCopper(commands, command) {
  const mine = ++copperAsk;
  const stuck = () => {
    if (mine === copperAsk) {
      sayCopper("Copper's tools are not answering.", 'Reload window', () =>
        commands.executeCommand('view.reload'),
      );
    }
  };
  if (!globalThis.copperUp) {
    sayCopper('Copper is still starting. This opens in a moment.');
    const up = await new Promise(ok => {
      const end = Date.now() + 20000;
      const i = setInterval(() => {
        if (globalThis.copperUp || Date.now() > end) {
          clearInterval(i);
          ok(globalThis.copperUp);
        }
      }, 100);
    });
    if (mine !== copperAsk) {
      return;
    }
    if (!up) {
      return stuck();
    }
    sayCopper();
  }
  const slow = setTimeout(stuck, 8000);
  try {
    await commands.executeCommand(command);
    if (mine === copperAsk) {
      sayCopper();
    }
  } catch (e) {
    console.error(e);
    stuck();
  } finally {
    clearTimeout(slow);
  }
}

let copperButtons;

function watchCopperButtons(commands, shell, hover) {
  if (copperButtons) {
    return;
  }
  copperButtons = true;
  shell.leftPanelHandler.addTopMenu({
    id: 'copper-home',
    iconClass: 'codicon codicon-home copper-home',
    title: 'Home',
    menuPath: ['copper-home'],
    order: 0,
  });
  let at = 0;
  const pick = e => {
    if (
      e.target instanceof Element &&
      e.button === 0 &&
      e.target.closest('.theia-sidebar-menu-item')?.querySelector('.copper-home')
    ) {
      return 'copper.home';
    }
    const tab =
      e.target instanceof Element &&
      e.button === 0 &&
      e.target.closest('.theia-app-sides .lm-TabBar-tab');

    const id =
      tab && Object.keys(COPPER_BUTTONS).find(k => tab.id === k || tab.id.endsWith('.' + k));
    return id && COPPER_BUTTONS[id];
  };
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
    window.addEventListener(
      type,
      e => {
        const command = pick(e);
        if (!command) {
          return;
        }
        e.preventDefault();
        e.stopImmediatePropagation();
        if (type === 'click') {
          hover.cancelHover();
        }
        if (type === 'click' && Date.now() - at > 300) {
          at = Date.now();
          runCopper(commands, command);
        }
      },
      true,
    );
  }
}
