"""Builds vendor/micropython-stubs from the micropython-stubs wheels (MIT, github.com/Josverl/micropython-stubs).
Usage: make-stubs.py <folder with rp2/ esp32/ samd/ stdlib/ unpacked>. The Pico is the base; what only the ESP32 or SAMD21 has is added."""
import ast, pathlib, shutil, sys
src, out = pathlib.Path(sys.argv[1]), pathlib.Path(__file__).parent.parent / 'vendor' / 'micropython-stubs'
BUILTIN = pathlib.Path(__file__).parent.parent / 'plugins/basedpyright/dist/typeshed-fallback/stdlib'
SKIP = {'requests', 'websocket', 'webrepl', 'webrepl_setup', '_boot', '_boot_fat', 'inisetup', 'flashbdev', '__builtins__', 'upysh', 'uwebsocket'}
shutil.rmtree(out, ignore_errors=True); out.mkdir(parents=True)
have = lambda n: (BUILTIN / n).exists() or (BUILTIN / (n + '.pyi')).exists()
names = lambda n: [n.name] if hasattr(n, 'name') else [n.target.id] if isinstance(n, ast.AnnAssign) and isinstance(n.target, ast.Name) else [t.id for t in n.targets if isinstance(t, ast.Name)] if isinstance(n, ast.Assign) else []
def merge(base, extra, chip):
    a, b = ast.parse(base), ast.parse(extra); known = {k: n for n in a.body for k in names(n)}; lines = base.splitlines(); tail, inside = [], []
    have_imports = {ast.unparse(n) for n in a.body if isinstance(n, (ast.Import, ast.ImportFrom))}
    imports = [ast.unparse(n) for n in b.body if isinstance(n, (ast.Import, ast.ImportFrom)) and '__future__' not in ast.unparse(n) and ast.unparse(n) not in have_imports]
    for n in b.body:
        for k in names(n):
            if k not in known: tail.append(ast.unparse(n))
            elif isinstance(n, ast.ClassDef) and isinstance(known[k], ast.ClassDef):
                mine = {x for m in known[k].body for x in names(m)}; new = [ast.unparse(m) for m in n.body if names(m) and names(m)[0] not in mine]
                if new: inside.append((known[k].end_lineno, [''] + ['    ' + l for t in new for l in t.splitlines()]))
    for at, new in sorted(inside, reverse=True): lines[at:at] = new
    return '\n'.join(lines + ['', f'# only on {chip}', *imports, *tail]) + '\n'
for board in ('rp2', 'esp32', 'samd'):
    for f in sorted((src / board).iterdir()):
        n = f.name.removesuffix('.pyi')
        if n in SKIP or n.endswith(('.md', '.toml', '.dist-info')) or have(n): continue
        to = out / f.name
        if f.is_dir(): to.exists() or shutil.copytree(f, to)
        elif not to.exists(): shutil.copy(f, to)
        elif n in ('machine', 'network', 'bluetooth') and board != 'rp2': to.write_text(merge(to.read_text(), f.read_text(), {'esp32': 'the ESP32', 'samd': 'the SAMD21 and SAMD51'}[board]))
shutil.copytree(src / 'stdlib/_mpy_shed', out / '_mpy_shed'); shutil.copy(src / 'rp2/LICENSE.md', out / 'LICENSE.md')
for f in out.rglob('*.pyi'): compile(f.read_text(), str(f), 'exec')
print(sum(1 for _ in out.rglob('*.pyi')), 'files,', sum(f.stat().st_size for f in out.rglob('*')) // 1024, 'KB')
