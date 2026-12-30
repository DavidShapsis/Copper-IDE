// The Gerber reader was written for Node, so it expects these.
export { Buffer } from 'buffer';
export const process = {
  env: {},
  nextTick: (f, ...a) => queueMicrotask(() => f(...a)),
  browser: true,
  version: '',
  versions: {},
  on() {},
  emitWarning() {},
};
