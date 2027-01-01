// Stands in for GitHub's Copilot server in the tests: same messages, fixed answers.
let rest = Buffer.alloc(0);
const docs = {};
const send = m => {
  const s = JSON.stringify({ jsonrpc: '2.0', ...m });
  process.stdout.write(`Content-Length: ${Buffer.byteLength(s)}\r\n\r\n${s}`);
};
const DO = {
  initialize: () => ({ capabilities: {} }),
  signIn: () => ({ userCode: 'TEST-CODE', command: { command: 'finish', arguments: [] } }),
  checkStatus: () => ({ status: 'OK', user: 'tester' }),
  signOut: () => ({ status: 'NotSignedIn' }),
  'workspace/executeCommand': p => {
    require('fs').appendFileSync(process.env.COPPER_COPILOT_LOG, `${p.command}\n`);
    return { status: 'OK', user: 'tester' };
  },
  'textDocument/inlineCompletion': p => {
    const lines = docs[p.textDocument.uri].split(/\r?\n/);
    const { line } = p.position;
    if (!/def is_prime/.test(lines[line - 1] || '')) return { items: [] };
    const insertText =
      '    if n < 2:\n        return False\n    for i in range(2, int(n**0.5) + 1):\n        if n % i == 0:\n            return False\n    return True';
    const range = { start: { line, character: 0 }, end: { line, character: p.position.character } };
    return { items: [{ insertText, range, command: { command: 'accepted', arguments: ['1'] } }] };
  },
};
process.stdin.on('data', d => {
  rest = Buffer.concat([rest, d]);
  for (;;) {
    const at = rest.indexOf('\r\n\r\n');
    if (at < 0) return;
    const end = at + 4 + Number(/Content-Length: (\d+)/.exec(rest.subarray(0, at))[1]);
    if (rest.length < end) return;
    const m = JSON.parse(rest.toString('utf8', at + 4, end));
    rest = rest.subarray(end);
    const p = m.params;
    if (m.method === 'textDocument/didOpen') docs[p.textDocument.uri] = p.textDocument.text;
    if (m.method === 'textDocument/didChange') docs[p.textDocument.uri] = p.contentChanges[0].text;
    if (/didOpen/.test(m.method))
      require('fs').appendFileSync(process.env.COPPER_COPILOT_LOG, `open ${p.textDocument.uri}\n`);
    if (m.id !== undefined && DO[m.method]) send({ id: m.id, result: DO[m.method](p) });
  }
});
