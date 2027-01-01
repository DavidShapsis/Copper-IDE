// The button "Left to do" above a file and its drop-down. The work is in plugins/copper/src/todo.js. patch-theia.cjs adds
// this file after layout.js.
function addTodoButton({ commands, shell, toolbars }) {
  const id = 'copper.todo';
  const PLAIN =
    /^(plaintext|markdown|log|ignore|csv|tsv|properties|dotenv|ini|json|jsonc|scminput)$/;
  const NAMES = { copilot: 'Copilot', claude: 'Claude' };
  const inCode = w =>
    !!w && !!w.editor && !!w.editor.document && !PLAIN.test(w.editor.document.languageId);
  let pressed;
  let close;
  window.addEventListener(
    'pointerdown',
    e => {
      pressed = e.target instanceof Element && e.target.closest(`[id="${id}"]`);
    },
    true,
  );
  const make = (tag, name, ...inside) => {
    const e = document.createElement(tag);
    e.className = name;
    e.append(...inside);
    return e;
  };

  const open = async widget => {
    const uri = widget.editor.uri.toString();
    const call = (name, ...args) => commands.executeCommand(`copper.todo.${name}`, uri, ...args);
    const button =
      pressed && pressed.isConnected
        ? pressed
        : [...document.querySelectorAll(`[id="${id}"]`)].find(b => b.offsetParent);
    const box = make('div', 'copper-todo');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Left to do');
    box.tabIndex = -1;
    document.body.append(box);
    const place = () => {
      const r = button ? button.getBoundingClientRect() : { right: innerWidth - 60, bottom: 70 };
      box.style.top = `${r.bottom + 6}px`;
      box.style.maxHeight = `${innerHeight - r.bottom - 40}px`;
      box.style.left = `${Math.max(8, Math.min(r.right, innerWidth - 8) - box.offsetWidth)}px`;
    };

    let view; // { by, who, items }
    let step; // while going through them: { at, state, fix, error, applied, skipped }
    let busy = true;
    let error = '';
    let turn = 0; // an answer that comes after something else was pressed is not for now

    const press = (text, kind, run) => {
      const b = make('button', kind, text);
      b.onclick = run;
      return b;
    };
    const spin = text =>
      make('p', 'wait', make('i', 'codicon codicon-loading codicon-modifier-spin'), text);
    const say = (text, kind) => {
      const p = make('p', kind, text);
      if (kind === 'bad') {
        p.setAttribute('role', 'alert');
      }
      return p;
    };
    const left = () => view.items.filter(x => x.state !== 'done');
    const name = () => NAMES[view.by];

    const head = title => {
      const x = press('', 'icon codicon codicon-close', () => close());
      x.title = 'Close';
      return make('header', '', make('b', '', title), x);
    };

    const list = () => {
      const parts = [head('Left to do')];
      if (view && view.who.length > 1) {
        const choice = make('div', 'choice');
        for (const by of view.who) {
          const b = press(
            NAMES[by],
            by === view.by ? 'on' : '',
            () => by !== view.by && choose(by),
          );
          b.setAttribute('aria-pressed', String(by === view.by));
          choice.append(b);
        }
        parts[0].insertBefore(choice, parts[0].lastChild);
      }
      if (busy) {
        parts.push(spin(view ? `${name()} is reading the file...` : 'Reading the file...'));
      }
      if (error) {
        parts.push(say(error, 'bad'));
      }
      if (view) {
        const ul = make('ul', busy ? 'early' : '');
        for (const item of view.items) {
          const b = press('', item.state, () => call('go', item.line));
          b.append(make('span', '', item.text), make('small', '', `line ${item.line + 1}`));
          b.title = 'Go there';
          ul.append(make('li', '', b));
        }
        parts.push(ul);
        if (!busy && !error && !left().length) {
          parts.push(say('Nothing is left to do here.', 'good'));
        }
        const foot = make('footer', '');
        if (!busy && left().length && !view.refused) {
          foot.append(press(`Fix one by one with ${name()}`, 'main', () => begin()));
        }
        if (!busy) {
          foot.append(
            press(error || view.refused ? 'Try Again' : 'Look Again', '', () => look(true)),
          );
        }
        parts.push(foot);
      }
      return parts;
    };

    const walk = () => {
      const { at, todo, state, fix } = step;
      const item = todo[at];
      if (state === 'end') {
        const n = step.applied;
        return [
          head('Left to do'),
          say(
            n
              ? `${n === 1 ? 'One change is' : `${n} changes are`} in the file, not saved yet. Run it to see whether it works. Ctrl+Z takes a change back.`
              : 'Nothing was changed.',
            n ? 'good' : '',
          ),
          make(
            'footer',
            '',
            press('Back to the List', 'main', () => finish()),
          ),
        ];
      }
      const parts = [head(`${at + 1} of ${todo.length}`), make('h4', '', item.text)];
      const foot = make('footer', '');
      const skip = () => press('Skip', '', () => next());
      if (state === 'wait') {
        parts.push(spin(`${name()} is writing a change...`));
        foot.append(skip());
      } else if (state === 'error') {
        parts.push(say(step.error, 'bad'));
        foot.append(
          press('Try Again', 'main', () => propose()),
          skip(),
        );
      } else if (fix.cannot) {
        parts.push(say(fix.cannot, ''));
        foot.append(press(at + 1 < todo.length ? 'Next' : 'Done', 'main', () => next()));
      } else {
        if (fix.why) {
          parts.push(say(fix.why, ''));
        }
        for (const part of fix.parts) {
          const pre = make('div', 'change');
          for (const row of part.rows) {
            const kind = { '+': 'new', '-': 'old', ' ': '' }[row.kind];
            pre.append(make('div', kind, `${row.kind} ${row.text}`));
          }
          parts.push(make('small', '', `From line ${part.line + 1}`), pre);
        }
        foot.append(
          press('Apply', 'main', () => apply()),
          skip(),
        );
      }
      foot.append(press('Stop', 'last', () => finish()));
      parts.push(foot);
      return parts;
    };

    const draw = () => {
      if (!box.isConnected) {
        return;
      }
      const had = box.contains(document.activeElement);
      box.replaceChildren(...(step ? walk() : list()));
      place();
      if (had || step) {
        (box.querySelector('button.main') || box).focus({ preventScroll: true });
      }
    };

    /** Runs something that takes time. Gives nothing when it is no longer wanted. */
    const task = async run => {
      const mine = ++turn;
      const r = await run().catch(e => ({ error: e.message }));
      return mine === turn && box.isConnected ? r || {} : undefined;
    };

    const look = async again => {
      step = undefined;
      error = '';
      busy = true;
      draw();
      const first = await task(() => call('open', again));
      if (!first) {
        return;
      }
      if (first.error) {
        busy = false;
        error = first.error;
        return draw();
      }
      view = first;
      busy = !first.done;
      draw();
      if (first.done) {
        return;
      }
      const r = await task(() => call('read'));
      if (r) {
        busy = false;
        error = r.error || '';
        view = r.error ? view : r;
        draw();
      }
    };
    const choose = async by => {
      turn++;
      await call('choose', by);
      look();
    };

    const begin = () => {
      step = { at: 0, todo: left(), applied: 0 };
      propose();
    };
    const propose = async () => {
      step.state = 'wait';
      draw();
      const r = await task(() => call('propose', step.todo[step.at].id));
      if (r) {
        step.state = r.error ? 'error' : 'ready';
        step.error = r.error;
        step.fix = r;
        draw();
      }
    };
    const apply = async () => {
      const r = await task(() => call('apply', step.todo[step.at].id));
      if (!r) {
        return;
      }
      if (r.error) {
        step.state = 'error';
        step.error = r.error;
        return draw();
      }
      view = r;
      step.applied++;
      next();
    };
    const next = async () => {
      turn++;
      await call('stop');
      step.at++;
      if (step.at < step.todo.length) {
        return propose();
      }
      step.state = 'end';
      draw();
    };
    const finish = async () => {
      turn++;
      await call('stop');
      step = undefined;
      const r = await task(() => call('list'));
      if (r && !r.error) {
        view = r;
      }
      draw();
    };

    const outside = e => {
      const notice = e.target instanceof Element && e.target.closest('.dialogOverlay, .lm-Menu');
      // while going through the changes, the code next to it stays usable
      if (!step && !notice && !box.contains(e.target) && !(button && button.contains(e.target))) {
        close();
      }
    };
    const key = e => {
      if (e.key === 'Escape' && (!step || box.contains(e.target))) {
        e.stopPropagation();
        close();
        if (!widget.isDisposed) {
          shell.activateWidget(widget.id);
        }
      }
    };
    const gone = () => close && close();
    close = () => {
      close = undefined;
      turn++;
      if (step) {
        call('stop');
      }
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('resize', place);
      window.removeEventListener('keydown', key, true);
      widget.disposed.disconnect(gone);
      box.remove();
    };
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('resize', place);
    widget.disposed.connect(gone);
    window.addEventListener('keydown', key, true);
    look();
  };

  // from the list of commands there is no widget, above a tab there is
  const target = w => [w || shell.currentWidget].find(inCode);
  commands.registerCommand(
    { id, label: 'Left to Do in This File', category: 'Copper' },
    {
      execute: w => {
        if (close) {
          return close();
        }
        const t = target(w);
        return t && open(t);
      },
      isVisible: w => !!target(w),
      isEnabled: w => !!target(w),
    },
  );
  toolbars.registerItem({
    id,
    command: id,
    icon: 'codicon codicon-checklist',
    tooltip: 'Left to do: what still has to be coded in this file',
    // only with an assistant that can look: Copilot with its switch on, or Claude signed in
    when: 'copper.copilot.on || copper.claude.signedIn',
    priority: 0,
  });
}
