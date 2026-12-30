// Stands in for a native module that cannot be built here. Theia then uses the certificates that ship with Electron.
exports.Crypt32 = class {
  next() {
    return undefined;
  }
  done() {}
};
