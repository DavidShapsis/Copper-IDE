"""Runs notebook cells for Copper. One JSON message per line comes in on stdin and goes out on the original stdout.
Uses only the standard library, so any environment works. With IPython installed, its magics work as well."""
import ast, base64, builtins, io, json, os, re, signal, subprocess, sys, threading, time, traceback

out = os.fdopen(os.dup(1), "w", encoding="utf-8", newline="\n"); lock = threading.Lock(); current = [None]; replies = []; got = threading.Condition(); running = [False]


def send(**m):
    with lock:
        out.write(json.dumps(m) + "\n"); out.flush()


class Stream(io.TextIOBase):
    encoding = "utf-8"
    def __init__(self, name): self.name = name
    def writable(self): return True
    def isatty(self): return False
    def fileno(self): return 1 if self.name == "stdout" else 2
    def write(self, s):
        if s: send(t="stream", id=current[0], name=self.name, text=str(s))
        return len(s)


r, w = os.pipe(); os.dup2(w, 1); os.dup2(w, 2); os.close(w)  # output of programs that a cell starts


def raw():
    while True:
        b = os.read(r, 65536)
        if not b: return
        send(t="stream", id=current[0], name="stdout", text=b.decode("utf-8", "replace"))


def bundle(o):
    """Everything a value can show itself as. Plain text is always there."""
    data = {}
    if hasattr(o, "_repr_mimebundle_") and not isinstance(o, type):
        try:
            b = o._repr_mimebundle_(include=None, exclude=None); data.update(b[0] if isinstance(b, tuple) else b or {})
        except Exception: pass
    for mime, name in (("text/html", "_repr_html_"), ("text/markdown", "_repr_markdown_"), ("image/svg+xml", "_repr_svg_"), ("image/png", "_repr_png_"), ("image/jpeg", "_repr_jpeg_"), ("text/latex", "_repr_latex_"), ("application/json", "_repr_json_")):
        f = getattr(o, name, None)
        if mime in data or f is None or isinstance(o, type): continue
        try: v = f()
        except Exception: continue
        if isinstance(v, tuple): v = v[0]
        if v is not None: data[mime] = v
    if "text/plain" not in data:
        try:
            import pprint
            data["text/plain"] = pprint.pformat(o, width=100, compact=True) if isinstance(o, (list, dict, tuple, set)) else repr(o)
        except Exception as e: data["text/plain"] = "<%s: could not be shown: %s>" % (type(o).__name__, e)
    return {k: base64.b64encode(v).decode() if isinstance(v, bytes) else v if isinstance(v, str) else json.dumps(v) for k, v in data.items()}


def show(*objs, **_):
    for o in objs: send(t="data", id=current[0], data=bundle(o))


def figures():
    p = sys.modules.get("matplotlib.pyplot")
    if not p: return
    for n in p.get_fignums():
        b = io.BytesIO(); p.figure(n).savefig(b, format="png", bbox_inches="tight", dpi=100); send(t="data", id=current[0], data={"image/png": base64.b64encode(b.getvalue()).decode(), "text/plain": "<Figure>"})
    p.close("all")


def ask(prompt="", secret=False):
    send(t="input", id=current[0], prompt=str(prompt), secret=secret)
    with got:
        while not replies: got.wait(0.2)
        v = replies.pop(0)
    if v is None: raise KeyboardInterrupt
    sys.stdout.write("%s%s\n" % (prompt, "•" * len(v) if secret else v)); return v


def shell(cmd):
    p = subprocess.Popen(cmd, shell=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, text=True, errors="replace")
    try:
        for line in p.stdout: sys.stdout.write(line)
    finally:
        if p.poll() is None: p.kill() if sys.exc_info()[0] else p.wait()


def pip(args):
    import importlib, shutil
    uv = os.environ.get("COPPER_UV"); cmd = [uv, "pip"] + args.split() if uv else [sys.executable, "-m", "pip"] + args.split()
    if uv and cmd[2:3] in (["install"], ["uninstall"], ["list"], ["show"]): cmd[3:3] = ["--python", sys.executable]; cmd = [c for c in cmd if c not in ("-y", "-q")]
    p = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, text=True, errors="replace"); sys.stdout.write(p.stdout); importlib.invalidate_caches()


def plain(code):
    """The few notebook commands that are used all the time, for environments without IPython."""
    lines = []
    if code.lstrip().startswith("%%"):
        first, _, rest = code.lstrip().partition("\n"); name = first.split()[0]
        if name in ("%%time", "%%capture"): code = rest
        elif name in ("%%bash", "%%sh"): return "__copper_shell__(%r)" % rest
        else: raise SyntaxError("%s needs IPython. Add the package ipython to this environment." % name)
    for l in code.split("\n"):
        m = re.match(r"(\s*)([!%])\s*(.*)", l)
        if m and not lines_open(lines):
            pad, kind, rest = m.groups(); word = rest.split(" ")[0]
            if word == "pip": l = "%s__copper_pip__(%r)" % (pad, rest[4:].strip())
            elif kind == "!": l = "%s__copper_shell__(%r)" % (pad, rest)
            elif word in ("matplotlib", "load_ext", "autoreload", "config"): l = pad + "pass"
            elif word == "time": l = pad + rest[5:]
            elif word == "cd": l = "%s__import__('os').chdir(__import__('os').path.expanduser(%r))" % (pad, rest[3:].strip() or "~")
            else: raise SyntaxError("%%%s needs IPython. Add the package ipython to this environment." % word)
        lines.append(l)
    return "\n".join(lines)


def lines_open(lines):
    """True inside a string or bracket that goes over several lines, where a % is not a command."""
    if not lines: return False
    import codeop
    try: return codeop.compile_command("\n".join(lines) + "\n", symbol="exec") is None and not lines[-1].rstrip().endswith(":") and not lines[-1].startswith((" ", "\t"))
    except Exception: return False


import types
main = types.ModuleType("__main__"); main.__builtins__ = builtins; sys.modules["__main__"] = main; space = main.__dict__; ip = None
sys.stdout, sys.stderr = Stream("stdout"), Stream("stderr"); builtins.input = ask; builtins.display = show; space.update(__copper_shell__=shell, __copper_pip__=pip)
import getpass; getpass.getpass = lambda prompt="Password: ", stream=None: ask(prompt, True)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.getcwd()); os.environ["MPLBACKEND"] = "module://copper_backend"; sys.modules["copper_kernel"] = sys.modules.get("copper_kernel") or types.SimpleNamespace(figures=figures)
try:
    from IPython.core.interactiveshell import InteractiveShell
    from IPython.core.displaypub import DisplayPublisher
    from IPython.core.displayhook import DisplayHook

    class Pub(DisplayPublisher):
        def publish(self, data, metadata=None, source=None, *, transient=None, update=False, **k): send(t="data", id=current[0], data={m: base64.b64encode(v).decode() if isinstance(v, bytes) else v if isinstance(v, str) else json.dumps(v) for m, v in data.items()})
        def clear_output(self, wait=False): send(t="clear", id=current[0])

    class Hook(DisplayHook):
        def __call__(self, result=None):
            if result is None or self.quiet(): return
            data, _ = self.compute_format_data(result); self.update_user_ns(result); send(t="data", id=current[0], result=True, data={m: base64.b64encode(v).decode() if isinstance(v, bytes) else v if isinstance(v, str) else json.dumps(v) for m, v in {**bundle(result), **data}.items()})
    InteractiveShell.display_pub_class, InteractiveShell.displayhook_class, InteractiveShell.colors = Pub, Hook, "NoColor" if "NoColor" in str(getattr(InteractiveShell.colors, "values", "")) else InteractiveShell.colors.default_value
    ip = InteractiveShell.instance(user_module=main, user_ns=space); ip.showtraceback = lambda *a, **k: None; ip.showsyntaxerror = lambda *a, **k: None; ip.system = shell; ip.history_manager.enabled = False
    ip.register_magic_function(lambda line: pip(line), "line", "pip"); ip.enable_gui = lambda gui=None: None; ip.enable_matplotlib = lambda gui=None: ("inline", "module://copper_backend")
    from IPython.core.getipython import get_ipython; builtins.get_ipython = get_ipython
except Exception: ip = None


def fail(e, name):
    tb = e.__traceback__
    while tb and tb.tb_frame.f_code.co_filename != name and "<ipython-input" not in tb.tb_frame.f_code.co_filename and not tb.tb_frame.f_code.co_filename.startswith(os.path.join(os.environ.get("TMPDIR", "/tmp"), "ipykernel")): tb = tb.tb_next
    lines = traceback.format_exception(type(e), e, tb or (None if isinstance(e, SyntaxError) else e.__traceback__)); text = "".join(lines)
    if isinstance(e, ModuleNotFoundError) and e.name: text += "\nAdd it with:  %%pip install %s\n" % {"cv2": "opencv-python", "PIL": "pillow", "sklearn": "scikit-learn", "yaml": "pyyaml", "bs4": "beautifulsoup4", "serial": "pyserial"}.get(e.name.split(".")[0], e.name.split(".")[0])
    send(t="error", id=current[0], name=type(e).__name__, message=str(e), stack=text)


def run(code, count):
    name = "<cell %d>" % count
    if ip:
        res = ip.run_cell(code, store_history=False); e = res.error_before_exec or res.error_in_exec
        if e: fail(e, name); return False
        return True
    code = plain(code); import linecache; linecache.cache[name] = (len(code), None, code.splitlines(True), name); tree = ast.parse(code, name); last = tree.body.pop() if tree.body and isinstance(tree.body[-1], ast.Expr) else None
    quiet = code.rstrip().endswith(";"); flags = getattr(ast, "PyCF_ALLOW_TOP_LEVEL_AWAIT", 0)

    def go(c):
        v = eval(c, space)
        if c.co_flags & 0x80:
            import asyncio; loop = space.setdefault("__copper_loop__", asyncio.new_event_loop()); asyncio.set_event_loop(loop); v = loop.run_until_complete(v)
        return v
    if tree.body: go(compile(tree, name, "exec", flags))
    if last is not None:
        v = go(compile(ast.Expression(last.value), name, "eval", flags))
        if v is not None:
            space["_"] = v
            if not quiet: send(t="data", id=current[0], result=True, data=bundle(v))
    return True


todo = []; more = threading.Condition()


def read():
    for line in sys.stdin:
        m = json.loads(line)
        if m["t"] == "reply":
            with got: replies.append(m["text"]); got.notify()
        elif m["t"] == "stop":
            if running[0]:
                import _thread; _thread.interrupt_main()
        else:
            with more: todo.append(m); more.notify()
    os._exit(0)  # Copper is gone


threading.Thread(target=raw, daemon=True).start(); threading.Thread(target=read, daemon=True).start()
signal.signal(signal.SIGINT, lambda *a: (_ for _ in ()).throw(KeyboardInterrupt()) if running[0] else None)
send(t="ready", version=sys.version.split()[0], ipython=bool(ip))
while True:
    try:
        with more:
            while not todo: more.wait(0.5)
            m = todo.pop(0)
        current[0] = m["id"]; ok = False; replies.clear(); running[0] = True
        try: ok = run(m["code"], m["count"]); figures()
        except KeyboardInterrupt: running[0] = False; send(t="error", id=m["id"], name="Stopped", message="", stack="Stopped.")
        except SystemExit: ok = True
        except BaseException as e: running[0] = False; fail(e, "<cell %d>" % m["count"])
        running[0] = False; time.sleep(0.01); send(t="done", id=m["id"], ok=bool(ok))
    except KeyboardInterrupt: running[0] = False
