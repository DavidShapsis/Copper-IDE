// Draws how many people use Copper, from the download counts of the files in the release "counter". Runs once a day on
// GitHub. Usage: node scripts/stats.cjs <folder of the branch "stats"> < assets.json
const fs = require('fs');
const path = require('path');

/** Downloads per file, as of today. The last day in the list is replaced, so that running twice does no harm. */
function add(days, assets, day) {
  const files = Object.fromEntries(assets.map(a => [a.name, a.download_count]));
  return [...days.filter(d => d.day !== day), { day, files }].sort((a, b) =>
    a.day < b.day ? -1 : 1,
  );
}

const SYSTEMS = {
  'win32-x64': 'Windows',
  'darwin-arm64': 'Mac',
  'linux-x64': 'Linux and Chromebook',
  'linux-arm64': 'Raspberry Pi and ARM Linux',
};

/** What was new since the look before, where the first one starts at zero: { day, people, systems, versions, out }. */
function changes(days) {
  return days.map(({ day, files }, i) => {
    const before = i ? days[i - 1].files : {};
    const r = { day, people: 0, systems: {}, versions: {}, out: 0 };
    for (const [name, count] of Object.entries(files)) {
      const fresh = Math.max(0, count - (before[name] || 0));
      const [, version, system] = /^active-([\d.]+)-(.+)\.txt$/.exec(name) || [];
      if (name === 'opted-out.txt') {
        r.out = fresh;
      } else if (version && fresh) {
        r.people += fresh;
        r.systems[system] = (r.systems[system] || 0) + fresh;
        r.versions[version] = (r.versions[version] || 0) + fresh;
      }
    }
    return r;
  });
}

function chart(rows) {
  const last = rows.slice(-60);
  const top = Math.max(5, ...last.map(r => r.people));
  const W = 800;
  const H = 260;
  const step = (W - 60) / Math.max(last.length, 14);
  const bars = last.map((r, i) => {
    const h = (r.people / top) * (H - 70);
    const x = (50 + i * step).toFixed(1);
    return `<rect x="${x}" y="${(H - 35 - h).toFixed(1)}" width="${(step * 0.75).toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="#c8743c"><title>${r.day}: ${r.people}</title></rect>`;
  });
  const label = (x, y, text, anchor = 'start') =>
    `<text x="${x}" y="${y}" text-anchor="${anchor}" font-family="sans-serif" font-size="12" fill="#888">${text}</text>`;
  const ends = last.length
    ? [label(50, H - 12, last[0].day), label(W - 10, H - 12, last.at(-1).day, 'end')]
    : [];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<line x1="50" y1="${H - 35}" x2="${W - 10}" y2="${H - 35}" stroke="#888"/>
${[label(42, 39, top, 'end'), label(42, H - 31, 0, 'end'), label(50, 18, 'Copies of Copper in use per day'), ...ends, ...bars].join('\n')}
</svg>
`;
}

function page(rows, days) {
  const now = rows.at(-1) || { day: '-', people: 0, systems: {}, versions: {} };
  const week = rows.slice(-7);
  const average = week.length ? week.reduce((n, r) => n + r.people, 0) / week.length : 0;
  const files = (days.at(-1) || { files: {} }).files;
  const table = (title, all, name = x => x) =>
    `| ${title} | Copies |\n| --- | --- |\n${
      Object.entries(all)
        .sort((a, b) => b[1] - a[1])
        .map(([k, n]) => `| ${name(k)} | ${n} |`)
        .join('\n') || '| - | 0 |'
    }\n`;
  return `# How many people use Copper

![Copies of Copper in use per day](chart.svg)

- **Last day (${now.day}):** ${now.people}
- **Average of the last 7 days:** ${average.toFixed(1)}
- **Opted out, in total:** ${files['opted-out.txt'] || 0}

## The last day

${table('System', now.systems, k => SYSTEMS[k] || k)}
${table('Version', now.versions)}
This is an estimate: one person with two computers counts twice, and who is offline or opted out is not counted. It is updated once a day. All numbers are in [days.json](days.json).
`;
}

module.exports = { add, changes, page, chart };

if (require.main === module) {
  const dir = process.argv[2];
  const file = path.join(dir, 'days.json');
  const assets = JSON.parse(fs.readFileSync(0, 'utf8'));
  const old = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
  // The nightly run comes after midnight (UTC) and is about the day before. GitHub can start it hours late.
  const day = new Date(Date.now() - 12 * 3600 * 1000).toISOString().slice(0, 10);
  const days = add(old, assets, day);
  const rows = changes(days);
  fs.writeFileSync(file, `[\n${days.map(d => JSON.stringify(d)).join(',\n')}\n]\n`);
  fs.writeFileSync(path.join(dir, 'chart.svg'), chart(rows));
  fs.writeFileSync(path.join(dir, 'README.md'), page(rows, days));
}
