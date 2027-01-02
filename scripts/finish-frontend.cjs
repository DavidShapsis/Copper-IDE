// Gives the built frontend Copper's look: logo, icons, fonts and styles. Everything here is appearance only.
const fs = require('fs');
const path = require('path');
const { full, small } = require('./icon.cjs');
const root = path.join(__dirname, '..');
const out = path.join(root, 'lib/frontend');
const look = path.join(root, 'resources/look');
const f = path.join(out, 'index.html');
const url = s => `url("data:image/svg+xml;base64,${Buffer.from(s).toString('base64')}")`;
// The icon font keeps its name and code points, so every icon in the app changes shape without any code knowing.
for (const css of ['bundle.css', 'secondary-window.css']) {
  const p = path.join(out, css);
  let n = 0;
  const t = fs
    .readFileSync(p, 'utf8')
    .replace(
      /(font-family:codicon;font-display:block;src:url\()(?:data:font\/ttf;base64,[^)]+|copper-icons\.ttf)\)/g,
      (_, a) => (n++, `${a}copper-icons.ttf)`),
    );
  if (!n) {
    throw new Error(`The icon font moved, so this needs a new look: ${css}`);
  }
  fs.writeFileSync(p, t);
}
fs.copyFileSync(path.join(look, 'icons.ttf'), path.join(out, 'copper-icons.ttf'));
fs.copyFileSync(path.join(look, 'copper.css'), path.join(out, 'copper.css'));
for (const w of fs.readdirSync(look).filter(x => x.endsWith('.woff2'))) {
  fs.copyFileSync(path.join(look, w), path.join(out, w));
}
const link = '<link rel="stylesheet" href="./copper.css">';
// The loading screen inside the window shows the same as resources/splash.html, over the whole window.
const splash = fs.readFileSync(path.join(__dirname, '../resources/splash.html'), 'utf8');
const loading = splash.match(/<main.*<\/main>/s)[0];
const rules = splash
  .match(/<style>(.*)<\/style>/s)[1]
  .replace(/html,body\{.*?\}html.*?\}main:target\{.*?\}/, '');
const frames = rules.match(/@keyframes \w+\{(?:[^{}]*\{[^{}]*\})+\}/g);
const loadingStyle =
  frames.join('') +
  `.theia-preload{${frames.reduce((css, f) => css.replace(f, ''), rules)}main{width:100%;border:0;border-radius:0}main>*{animation:none}}`;
let h = fs
  .readFileSync(f, 'utf8')
  .replace(/<style id="copper">.*?<\/style>\n?(<script>.*?<\/script>\n?)?/s, '')
  .replace(link, '')
  .replace(
    /<div class="theia-preload">.*?<\/div>/s,
    () => `<div class="theia-preload">${loading}</div>`,
  );
fs.writeFileSync(
  f,
  h.replace(
    '</head>',
    `<style id="copper">.theia-icon{background:${url(small)} center/24px no-repeat;width:24px!important;height:24px!important;margin:4px 6px 4px 12px!important}.theia-preload{background:#121917!important}${loadingStyle}.theia-preload::after{display:none!important}.theia-aboutDialog::before{content:"";flex:none;display:block;width:72px;height:72px;background:${url(full)} center/contain no-repeat;margin-bottom:8px}</style>\n<script>try { if (!/light/i.test(localStorage.getItem('theme') || '')) localStorage.setItem('theme', 'dark'); } catch {} // start dark until the Copper theme is loaded\n</script>\n${link}</head>`,
  ),
);
const s = path.join(out, 'secondary-window.html');
h = fs.readFileSync(s, 'utf8').replace(link, '');
fs.writeFileSync(s, h.replace('</head>', link + '</head>'));
console.log('Copper look added to the frontend');
