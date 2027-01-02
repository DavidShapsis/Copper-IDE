// Small memory and CPU fixes to Theia, applied before every build. Each one checks that the code still looks as expected.
const fs = require('fs');
const path = require('path');
const T = path.join(__dirname, '../node_modules/@theia');

function patch(file, from, to) {
  const f = path.join(T, file);
  const s = fs.readFileSync(f, 'utf8');
  if (s.includes(to)) {
    return;
  }
  if (s.split(from).length !== 2) {
    throw new Error(`Theia changed, so this fix needs a new look: ${file}`);
  }
  fs.writeFileSync(
    f,
    s.replace(from, () => to),
  );
}

// Keeps schemas as objects. Theia turned the 5 MB settings schema into text four times on every change and kept all copies.
patch(
  'core/lib/browser/json-schema-store.js',
  'return this._schemas.get(uri.toString());',
  "const schema = this._schemas.get(uri.toString()); return schema === undefined || typeof schema === 'string' ? schema : JSON.stringify(schema);",
);
patch(
  'core/lib/browser/json-schema-store.js',
  "this._schemas.set(uri.toString(), typeof schema === 'string' ? schema : JSON.stringify(schema));",
  'this._schemas.set(uri.toString(), schema);',
);
// Loads a panel's page when the panel is first shown. Theia started a browser process for panels that were never opened.
patch(
  'plugin-ext/lib/main/browser/webview/webview.js',
  'super.onBeforeAttach(msg);\n        this.doShow();',
  'super.onBeforeAttach(msg);\n        let hidden = false; for (let w = this; w; w = w.parent) hidden = hidden || w.isHidden;\n        if (!hidden) this.doShow();',
);
// Checks terminal output once it pauses, not after every burst.
patch(
  'plugin-ext/lib/main/browser/terminal-main.js',
  'this.extProxy.$reportOutputMatch(observerId, result.map(value => value));\n            }\n        });',
  'this.extProxy.$reportOutputMatch(observerId, result.map(value => value));\n            }\n        }, 120);',
);
// Ctrl+` brings the terminal tab forward. The first press used to open the panel with Problems in front of it.
patch(
  'terminal/lib/browser/terminal-frontend-contribution.js',
  "this.shell.expandPanel('bottom');\n            terminals[0].activate();",
  "this.shell.expandPanel('bottom');\n            this.shell.bottomPanel.activateWidget(terminals.find(t => t.isVisible) ?? terminals[0]);",
);
// JSON support starts from the Copper extension when a JSON file is on screen, not for the settings file that stays open in the background.
for (const p of ['json-language-features', 'configuration-editing', 'npm']) {
  const f = path.join(__dirname, '../plugins', p, 'package.json');
  const d = JSON.parse(fs.readFileSync(f, 'utf8'));
  d.activationEvents = d.activationEvents.filter(e => !/^onLanguage:(jsonc?|snippets)$/.test(e));
  fs.writeFileSync(f, JSON.stringify(d));
}
// The question about a new folder, in Copper's words. The choices do the same as before.
for (const [from, to] of [
  ["No, I don't trust the authors", 'No, keep it restricted'],
  ['Yes, I trust the authors', 'Yes, trust this folder'],
  ['Do you trust the authors of the files in this folder?', 'Do you trust this folder?'],
]) {
  const q = from.includes("'") ? '"' : "'";
  patch(
    'workspace/lib/browser/workspace-trust-dialog.js',
    `nls.localizeByDefault(${q}${from}${q})`,
    `'${to}'`,
  );
}
// Copper windows that open in front of the app, see popup.js.
{
  const f = path.join(T, 'plugin-ext/lib/main/browser/webviews-main.js');
  const W = 'plugin-ext/lib/main/browser/webviews-main.js';
  const mark = '// COPPER POPUP\n';
  const s = fs.readFileSync(f, 'utf8').split(mark)[0];
  fs.writeFileSync(
    f,
    s.trimEnd() +
      '\n' +
      mark +
      ['popup.js', 'layout.js', 'todo.js']
        .map(x => fs.readFileSync(path.join(__dirname, x), 'utf8'))
        .join('\n'),
  );
  patch(
    W,
    "import debounce from '@theia/core/shared/lodash.debounce';",
    "import { Widget as LuminoWidget } from '@theia/core/shared/@lumino/widgets';\nimport { MessageLoop } from '@theia/core/shared/@lumino/messaging';\nimport { CommandRegistry } from '@theia/core/lib/common/command';\nimport { HoverService } from '@theia/core/lib/browser/hover-service';\nimport { ContextKeyService } from '@theia/core/lib/browser/context-key-service';\nimport { ACCOUNTS_MENU, MANAGE_MENU, MenuModelRegistry } from '@theia/core/lib/common/menu';\nimport { CommonMenus } from '@theia/core/lib/browser/common-menus';\nimport { FrontendApplicationStateService } from '@theia/core/lib/browser/frontend-application-state';\nimport { TabBarToolbarRegistry } from '@theia/core/lib/browser/shell/tab-bar-toolbar';\nimport debounce from '@theia/core/shared/lodash.debounce';",
  );
  patch(
    W,
    'this.shell = container.get(ApplicationShell);',
    'this.shell = container.get(ApplicationShell);\n        watchCopperButtons(container.get(CommandRegistry), this.shell, container.get(HoverService));\n        arrangeCopper({ commands: container.get(CommandRegistry), shell: this.shell, menus: container.get(MenuModelRegistry), toolbars: container.get(TabBarToolbarRegistry), widgets: container.get(WidgetManager), app: container.get(FrontendApplicationStateService), keys: container.get(ContextKeyService) });',
  );
  patch(
    W,
    'addOrReattachWidget(widget, showOptions) {',
    'addOrReattachWidget(widget, showOptions) {\n        if (isCopperPopup(widget)) { showCopperPopup(widget); return; }',
  );
  patch(
    W,
    'if (!widget || widget.isDisposed) {\n            return;\n        }',
    'if (!widget || widget.isDisposed) {\n            return;\n        }\n        if (isCopperPopup(widget)) { showCopperPopup(widget); return; }',
  );
}
// Lets the notebook toolbar take the Restart button.
patch(
  'plugin-ext/lib/main/browser/menus/vscode-theia-menu-mappings.js',
  "    'terminal/context',\n    'terminal/title/context'\n];",
  "    'terminal/context',\n    'notebook/toolbar',\n    'copper/tools',\n    'terminal/title/context'\n];",
);
patch(
  'plugin-ext/lib/main/browser/menus/vscode-theia-menu-mappings.js',
  'codeToTheiaMappings = new Map([',
  "codeToTheiaMappings = new Map([\n    ['notebook/toolbar', [['notebook', 'toolbar']]],\n    ['copper/tools', [['menubar', '8_copper']]],",
);
// The run button follows the cell: it stayed on Stop until the next click.
patch(
  'notebook/lib/browser/service/notebook-context-manager.js',
  "NOTEBOOK_CELL_EXECUTION_STATE, e.changed?.state ?? 'idle');",
  "NOTEBOOK_CELL_EXECUTION_STATE, e.changed?.state ?? 'idle');\n                this.scopedStore.setContext('copperCellRun', this.copperRuns = (this.copperRuns ?? 0) + 1);",
);
// A section opened for the first time gets a useful height instead of two rows.
patch(
  'core/lib/browser/view-container.js',
  'fullSize = Math.max((part.uncollapsedSize || 0) - this.options.headerSize, part.minSize);',
  'fullSize = Math.max((part.uncollapsedSize > 60 ? part.uncollapsedSize : Math.min(260, this.parent.node.offsetHeight / 3)) - this.options.headerSize, part.minSize);',
);
// Faster start: the settings list of each language ([python], [java], ...) is built when something reads it, not for all languages at every start.
patch(
  'core/lib/common/preferences/preference-schema-service.js',
  `            schema.properties[\`[\${overrideIdentifier}]\`] = overrideSchema;
            for (const [key, property] of this.properties.entries()) {
                if (property.overridable && this.isValidInScope(key, scope)) {
                    overrideSchema.properties[key] = { ...property, default: this.getDefaultValue(key, overrideIdentifier) };
                }
            }`,
  `            schema.properties[\`[\${overrideIdentifier}]\`] = overrideSchema;
            const build = () => {
                const all = {};
                for (const [key, property] of this.properties.entries()) {
                    if (property.overridable && this.isValidInScope(key, scope)) {
                        all[key] = { ...property, default: this.getDefaultValue(key, overrideIdentifier) };
                    }
                }
                Object.defineProperty(overrideSchema, 'properties', { value: all, enumerable: true, configurable: true, writable: true });
                return all;
            };
            Object.defineProperty(overrideSchema, 'properties', { get: build, enumerable: true, configurable: true });`,
);
patch(
  'core/lib/common/preferences/preference-schema-service.js',
  `                overrideSchema.properties[key] = { ...property, default: this.getDefaultValue(key, overrideIdentifier) };
            }
        }
    }
    `,
  `                if (!Object.getOwnPropertyDescriptor(overrideSchema, 'properties').get) overrideSchema.properties[key] = { ...property, default: this.getDefaultValue(key, overrideIdentifier) };
            }
        }
    }
    `,
);
patch(
  'core/lib/common/preferences/preference-schema-service.js',
  '                        delete value.properties[key];',
  "                        if (!Object.getOwnPropertyDescriptor(value, 'properties').get) delete value.properties[key];",
);
// Faster start: the Keyboard Shortcuts page fills its list when it is opened. It did so at every start, although it was closed.
patch(
  'keymaps/lib/browser/keybindings-widget.js',
  '        this.updateItemsAndRerender = debounce(() => {\n            this.items',
  '        this.updateItemsAndRerender = debounce(() => {\n            if (!this.isAttached) return;\n            this.items',
);
patch(
  'keymaps/lib/browser/keybindings-widget.js',
  '    onAfterAttach(msg) {\n        super.onAfterAttach(msg);\n',
  '    onAfterAttach(msg) {\n        super.onAfterAttach(msg);\n        this.updateItemsAndRerender();\n',
);
// The Tools menu, filled by plugins/copper.
patch(
  'core/lib/browser/common-frontend-contribution.js',
  "registry.registerSubmenu(CommonMenus.HELP, nls.localizeByDefault('Help'));",
  "registry.registerSubmenu(CommonMenus.HELP, nls.localizeByDefault('Help'));\n        registry.registerSubmenu(['menubar', '8_copper'], 'Tools');",
);
// Lets Copper look at problems before they are shown, and lets its note about Pi-only imports open the right file.
patch(
  'plugin-ext/lib/plugin/languages/diagnostics.js',
  '    setDiagnosticsForUri(uri, diagnostics) {\n',
  '    setDiagnosticsForUri(uri, diagnostics) {\n        if (globalThis.copperProblems) diagnostics = globalThis.copperProblems(this.collectionName, uri, diagnostics);\n',
);
patch(
  'plugin-ext/lib/plugin/languages/diagnostics.js',
  '    setDiagnostics(entries) {\n',
  '    setDiagnostics(entries) {\n        if (globalThis.copperProblems) entries = entries.map(([u, d]) => [u, globalThis.copperProblems(this.collectionName, u, d)]);\n',
);
patch(
  'markers/lib/browser/marker-tree.js',
  '            uri: parent.uri,\n            marker\n',
  "            uri: parent.uri.scheme === 'copper-pi' && marker.data.relatedInformation?.length ? new URI(marker.data.relatedInformation[0].location.uri) : parent.uri,\n            marker\n",
);
patch(
  'markers/lib/browser/marker-tree.js',
  '            existing.marker = marker;\n',
  "            existing.marker = marker;\n            if (parent.uri.scheme === 'copper-pi' && marker.data.relatedInformation?.length) existing.uri = new URI(marker.data.relatedInformation[0].location.uri);\n",
);
// Faint hints such as "not accessed" stay in the editor and out of the Problems list, as in VS Code.
patch(
  'markers/lib/browser/marker-tree.js',
  '        const existing = this.getNode(id);\n        const markers = this.markerManager.findMarkers({ uri });',
  "        const existing = this.getNode(id);\n        const markers = this.markerManager.findMarkers({ uri }).filter(m => m.data?.severity !== 4 || uri.scheme === 'copper-pi');",
);
patch(
  'markers/lib/browser/marker-tree.js',
  '                const existing = this.getNode(id);\n                const markers = this.markerManager.findMarkers({ uri });',
  "                const existing = this.getNode(id);\n                const markers = this.markerManager.findMarkers({ uri }).filter(m => m.data?.severity !== 4 || uri.scheme === 'copper-pi');\n                if (!markers.length) continue;",
);
// The Pi note is a note, not a thumbs up, and it has no folder.
patch(
  'markers/lib/browser/problem/problem-widget.js',
  "default: return `${codicon('thumbsup')} hint`;",
  "default: return `${codicon('info')} hint`;",
);
patch(
  'markers/lib/browser/problem/problem-widget.js',
  '        const description = this.toNodeDescription(node);\n        // Use',
  "        const description = node.uri.scheme === 'copper-pi' ? 'not a problem on this computer' : this.toNodeDescription(node);\n        // Use",
);
// The loading screen stays until Copper's own extension answers, so every button works from the first moment. A question on screen ends the wait, and so do 15 seconds.
patch(
  'plugin-ext/lib/main/browser/command-registry-main.js',
  '    $registerHandler(id) {\n',
  "    $registerHandler(id) {\n        if (id === 'copper.home') { globalThis.copperUp = true; globalThis.copperReady?.(); }\n",
);
patch(
  'plugin-ext/lib/main/browser/command-registry-main.js',
  '    $unregisterHandler(id) {\n',
  "    $unregisterHandler(id) {\n        if (id === 'copper.home') globalThis.copperUp = false;\n",
);
patch(
  'core/lib/electron-browser/window/electron-frontend-application-state.js',
  '        window.electronTheiaCore.applicationStateChanged(state);',
  `        const tell = () => { window.electronTheiaCore.applicationStateChanged(state); if (state === 'ready') globalThis.copperReveal?.(); };
        if (state !== 'ready' || globalThis.copperUp) return tell();
        let told = false; const eyes = new MutationObserver(() => { if (document.querySelector('.dialogOverlay')) go(); }), go = () => { if (told) return; told = true; eyes.disconnect(); clearTimeout(late); tell(); }, late = setTimeout(go, 15000);
        globalThis.copperReady = go; eyes.observe(document.body, { childList: true, subtree: true }); if (document.querySelector('.dialogOverlay')) go();`,
);
// The loading screen inside the window goes away at that same moment. On Linux it is the only one, so there it stays a moment even on a fast computer.
patch(
  'core/lib/browser/frontend-application.js',
  `            window.requestAnimationFrame(() => {
                startupElem.classList.add('theia-hidden');
                const preloadStyle = window.getComputedStyle(startupElem);
                const transitionDuration = parseCssTime(preloadStyle.transitionDuration, 0);
                window.setTimeout(() => this.removeStartupIndicator(startupElem), transitionDuration);
                resolve();
            });`,
  `            globalThis.copperReveal = () => {
                const first = /Linux/.test(navigator.platform) && performance.getEntriesByType('navigation')[0]?.type === 'navigate';
                window.setTimeout(() => {
                    startupElem.classList.add('theia-hidden');
                    const transitionDuration = parseCssTime(window.getComputedStyle(startupElem).transitionDuration, 0);
                    window.setTimeout(() => this.removeStartupIndicator(startupElem), transitionDuration);
                }, first ? Math.max(0, 1300 - performance.now()) : 0);
            };
            window.requestAnimationFrame(() => resolve());`,
);
// On Linux the window opens at once with the loading screen in it, and the app loads behind the same picture.
patch(
  'core/lib/electron-main/electron-main-application.js',
  'if (this.isShowWindowEarly() || this.isShowSplashScreen()) {',
  "if (this.isShowWindowEarly() || this.isShowSplashScreen() || process.platform === 'linux') {",
);
patch(
  'core/lib/electron-main/electron-main-application.js',
  '                this.initialWindow = await this.createWindow({ ...options });\n',
  `                this.initialWindow = await this.createWindow({ ...options });
                if (process.platform === 'linux') this.initialWindow.loadFile(path.join(this.globals.THEIA_APP_PROJECT_PATH, 'resources/splash.html'), { hash: 'full' }).catch(() => { });
`,
);
// The window waits for one signal that its first picture is drawn. If that gets lost, it would stay hidden for good.
patch(
  'core/lib/electron-main/theia-electron-window.js',
  "this._window.once('ready-to-show', () => this._window.show());",
  `const show = () => {
            clearTimeout(late);
            if (!this._window.isDestroyed() && !this._window.isVisible()) this._window.show();
        };
        const late = setTimeout(show, 5000);
        this._window.once('ready-to-show', show);`,
);
// The outline opens from a button above the editor (see layout.js), so it no longer takes a column of its own.
patch(
  'outline-view/lib/browser/outline-view-contribution.js',
  '        await this.openView();\n',
  '        // Copper opens it from the editor.\n',
);
// Every commit and push of the built-in git support passes the secret check first, see plugins/copper/src/secrets.js.
patch(
  '../../plugins/git/dist/main.js',
  'async push(e,t,i=!1,n=!1,r,o=!1){const a=["push"];',
  'async push(e,t,i=!1,n=!1,r,o=!1){await globalThis.copperBeforePush?.(this.repositoryRoot,t);const a=["push"];',
);
patch(
  '../../plugins/git/dist/main.js',
  'async commit(e,t=Object.create(null)){const i=["commit","--quiet"],n={};',
  'async commit(e,t=Object.create(null)){await globalThis.copperBeforeCommit?.(this.repositoryRoot,t);const i=["commit","--quiet"],n={};',
);
// The bottom bar leaves out what is rarely needed there. The settings menu has the file settings, and the Git window the rest.
patch(
  'core/lib/browser/status-bar/status-bar.js',
  '    async setElement(id, entry) {\n',
  '    async setElement(id, entry) {\n        if (/^(editor-status-(cursor-position|encoding|eol|tabbing-config)|scm\\.status\\.\\d+|bottom-panel-toggle)$/.test(id)) return;\n',
);
// Its right side is in groups, and resources/look/copper.css draws a line between them.
patch(
  'core/lib/browser/status-bar/status-bar.js',
  '        await this.ready;\n        this.viewModel.set(id, entry);',
  `        // Copper: at the right, Claude and Copilot are next to each other, then Python, then the notifications
        if (entry.alignment === StatusBarAlignment.RIGHT) {
            const say = \`\${entry.command ?? ''} \${entry.name ?? ''} \${entry.text ?? ''}\`;
            const [group, priority] = id === 'theia-notification-center' ? ['bell', -1000]
                : /claude/i.test(say) ? ['ai', 30]
                : entry.command === 'copper.copilot.toggle' ? ['ai', 29]
                : entry.command === 'copper.autocomplete.toggle' ? ['ai', 28]
                : entry.command === 'copper.env.reveal' ? ['code', 20]
                : id === 'editor-status-language' ? ['code', 19]
                : id === 'editor-language-status-items' ? ['code', 18]
                : ['other', Math.max(entry.priority ?? 0, 40)];
            entry = { ...entry, priority, className: \`\${entry.className ?? ''} copper-bar-\${group}\`.trim() };
        }
        await this.ready;
        this.viewModel.set(id, entry);`,
);
// After sleep the window picks up its old connection. What is said in between is kept, up to 64 MB instead of 100 KB.
patch(
  'core/lib/common/messaging/socket-write-buffer.js',
  'this.DEFAULT_DISCONNECTED_BUFFER_SIZE = 100 * 1024;',
  'this.DEFAULT_DISCONNECTED_BUFFER_SIZE = 64 * 1024 * 1024;',
);
// A stray 0 under every notebook cell.
patch(
  'notebook/lib/browser/view/notebook-code-cell-view.js',
  'this.statusBarItems?.length && this.renderStatusBarItems()',
  '!!this.statusBarItems?.length && this.renderStatusBarItems()',
);
// The Testing page only fills with an extension for it, and none is built in. The code behind it stays, because other parts use it.
for (const c of [
  'TestViewContribution',
  'TestRunViewContribution',
  'TestResultViewContribution',
  'TestOutputViewContribution',
]) {
  patch(
    'test/lib/browser/view/test-view-frontend-module.js',
    `    bindViewContribution(bind, ${c});`,
    `    bind(${c}).toSelf().inSingletonScope();`,
  );
}
patch(
  'test/lib/browser/view/test-view-frontend-module.js',
  '    bind(FrontendApplicationContribution).toService(TestViewContribution);\n    bind(TabBarToolbarContribution).toService(TestViewContribution);\n    bind(TabBarToolbarContribution).toService(TestRunViewContribution);\n',
  '    // no Testing page in Copper\n',
);
// Theia does not redraw the menu bar when an extension adds items to it, so a menu could stay empty, and an empty menu
// ignores the mouse. An empty menu now fills itself when the mouse or keyboard reaches the bar.
patch(
  'core/lib/browser/menu/browser-menu-plugin.js',
  '    async activateMenu(label, ...labels) {',
  `    handleEvent(event) {
        for (const menu of this.menus) {
            if (menu instanceof DynamicMenuWidget && menu.items.length === 0) {
                menu.updateSubMenus(menu.effectiveMenuPath, menu, menu.menu, menu.options.commands, menu.contextMatcher, menu.options.context);
            }
        }
        super.handleEvent(event);
    }
    async activateMenu(label, ...labels) {`,
);
// node-pty reports the end of a program from native code. If a listener failed there, the whole background process was lost,
// which happened on macOS. Out of that callback the failure is only logged.
patch(
  '../node-pty/lib/unixTerminal.js',
  "                return;\n            }\n            _this.emit('exit', code, signal);\n        };",
  "                return;\n            }\n            setImmediate(function () { _this.emit('exit', code, signal); });\n        };",
);
// On macOS, resizing a terminal whose program just ended took the whole background process down.
patch(
  '../node-pty/lib/unixTerminal.js',
  '        pty.resize(this._fd, cols, rows',
  '        if (!tty.isatty(this._fd)) return;\n        pty.resize(this._fd, cols, rows',
);
// gdb and lldb give the same variables for the "named" and the "indexed" question, so every variable was in the list twice.
// On the next refresh the second one linked to itself, and drawing the list never ended: the window froze.
patch(
  'debug/lib/browser/console/debug-console-items.js',
  "        await this.fetch(result, 'indexed', this.startOfVariables, this.indexedVariables);",
  "        if (this.indexedVariables || !result.length) await this.fetch(result, 'indexed', this.startOfVariables, this.indexedVariables);",
);
// The same entry can never be in one list twice, whatever an extension sends.
patch(
  'core/lib/browser/source-tree/source-tree.js',
  '                nodes.push(this.toNode(element, index++, parent));',
  '                const node = this.toNode(element, index++, parent);\n                if (!nodes.includes(node)) nodes.push(node);',
);
console.log('Theia fixes are in place');

// Files that open while the Claude chat has the focus go next to the code, or left of the chat, so they do not cover it.
patch(
  'core/lib/browser/shell/theia-dock-panel.js',
  '        super.addWidget(widget, options);\n',
  `        const isChat = w => /^claude/i.test(w.viewType || '');
        const target = options?.ref ? this.findTabBar(options.ref.title) : this.currentTabBar;
        const chat = target && target.titles.find(t => isChat(t.owner));
        if (chat && !isChat(widget) && widget.parent !== this && /^(tab-.*)?$/.test(options?.mode || '')) {
            const other = find(this.tabBars(), bar => bar.titles.length > 0 && !bar.titles.some(t => isChat(t.owner)));
            options = other ? { mode: 'tab-after', ref: other.titles[other.titles.length - 1].owner } : { mode: 'split-left', ref: chat.owner };
        }
        super.addWidget(widget, options);
`,
);
// Claude Code: one button with its logo, next to Run. It does what the button of Copper does, which is there until the
// extension is installed: opens the chat beside the code, not on top of it.
patch(
  'plugin-ext/lib/main/browser/menus/menus-contribution-handler.js',
  '            for (const item of items) {\n                try {\n',
  `            let claude = 0;
            for (const entry of items) {
                const isClaude = contributionPoint === 'editor/title' && /^claude-vscode\\.editor\\.open/.test(entry.command);
                if (isClaude && claude++) {
                    continue;
                }
                const item = isClaude ? { ...entry, group: 'navigation@9', when: undefined } : entry;
                try {
`,
);
patch(
  'plugin-ext/lib/main/browser/menus/menus-contribution-handler.js',
  'run: (effeciveMenuPath, ...args) => this.commandRegistry.executeCommand(command, ',
  "run: (effeciveMenuPath, ...args) => this.commandRegistry.executeCommand(isClaude ? 'copper.claude' : command, ",
);
// Its side bar only holds the same chat again, and would take a whole column for one icon.
patch(
  'plugin-ext/lib/main/browser/view/plugin-view-registry.js',
  '    registerViewContainer(location, viewContainer) {\n',
  `    registerViewContainer(location, viewContainer) {
        if (/^claude-/.test(viewContainer.id)) {
            return Disposable.NULL;
        }
`,
);
// Tabs with a page of an extension say so, with the same name as in VS Code. Claude Code looks for its own tab this way.
patch(
  'plugin-ext/lib/main/browser/tabs/tabs-main.js',
  '        else if (widget instanceof ViewContainer) {\n',
  `        else if (widget.viewType) {
            return {
                kind: TabInputKind.WebviewEditorInput,
                viewType: \`mainThreadWebview-\${widget.viewType}\`
            };
        }
        else if (widget instanceof ViewContainer) {
`,
);
// The account menu: Copper has its own sign-in buttons there, so it does not say that there are no accounts. It also lists
// accounts that were there before Copper started.
patch(
  'core/lib/browser/authentication-service.js',
  '        if (!hasSession && !this.noAccountsMenuItem) {\n',
  '        if (false && !hasSession && !this.noAccountsMenuItem) {\n',
);
patch(
  'core/lib/browser/authentication-service.js',
  '        this.onDidRegisterAuthenticationProviderEmitter.fire({ id, label: authenticationProvider.label });\n',
  `        this.onDidRegisterAuthenticationProviderEmitter.fire({ id, label: authenticationProvider.label });
        setTimeout(async () => {
            const added = await authenticationProvider.getSessions();
            if (added?.length) {
                const event = { added, removed: [], changed: [] };
                await authenticationProvider.updateSessionItems(event);
                await this.handleSessionChange({ providerId: id, label: authenticationProvider.label, event });
            }
        }, 1000);
`,
);
// What extensions remember, such as a sign-in, was saved once a minute and lost when Copper closed before that. Now it is
// saved right away, in one step so that the file is never half written.
const memory = 'plugin-ext/lib/main/node/plugins-key-value-storage.js';
patch(
  memory,
  '        this.storesToSync.add(store);\n',
  `        this.storesToSync.add(store);
        clearTimeout(this.saving);
        this.saving = setTimeout(async () => {
            const stores = [...this.storesToSync];
            this.storesToSync.clear();
            for (const { fsPath, values } of stores) {
                await this.fsLocking.lockPath(fsPath, file => this.writeToFile(file, values)).catch(e => this.logger.error('Could not save', fsPath, e));
            }
        }, 400);
`,
);
patch(
  memory,
  "        process.once('beforeExit', () => this.dispose());\n        this.syncStores();\n",
  "        process.once('beforeExit', () => this.dispose()); // set() saves\n",
);
patch(
  memory,
  '        await fs.writeJSON(pathToFile, data);\n',
  '        await fs.writeJSON(`${pathToFile}.new`, data);\n        await fs.rename(`${pathToFile}.new`, pathToFile);\n',
);
// Ending a program that has just ended by itself is no error, for example when a file runs for the second time.
patch(
  'task/lib/browser/task-service.js',
  "            this.logger.error(`Error killing task '${id}': ${error}`);\n",
  `            if (/Could not find task to kill/.test(String(error))) {
                return;
            }
            this.logger.error(\`Error killing task '\${id}': \${error}\`);
`,
);
