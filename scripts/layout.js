// The parts of the window that Copper arranges its own way: the settings chip at the top right, the strip for a
// minimized panel, and the file settings in the settings menu. patch-theia.cjs adds this file after popup.js.
let copperArranged;

function arrangeCopper({ commands, shell, menus, toolbars }) {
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
      button('codicon codicon-chevron-up', '', 'Open the panel again', () =>
        shell.expandBottomPanel(),
      ),
      ...widgets.map(w =>
        button(w.title.iconClass, w.title.label, `Open ${w.title.label}`, () => {
          shell.expandBottomPanel();
          shell.activateWidget(w.id);
        }),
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
