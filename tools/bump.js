'use strict';
/**
 * Sube la versión de la app en los dos lugares donde vive (package.json y src/version.json).
 * Uso:  npm run bump -- 2.1.0      (o: patch | minor | major)
 */

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const pkgFile = path.join(root, 'package.json');
const verFile = path.join(root, 'src', 'version.json');

const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
const arg = process.argv[2];
if (!arg) { console.log(`Versión actual: ${pkg.version}\nUso: npm run bump -- 2.1.0   (o patch | minor | major)`); process.exit(0); }

let next = arg;
const [maj, min, pat] = pkg.version.split('.').map(Number);
if (arg === 'patch') next = `${maj}.${min}.${pat + 1}`;
else if (arg === 'minor') next = `${maj}.${min + 1}.0`;
else if (arg === 'major') next = `${maj + 1}.0.0`;
if (!/^\d+\.\d+\.\d+$/.test(next)) { console.error('La versión debe ser x.y.z (ej. 2.1.0).'); process.exit(1); }

pkg.version = next;
fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + '\n');
fs.writeFileSync(verFile, JSON.stringify({ version: next }) + '\n');
console.log(`Versión: ${next}  (package.json y src/version.json)`);
