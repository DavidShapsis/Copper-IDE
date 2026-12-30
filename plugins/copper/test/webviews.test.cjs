// Parses the script of every window, because a slip in one of them only shows as an empty window.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const pages = path.join(__dirname, '../src/pages');
let count = 0;
for (const file of fs.readdirSync(pages).filter(f => f.endsWith('.js'))) {
  try {
    new vm.Script(`(async()=>{${fs.readFileSync(path.join(pages, file), 'utf8')}\n})`);
    count++;
  } catch (e) {
    console.error(`${file}: ${e.message}`);
    process.exitCode = 1;
  }
}
console.log(count >= 9 ? 'webviews ok' : 'webviews: too few scripts found', count);
