// Bundles the 3D, G-code and board viewers into plugins/copper/media/maker. Usage: make-viewers.cjs <folder with three, occt-import-js, pcb-stackup, whats-that-gerber and esbuild installed>
const path = require('path');
const fs = require('fs');
const dir = path.resolve(process.argv[2]);
const M = path.join(dir, 'node_modules');
const root = path.join(__dirname, '../plugins/copper');
const out = path.join(root, 'media/maker');
const lib = n => path.join(M, n);
fs.writeFileSync(
  path.join(dir, 'prettier-all.mjs'),
  "export { format } from 'prettier/standalone';" +
    ['html', 'postcss', 'babel', 'estree', 'markdown', 'yaml', 'typescript']
      .map((p, i) => `import * as p${i} from 'prettier/plugins/${p}';`)
      .join('') +
    'export const plugins = [p0, p1, p2, p3, p4, p5, p6];',
);
require(lib('esbuild')).buildSync({
  entryPoints: [path.join(dir, 'prettier-all.mjs')],
  outfile: path.join(root, 'media/prettier.js'),
  bundle: true,
  minify: true,
  format: 'cjs',
  platform: 'node',
  charset: 'ascii',
  legalComments: 'eof',
});
require(lib('esbuild'))
  .build({
    entryPoints: ['three-d.js', 'pcb.js'].map(f => path.join(root, 'viewers', f)),
    outdir: out,
    bundle: true,
    minify: true,
    format: 'iife',
    target: 'chrome120',
    charset: 'ascii',
    legalComments: 'eof',
    nodePaths: [M],
    define: { global: 'globalThis', 'process.env.NODE_ENV': '"production"' },
    inject: [path.join(root, 'viewers/node.js')],
    alias: {
      stream: lib('readable-stream'),
      events: lib('events'),
      util: lib('util'),
      string_decoder: lib('string_decoder'),
      buffer: lib('buffer'),
    },
  })
  .then(() => {
    for (const [a, b] of [
      ['occt-import-js.js', 'occt.js'],
      ['occt-import-js.wasm', 'occt.wasm'],
      ['license.occt-import-js.txt', 'LICENSE-occt-import-js.txt'],
      ['license.occt.txt', 'LICENSE-OpenCascade.txt'],
    ]) {
      fs.copyFileSync(path.join(M, 'occt-import-js/dist', a), path.join(out, b));
    }
    for (const f of fs.readdirSync(out)) {
      console.log(f, fs.statSync(path.join(out, f)).size);
    }
  });
