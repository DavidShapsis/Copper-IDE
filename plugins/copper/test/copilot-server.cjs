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
/** The conversation mode: one message per line. Loses what comes too early, like the real one. */
function chat() {
  const log = x => require('fs').appendFileSync(process.env.COPPER_COPILOT_LOG, `${x}\n`);
  const say = m => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);
  const answer = text => {
    if (/Answer with a JSON array/.test(text)) {
      const at = s => text.split('\n').find(l => l.includes(s) && /^\d+: /.test(l));
      const line = s => parseInt(at(s), 10);
      return `[{"line": ${line('REPO_PATH =')}, "text": "Set REPO_PATH to your repository"}, {"line": ${line('# TODO')}, "text": "Save a picture in take_photo()"}, {"line": ${line('def later')}, "text": "Write later()"}]`;
    }
    if (/Task: Set REPO_PATH/.test(text)) return 'CANNOT: Only you know where your repository is.';
    if (/Task: Save a picture/.test(text))
      return 'WHY: This takes the picture and saves it with the time in its name.\n<<<<<<< OLD\nimport time\n=======\nimport time\nfrom datetime import datetime\n>>>>>>> NEW\n<<<<<<< OLD\n        # TODO: take a picture\n=======\n        name = datetime.now().strftime("%H%M%S.jpg")\n        camera.capture_file(name)\n>>>>>>> NEW';
    if (/^You explain/.test(text))
      return 'This function waits until the FlatSat is shaken.\n\n- `while True` repeats the steps **forever**.\n- `time.sleep(1)` waits one second between them.';
    if (/Task: every 5 seconds/.test(text))
      return 'WHY: The loop now waits 5 seconds.\n<<<<<<< OLD\n        time.sleep(1)\n=======\n        time.sleep(5)\n>>>>>>> NEW';
    if (/Task: Fix the cause/.test(text))
      return 'WHY: The name was misspelled.\n<<<<<<< OLD\nprint(totl)\n=======\nprint(total)\n>>>>>>> NEW';
    return 'I have done it for you!';
  };
  setTimeout(() => {
    process.stdin.setEncoding('utf8').on('data', d => {
      for (const line of d.split('\n').filter(Boolean)) {
        const { id, method, params } = JSON.parse(line);
        log(`${method} ${params.modeId || ''}`.trim());
        if (method === 'initialize') say({ id, result: { protocolVersion: 1 } });
        if (method === 'session/new')
          say({
            id,
            result: {
              sessionId: 's',
              modes: { currentModeId: 'Agent', availableModes: [{ id: 'Ask' }, { id: 'Agent' }] },
            },
          });
        if (method === 'session/set_mode') say({ id, result: {} });
        if (method === 'session/prompt') {
          const text = answer(params.prompt[0].text);
          setTimeout(() => {
            for (const half of [text.slice(0, 20), text.slice(20)]) {
              const content = { type: 'text', text: half };
              const update = { sessionUpdate: 'agent_message_chunk', content };
              say({ method: 'session/update', params: { sessionId: 's', update } });
            }
            say({ id, result: { stopReason: 'end_turn' } });
          }, 1500);
        }
      }
    });
  }, 400);
}
if (process.argv.includes('--acp')) chat();
else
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
      if (m.method === 'textDocument/didChange')
        docs[p.textDocument.uri] = p.contentChanges[0].text;
      if (/didOpen/.test(m.method))
        require('fs').appendFileSync(
          process.env.COPPER_COPILOT_LOG,
          `open ${p.textDocument.uri}\n`,
        );
      if (m.id !== undefined && DO[m.method]) send({ id: m.id, result: DO[m.method](p) });
    }
  });
