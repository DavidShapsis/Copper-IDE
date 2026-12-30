// Teaches the Python checker about MicroPython: machine, network, rp2, esp32 and so on, plus the extra functions in standard modules.
// They sit with the third-party stubs, so a real installed package with the same name (such as neopixel on a Pi) still wins.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const T = path.join(root, 'plugins', 'basedpyright', 'dist', 'typeshed-fallback');
const to = path.join(T, 'stubs', 'micropython');
fs.rmSync(to, { recursive: true, force: true });
fs.cpSync(path.join(root, 'vendor', 'micropython-stubs'), to, { recursive: true });
const MARK = '\n# MicroPython\n';
const d = (sig, doc) => `def ${sig}:\n    """MicroPython only. ${doc}"""\n    ...\n`;

const ADD = {
  'time.pyi':
    d('sleep_ms(ms: int, /) -> None', 'Wait for a number of milliseconds.') +
    d('sleep_us(us: int, /) -> None', 'Wait for a number of microseconds.') +
    d(
      'ticks_ms() -> int',
      'A millisecond counter that wraps around. Compare values with ticks_diff.',
    ) +
    d(
      'ticks_us() -> int',
      'A microsecond counter that wraps around. Compare values with ticks_diff.',
    ) +
    d('ticks_cpu() -> int', 'The finest counter the chip has.') +
    d('ticks_add(ticks: int, delta: int, /) -> int', 'Move a ticks value forward or back.') +
    d(
      'ticks_diff(ticks1: int, ticks2: int, /) -> int',
      'ticks1 minus ticks2, correct even when the counter wrapped.',
    ),
  'gc.pyi':
    d('mem_free() -> int', 'Free memory in bytes.') +
    d('mem_alloc() -> int', 'Memory in use, in bytes.'),
  'sys/__init__.pyi': d(
    'print_exception(exc: BaseException, file: Any = ..., /) -> None',
    'Print an error with its traceback.',
  ),
  'os/__init__.pyi':
    d('sync() -> None', 'Write everything to storage.')
      .replace(/^/, 'if sys.platform == "win32":\n')
      .replace(/\n(?=.)/g, '\n    ') +
    d('dupterm(stream_object: Any, index: int = 0, /) -> Any', 'Copy the REPL to a stream.') +
    d(
      'mount(fsobj: Any, mount_point: str, /, *, readonly: bool = False) -> None',
      'Mount a filesystem, such as an SD card.',
    ) +
    d('umount(mount_point: Any, /) -> None', 'Unmount a filesystem.') +
    d(
      'ilistdir(dir: str = ..., /) -> Iterator[tuple[Any, ...]]',
      'Entries with name, type, inode and size.',
    ),
  'asyncio/__init__.pyi':
    'from typing import Any as _Any, Awaitable as _Awaitable\nasync ' +
    d('sleep_ms(ms: int, /) -> None', 'Wait for a number of milliseconds.') +
    'async ' +
    d(
      'wait_for_ms(awaitable: _Awaitable[_Any], timeout: int) -> _Any',
      'Like wait_for, in milliseconds.',
    ) +
    'class ThreadSafeFlag:\n    """MicroPython only. An event that an interrupt may set."""\n    def set(self) -> None: ...\n    def clear(self) -> None: ...\n    async def wait(self) -> None: ...\n',
};
for (const [f, add] of Object.entries(ADD)) {
  const p = path.join(T, 'stdlib', f);
  const t = fs.readFileSync(p, 'utf8').split(MARK)[0];
  fs.writeFileSync(p, t.trimEnd() + '\n' + MARK + add);
}
console.log('MicroPython stubs added');
