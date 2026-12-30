// Bundles the noVNC viewer (MPL-2.0) for the remote desktop tab. Usage: node scripts/make-novnc.cjs <folder with node_modules/@novnc/novnc>
const path = require('path');
const fs = require('fs');
const dir = path.resolve(process.argv[2]);
const v = JSON.parse(
  fs.readFileSync(path.join(dir, 'node_modules/@novnc/novnc/package.json')),
).version;
require('esbuild')
  .build({
    stdin: { contents: "import RFB from '@novnc/novnc'; window.RFB = RFB;", resolveDir: dir },
    bundle: true,
    minify: true,
    format: 'iife',
    target: 'chrome130',
    legalComments: 'none',
    // An inline script cannot wait at its top level, so the H.264 check finishes in the background instead.
    plugins: [
      {
        name: 'no-top-level-await',
        setup(b) {
          b.onLoad({ filter: /util.browser\.js$/ }, a => {
            const s = fs.readFileSync(a.path, 'utf8');
            const out = s.replace(
              /^(supportsWebCodecsH264Decode) = await (\w+\(\));$/m,
              '$2.then(v => { $1 = v; });',
            );
            if (s === out) {
              throw new Error('noVNC changed, so this step needs a new look.');
            }
            return { contents: out };
          });
        },
      },
    ],
    banner: {
      js: `/* noVNC ${v}, Mozilla Public License 2.0, source: https://github.com/novnc/noVNC/tree/v${v} One line is changed, see scripts/make-novnc.cjs */`,
    },
    outfile: path.join(__dirname, '../plugins/copper/media/novnc.js'),
  })
  .then(() => console.log('noVNC', v, 'bundled'));
