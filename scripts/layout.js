// The parts of the window that Copper arranges its own way: the settings chip at the top right, the strip for a
// minimized panel, and the file settings in the settings menu. patch-theia.cjs adds this file after popup.js.
let copperArranged;

function arrangeCopper({ commands, shell, menus, toolbars, widgets, app, keys }) {
  if (copperArranged) {
    return;
  }
  copperArranged = true;

  // Settings and accounts sit at the top right instead of the bottom of the side bar. macOS has no bar there: its menu
  // is at the top of the screen.
  if (!/Mac/.test(navigator.platform)) {
    const chip = shell.leftPanelHandler.bottomMenu;
    chip.addClass('copper-chip');
    shell.topPanel.addWidget(chip);
  }

  // What the bottom bar used to show about the open file.
  const file = [...MANAGE_MENU, '0_copper_file'];
  menus.registerMenuAction(file, {
    commandId: 'textEditor.change.encoding',
    label: 'File Encoding...',
    order: '1',
  });
  menus.registerMenuAction(file, {
    commandId: 'textEditor.commands.configIndentation',
    label: 'Indentation...',
    order: '2',
  });
  menus.registerMenuAction(file, {
    commandId: 'textEditor.commands.configEol',
    label: 'Line Endings...',
    order: '3',
  });

  // The same button in both places where people look for settings.
  for (const [menu, order] of [
    [[...MANAGE_MENU, '9_copper_update'], '1'],
    [[...CommonMenus.FILE_SETTINGS_SUBMENU, '9_copper_update'], '1'],
  ]) {
    menus.registerMenuAction(menu, {
      commandId: 'copper.update.check',
      label: 'Check for Updates...',
      order,
    });
  }

  // Sign-ins that are still missing. Accounts that are there come below, with their own way out. Copilot has a sign-in of
  // its own, so with only that one the other says what it is for.
  for (const [label, commandId, when] of [
    ['Claude', 'copper.claude.signin', '!copper.claude.signedIn'],
    ['GitHub', 'copper.github.signin', '!copper.github.signedIn && !copper.copilot.signedIn'],
    [
      'GitHub for Pull Requests',
      'copper.github.signin',
      '!copper.github.signedIn && copper.copilot.signedIn',
    ],
  ]) {
    menus.registerMenuAction([...ACCOUNTS_MENU, '0_copper_signin'], {
      commandId,
      label: `Sign In to ${label}...`,
      order: label,
      when,
    });
  }

  addOutlineButton({ commands, shell, toolbars, widgets, app });
  addTodoButton({ commands, shell, toolbars, keys });

  // The panel with the terminals shrinks to a strip. Everything in it keeps running.
  const panel = shell.bottomPanel;
  const inPanel = widget => !!widget && shell.getAreaFor(widget) === 'bottom';
  commands.registerCommand(
    { id: 'copper.panel.minimize', label: 'Minimize Panel' },
    { execute: () => shell.collapseBottomPanel(), isVisible: inPanel, isEnabled: inPanel },
  );
  toolbars.registerItem({
    id: 'copper.panel.minimize',
    command: 'copper.panel.minimize',
    icon: 'codicon codicon-chevron-down',
    tooltip: 'Minimize to a strip. Everything keeps running.',
    priority: 1000,
  });

  const strip = new LuminoWidget();
  strip.id = 'copper-strip';
  strip.hide();
  shell.layout.insertWidget(shell.layout.widgets.indexOf(shell.statusBar), strip);

  const button = (icon, text, tooltip, open) => {
    const b = document.createElement('button');
    const i = document.createElement('i');
    i.className = icon;
    b.append(i, text);
    b.title = tooltip;
    b.onclick = open;
    return b;
  };
  const draw = () => {
    const widgets = [...panel.widgets()];
    strip.setHidden(!panel.isHidden || !widgets.length);
    if (strip.isHidden) {
      return;
    }
    strip.node.replaceChildren(
      ...widgets.map(w =>
        button(w.title.iconClass, w.title.label, `Open ${w.title.label}`, () => {
          shell.expandBottomPanel();
          shell.activateWidget(w.id);
        }),
      ),
      // at the right, where the button to minimize was
      button('codicon codicon-chevron-up', '', 'Open the panel again', () =>
        shell.expandBottomPanel(),
      ),
    );
  };
  const watch = widget => {
    widget.title.changed.disconnect(draw);
    widget.title.changed.connect(draw);
  };
  for (const name of ['expandBottomPanel', 'collapseBottomPanel']) {
    const original = shell[name];
    shell[name] = function (...args) {
      const result = original.apply(this, args);
      draw();
      return result;
    };
  }
  panel.widgetAdded.connect((_, widget) => {
    watch(widget);
    draw();
  });
  panel.widgetRemoved.connect(draw);
  for (const widget of panel.widgets()) {
    watch(widget);
  }
  draw();
}

/** The outline of a file, as a small list below its button in the row with the run button. */
function addOutlineButton({ commands, shell, toolbars, widgets, app }) {
  const id = 'copper.outline';
  const docked = () => [...shell.widgets].some(w => w.id === 'outline-view' && w.isAttached);
  let pressed;
  let close;
  window.addEventListener(
    'pointerdown',
    e => {
      pressed = e.target instanceof Element && e.target.closest(`[id="${id}"]`);
    },
    true,
  );

  const open = async () => {
    if (docked()) {
      await shell.activateWidget('outline-view'); // it was put in a side bar with View > Outline
      return;
    }
    const widget = await widgets.getOrCreateWidget('outline-view');
    const button =
      pressed && pressed.isConnected
        ? pressed
        : [...document.querySelectorAll(`[id="${id}"]`)].find(b => b.offsetParent);
    const editor = shell.currentWidget;
    const box = document.createElement('div');
    box.className = 'copper-outline';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Outline');
    document.body.append(box);
    const place = () => {
      const r = button ? button.getBoundingClientRect() : { right: innerWidth - 60, bottom: 70 };
      box.style.top = `${r.bottom + 6}px`;
      box.style.left = `${Math.max(8, Math.min(r.right, innerWidth - 8) - box.offsetWidth)}px`;
      const rows = Math.max(3, Math.min(16, widget.rows ? widget.rows.size : 3));
      box.style.height = `${Math.min(rows * 22 + 14, innerHeight - r.bottom - 40)}px`;
    };
    place();
    widget.hide();
    LuminoWidget.attach(widget, box);
    widget.show();
    widget.activate();
    const grows = widget.model.onChanged(() => setTimeout(place, 60));
    setTimeout(place, 60);

    const outside = e => {
      if (!box.contains(e.target) && !(button && button.contains(e.target))) {
        close();
      }
    };
    const back = () => {
      close();
      if (editor && !editor.isDisposed) {
        shell.activateWidget(editor.id);
      }
    };
    const key = e => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        back();
      } else if (e.key === 'Enter') {
        setTimeout(back, 100);
      }
    };
    // A click on a name goes there. The arrow in front of it only opens or closes that part.
    const picked = e => {
      if (e.target.closest('.theia-TreeNode') && !e.target.closest('.theia-ExpansionToggle')) {
        setTimeout(back, 100);
      }
    };
    close = () => {
      close = undefined;
      grows.dispose();
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('resize', place);
      if (widget.isAttached) {
        widget.hide();
        LuminoWidget.detach(widget);
        widget.show();
      }
      box.remove();
    };
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('resize', place);
    box.addEventListener('keydown', key, true);
    box.addEventListener('click', picked, true); // the list keeps clicks to itself
  };

  const inEditor = widget => !!widget && !!widget.editor;
  commands.registerCommand(
    { id, label: 'Outline' },
    {
      execute: () => (close ? close() : open()),
      isVisible: inEditor,
      isEnabled: inEditor,
    },
  );
  toolbars.registerItem({
    id,
    command: id,
    icon: 'codicon codicon-symbol-class',
    tooltip: 'Outline: the functions and classes in this file',
    priority: 0,
  });

  // Windows from before 0.5.2 still have the outline in the right column. Take it out once.
  app.reachedState('initialized_layout').then(() => {
    try {
      if (localStorage.getItem('copper.outline') === 'button') {
        return;
      }
      localStorage.setItem('copper.outline', 'button');
    } catch {
      /* does it at every start */
    }
    if (shell.getWidgets('right').some(w => w.id === 'outline-view')) {
      shell.closeWidget('outline-view');
    }
  });
}
