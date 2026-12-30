// Draws the Copper logo: a circuit board trace in the shape of a C, with two pads and a prompt.
// Usage: node scripts/icon.cjs (needs Playwright and Python with Pillow). The results are kept in the repo.
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const root = path.join(__dirname, '..');
const defs = `<defs><linearGradient id="c" gradientUnits="userSpaceOnUse" x1="22" y1="20" x2="82" y2="80"><stop offset="0" stop-color="#ffc794"/><stop offset=".45" stop-color="#e08a4e"/><stop offset="1" stop-color="#b3592a"/></linearGradient><linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1c2c29"/><stop offset="1" stop-color="#0f1817"/></linearGradient></defs>`;
const tile = '<rect x="3" y="3" width="94" height="94" rx="21" fill="url(#b)"/>';
const trace = (w, r) =>
  `<path d="M72 34 60.5 22.5h-21L22.5 39.5v21l17 17h21L72 66" fill="none" stroke="url(#c)" stroke-width="${w}" stroke-linejoin="round"/><circle cx="72" cy="34" r="${r}" fill="url(#c)"/><circle cx="72" cy="66" r="${r}" fill="url(#c)"/>`;

const holes = c =>
  `<circle cx="72" cy="34" r="4.6" fill="${c}"/><circle cx="72" cy="66" r="4.6" fill="${c}"/>`;

const prompt = c =>
  `<path d="M42 41l9 9-9 9" fill="none" stroke="${c}" stroke-width="7.5" stroke-linecap="round" stroke-linejoin="round"/>`;

const svg = (body, box = '0 0 100 100') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}">${defs}${body}</svg>`;

const full = svg(tile + trace(11, 10.5) + holes('#14201e') + prompt('#dfe9e6'));
const small = svg(
  `<rect width="100" height="100" rx="20" fill="url(#b)"/>` + trace(15, 13),
  '0 0 100 100',
);
module.exports = { full, small };
if (require.main === module) {
  (async () => {
    fs.writeFileSync(path.join(root, 'resources/logo.svg'), full);
    fs.writeFileSync(path.join(root, 'plugins/copper/media/logo.svg'), full);
    const { chromium } = require('playwright');
    const b = await chromium.launch();
    const p = await b.newPage();
    const d = fs.mkdtempSync('/tmp/icon-');
    for (const s of [16, 20, 24, 32, 40, 48, 64, 128, 256]) {
      await p.setViewportSize({ width: s, height: s });
      await p.setContent(
        `<style>*{margin:0}svg{display:block;width:${s}px;height:${s}px}</style>${s < 32 ? small : full}`,
      );
      await p.screenshot({ path: `${d}/${s}.png`, omitBackground: true });
    }
    await b.close();
    fs.copyFileSync(`${d}/256.png`, path.join(root, 'resources/icon.png'));
    fs.copyFileSync(`${d}/128.png`, path.join(root, 'plugins/copper/media/icon.png'));
    cp.execFileSync('python3', [
      '-c',
      `from PIL import Image;import sys;S=[16,20,24,32,40,48,64,128,256];I=[Image.open(f"{sys.argv[1]}/{s}.png").convert("RGBA") for s in S];I[-1].save(sys.argv[2],sizes=[(s,s) for s in S],append_images=I[:-1])`,
      d,
      path.join(root, 'resources/icon.ico'),
    ]);
    console.log('icons written');
  })();
}
