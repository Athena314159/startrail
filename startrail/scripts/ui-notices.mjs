import fs from 'node:fs';
import path from 'node:path';
const { packages } = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'));
const notices = [];
for (const [dir, pkg] of Object.entries(packages)) {
  if (!dir || pkg.dev || pkg.optional || !fs.existsSync(dir)) continue;
  const names = fs.readdirSync(dir).filter((s) => /^(licen[cs]e|notice)(\.(txt|md))?$/i.test(s));
  const text = names.map((s) => fs.readFileSync(path.join(dir, s), 'utf8')).join('\n');
  notices.push([dir.split('node_modules/').at(-1) + ' ' + pkg.version, pkg.license, text].join('\n'));
}
fs.writeFileSync('src/ui/dist/THIRD-PARTY-NOTICES.txt', notices.join('\n\n'));
