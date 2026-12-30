'use strict';
// Two ways for code to look: VS Code's colors, font and spacing, or Copper's own. The rest of the app stays the same.
const vscode = require('vscode');
const U = require('./util');
const MONO = "'JetBrains Mono', 'Cascadia Code', Consolas, 'DejaVu Sans Mono', monospace";
const COPPER = {
  'editor.fontFamily': MONO,
  'editor.lineHeight': 1.55,
  'editor.fontLigatures': true,
  'terminal.integrated.fontFamily': MONO,
};

async function apply(style) {
  const c = vscode.workspace.getConfiguration();
  const G = vscode.ConfigurationTarget.Global;
  const own = style === 'Copper';
  for (const [k, v] of Object.entries(COPPER)) {
    const now = c.inspect(k);
    if (own || JSON.stringify(now && now.globalValue) === JSON.stringify(v)) {
      await c.update(k, own ? v : undefined, G);
    }
  }
  const t = c.get('workbench.colorTheme', '');
  if (/^Copper (Dark|Light)/.test(t)) {
    await c.update(
      'workbench.colorTheme',
      `Copper ${/Light/.test(t) ? 'Light' : 'Dark'}${own ? ' (Copper code)' : ''}`,
      G,
    );
  }
}

function activate(ctx) {
  ctx.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration('copper.codeStyle')) {
        apply(U.cfg().get('codeStyle')).catch(x => U.log(x));
      }
    }),
  );
  U.command('copper.codeStyle', async () => {
    const now = U.cfg().get('codeStyle', 'VS Code');
    const p = await vscode.window.showQuickPick(
      [
        { label: 'VS Code', detail: 'The colors, font and spacing VS Code uses for code' },
        { label: 'Copper', detail: 'Copper colors, JetBrains Mono and more space between lines' },
      ].map(x => ({ ...x, description: x.label === now ? 'in use' : '' })),
      { placeHolder: 'How should code look?' },
    );
    if (p) {
      await U.cfg().update('codeStyle', p.label, vscode.ConfigurationTarget.Global);
    }
  });
}

module.exports = { activate, apply };
