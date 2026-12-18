// "Build" for a plain Node app: syntax-check every source file and parse the framework JSON.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const files = [];
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
  const p = path.join(d, e.name);
  if (e.isDirectory()) walk(p); else if (/\.(m?js)$/.test(e.name)) files.push(p);
});
['src', 'scripts'].forEach(walk);
for (const f of files) execFileSync(process.execPath, ['--check', f], { stdio: 'inherit' });
const fw = fs.readdirSync('data/frameworks').filter((f) => f.endsWith('.json'));
for (const f of fw) JSON.parse(fs.readFileSync(path.join('data/frameworks', f), 'utf8'));
console.log(`build ok: ${files.length} source files checked, ${fw.length} framework file(s) parsed`);
