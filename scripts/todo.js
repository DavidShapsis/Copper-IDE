// What Copilot or Claude can do for the open file: the button "Left to do" with its drop-down, the two buttons next to
// selected code, and fixing an error. The work is in plugins/copper/src/todo.js. patch-theia.cjs adds this file after
// layout.js.
function addTodoButton({ commands, shell, toolbars, keys }) {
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

  /** `solo` is one thing outside the list: { kind: 'error' | 'edit' | 'explain', line, end, text, near }. */
  const open = async (widget, solo) => {
    if (close) {
      close();
    }
    const uri = widget.editor.uri.toString();
    const call = (name, ...args) => commands.executeCommand(`copper.todo.${name}`, uri, ...args);
    const button =
      !solo && pressed && pressed.isConnected
        ? pressed
        : [...document.querySelectorAll(`[id="${id}"]`)].find(b => b.offsetParent);
    const box = make('div', 'copper-todo');
    box.setAttribute('role', 'dialog');
    const TITLE = { error: 'Fix this error', edit: 'Edit the code', explain: 'What this does' };
    const title = solo ? TITLE[solo.kind] : 'Left to do';
    box.setAttribute('aria-label', title);
    box.tabIndex = -1;
    document.body.append(box);
    const place = () => {
      if (solo && solo.near) {
        // next to the selection: below it, or above it when there is more room
        const n = solo.near;
        const under = innerHeight - n.bottom - 40;
        const below = under > 260 || under > n.top - 60;
        box.style.maxHeight = `${below ? under : n.top - 60}px`;
        box.style.top = below ? `${n.bottom + 6}px` : '';
        box.style.bottom = below ? '' : `${innerHeight - n.top + 6}px`;
        box.style.left = `${Math.max(8, Math.min(n.left, innerWidth - 8 - box.offsetWidth))}px`;
        return;
      }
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
    }; /** Copilot or Claude, when both are there. */
    const withChoice = bar => {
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
        bar.insertBefore(choice, bar.lastChild);
      }
      return bar;
    };

    const list = () => {
      const parts = [withChoice(head('Left to do'))];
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

    /** Short text of an assistant: lines, points that start with "- ", and names in backticks. */
    const prose = text => {
      const out = make('div', 'prose');
      let ul;
      for (const row of text.split('\n').filter(x => x.trim())) {
        const point = /^\s*[-*\u2022]\s+(.*)/.exec(row);
        const e = make(point ? 'li' : 'p', '');
        (point ? point[1] : row)
          .replace(/\*\*/g, '')
          .split('`')
          .forEach((part, i) => e.append(i % 2 ? make('code', '', part) : part));
        if (point) {
          ul ||= out.appendChild(make('ul', ''));
          ul.append(e);
        } else {
          ul = undefined;
          out.append(e);
        }
      }
      return out;
    };

    /** The box for a sentence that says what to change. */
    const typing = () => {
      const field = make('textarea', '');
      field.rows = 2;
      field.value = solo.text || '';
      field.placeholder = 'What should change? For example: do this every 5 seconds';
      field.setAttribute('aria-label', 'What should change?');
      const send = () => {
        if (field.value.trim()) {
          solo.text = field.value.trim();
          make1();
        }
      };
      field.oninput = () => {
        solo.text = field.value; // stays when the assistant is changed
      };
      field.onkeydown = e => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
          e.preventDefault();
          send();
        }
      };
      return [
        withChoice(head(title)),
        field,
        make('footer', '', press('Show the Change', 'main', send)),
      ];
    };

    const walk = () => {
      if (step.state === 'type') {
        return typing();
      }
      const { at, todo, state, fix } = step;
      const item = todo[at];
      if (solo && state === 'end') {
        const again = solo.again
          ? [press('Save and Run Again', 'main', () => (call('again', !!solo.board), close()))]
          : [];
        return [
          head(title),
          say('The change is in the file, not saved yet. Ctrl+Z takes it back.', 'good'),
          make(
            'footer',
            '',
            ...again,
            press('Done', again.length ? '' : 'main', () => close()),
          ),
        ];
      }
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
      const parts = solo
        ? [withChoice(head(title)), ...(solo.text ? [make('h4', '', solo.text)] : [])]
        : [head(`${at + 1} of ${todo.length}`), make('h4', '', item.text)];
      const foot = make('footer', '');
      const skip = () =>
        solo && solo.kind === 'edit'
          ? press('Say It Differently', '', () => retype())
          : solo
            ? press('Try Again', '', () => make1())
            : press('Skip', '', () => next());
      if (state === 'wait') {
        const doing = solo && solo.kind === 'explain' ? 'reading it' : 'writing a change';
        parts.push(spin(view ? `${name()} is ${doing}...` : 'One moment...'));
        if (!solo) {
          foot.append(skip());
        }
      } else if (fix && fix.text) {
        parts.push(prose(fix.text));
      } else if (state === 'error') {
        parts.push(say(step.error, 'bad'));
        foot.append(press('Try Again', 'main', () => (solo ? make1() : propose())));
        if (!solo || solo.kind === 'edit') {
          foot.append(skip());
        }
      } else if (fix.cannot) {
        parts.push(say(fix.cannot, ''));
        foot.append(
          solo ? skip() : press(at + 1 < todo.length ? 'Next' : 'Done', 'main', () => next()),
        );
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
      const over = state === 'ready' ? 'Close' : 'Stop';
      foot.append(press(solo ? over : 'Stop', 'last', () => (solo ? close() : finish())));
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
        (box.querySelector('textarea, button.main') || box).focus({ preventScroll: true });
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
    /** Asks for the one thing of `solo`. */
    const make1 = async () => {
      step = { at: 0, todo: [], applied: 0, state: 'wait' };
      draw();
      const { kind, line, end, text, marked, output } = solo;
      const r = await task(() => call('single', { kind, line, end, text, marked, output }));
      if (!r) {
        return;
      }
      if (r.refused) {
        return close();
      }
      if (r.error) {
        Object.assign(step, { state: 'error', error: r.error });
        return draw();
      }
      view = { ...r, items: [] };
      step.todo = [r];
      if (kind !== 'explain') {
        return propose();
      }
      draw();
      const a = await task(() => call('explain', r.id));
      if (a) {
        Object.assign(step, { state: a.error ? 'error' : 'ready', error: a.error, fix: a });
        draw();
      }
    };
    const retype = async () => {
      turn++;
      await call('stop');
      step = { state: 'type' };
      draw();
    };
    const choose = async by => {
      turn++;
      if (solo) {
        await call('prefer', by);
        view.by = by;
        return step.state === 'type' ? draw() : make1();
      }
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
      const reading = solo && solo.kind === 'explain';
      if (
        (!step || reading) &&
        !notice &&
        !box.contains(e.target) &&
        !(button && button.contains(e.target))
      ) {
        close();
      }
    };
    const key = e => {
      if (e.key === 'Escape' && (!step || solo || box.contains(e.target))) {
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
      const left = box.contains(document.activeElement) || document.activeElement === document.body;
      box.remove();
      if (left && widget.isVisible) {
        widget.activate(); // back to the code
      }
    };
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('resize', place);
    widget.disposed.connect(gone);
    window.addEventListener('keydown', key, true);
    if (!solo) {
      look();
    } else if (solo.kind === 'edit') {
      const who = await call('who');
      view = { ...who, items: [] };
      step = { state: 'type' };
      draw();
    } else {
      make1();
    }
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

  // From a message about an error, or from the light bulb at a red line.
  commands.registerCommand(
    { id: 'copper.todo.error' },
    {
      execute: async what => {
        for (let i = 0; i < 20; i++) {
          const w = [...shell.widgets].find(
            x => inCode(x) && x.isVisible && x.editor.uri.toString() === what.uri,
          );
          if (w) {
            const r = w.node.getBoundingClientRect();
            return open(w, {
              ...what,
              kind: 'error',
              end: what.line,
              near: under(w, what.line, r),
            });
          }
          await new Promise(done => setTimeout(done, 100));
        }
      },
    },
  );
  /** Where a line of the code is on the screen. */
  const under = (w, line, r) => {
    const at = w.editor
      .getControl()
      .getScrolledVisiblePosition({ lineNumber: line + 1, column: 1 });
    const edge = w.editor.getControl().getDomNode().getBoundingClientRect();
    return at
      ? { left: edge.left + at.left, top: edge.top + at.top, bottom: edge.top + at.top + at.height }
      : { left: r.left + 60, top: r.top + 60, bottom: r.top + 80 };
  };

  // Selected code gets two small buttons: a question mark that explains it, and a pencil with a star that edits it.
  const can = () => keys.match('copper.copilot.on || copper.claude.signedIn');
  const watched = new WeakSet();
  const watch = w => {
    if (!inCode(w) || !w.editor.getControl || watched.has(w)) {
      return;
    }
    watched.add(w);
    const control = w.editor.getControl();
    // the editor decides how the outer one is shown
    const inner = make('div', 'copper-ask');
    const node = make('div', '', inner);
    let shown;
    let spot;
    let timer;
    const pick = (icon, tip, kind) => {
      const b = make('button', `codicon codicon-${icon}`);
      b.title = tip;
      b.setAttribute('aria-label', tip);
      b.onmousedown = e => e.preventDefault(); // keeps the selection
      b.onclick = () => {
        const s = control.getSelection();
        const end = s.endColumn === 1 && s.endLineNumber > s.startLineNumber ? 1 : 0;
        const r = node.getBoundingClientRect();
        const text = control.getModel().getValueInRange(s);
        open(w, {
          kind,
          line: s.startLineNumber - 1,
          end: s.endLineNumber - 1 - end,
          marked: s.startLineNumber === s.endLineNumber ? text.trim() : '',
          near: {
            left: r.left,
            bottom: r.bottom,
            top: Math.min(r.top, under(w, s.startLineNumber - 1, r).top),
          },
        });
        hide();
      };
      return b;
    };
    inner.append(
      pick('question', 'Explain this code', 'explain'),
      pick('edit-sparkle', 'Edit this code with a sentence', 'edit'),
    );
    const content = {
      suppressMouseDown: true,
      getId: () => 'copper.ask',
      getDomNode: () => node,
      getPosition: () => spot,
    };
    const hide = () => {
      clearTimeout(timer);
      if (shown) {
        shown = false;
        control.removeContentWidget(content);
      }
    };
    const show = () => {
      const s = control.getSelection();
      const model = control.getModel();
      if (!s || !model || s.isEmpty() || !model.getValueInRange(s).trim() || close || !can()) {
        return hide();
      }
      // at the end of the last selected line that can be seen, where it covers no code
      const seen = control.getVisibleRanges().at(-1);
      const last = s.endColumn === 1 && s.endLineNumber > s.startLineNumber ? 1 : 0;
      const line = Math.min(s.endLineNumber - last, seen ? seen.endLineNumber : Infinity);
      const column = model.getLineMaxColumn(Math.max(line, s.startLineNumber));
      const lineNumber = Math.max(line, s.startLineNumber);
      const x = control.getScrolledVisiblePosition({ lineNumber, column });
      const fits = x && x.left + 70 < control.getLayoutInfo().width - 30;
      spot = fits
        ? { position: { lineNumber, column }, preference: [0] }
        : { position: { lineNumber, column: 1 }, preference: [2, 1] };
      if (shown) {
        control.layoutContentWidget(content);
      } else {
        shown = true;
        control.addContentWidget(content);
      }
    };
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(show, 250); // not while the mouse is still moving
    };
    control.onDidChangeCursorSelection(soon);
    control.onDidChangeModelContent(hide);
    w.disposed.connect(hide);
  };
  shell.onDidChangeCurrentWidget(({ newValue }) => watch(newValue));
  shell.onDidAddWidget(watch);
  for (const w of shell.widgets) {
    watch(w);
  }
  const from = kind => ({
    execute: () => {
      const w = shell.currentWidget;
      const control = w.editor.getControl();
      const s = control.getSelection();
      const r = w.node.getBoundingClientRect();
      return open(w, {
        kind,
        line: s.startLineNumber - 1,
        end: s.endLineNumber - 1,
        near: under(w, s.endLineNumber - 1, r),
      });
    },
    isEnabled: () => inCode(shell.currentWidget) && can(),
    isVisible: () => inCode(shell.currentWidget) && can(),
  });
  commands.registerCommand(
    { id: 'copper.todo.selection.explain', label: 'Explain Selected Code', category: 'Copper' },
    from('explain'),
  );
  commands.registerCommand(
    {
      id: 'copper.todo.selection.edit',
      label: 'Edit Selected Code with a Sentence',
      category: 'Copper',
    },
    from('edit'),
  );
}
