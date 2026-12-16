'use strict';
/**
 * Construye una actualización lista para publicar: un paquete .asar firmado + el archivo <canal>.json.
 *
 *   node tools/release.js --channel beta|stable [--version 2.1.0] [--notes "texto"] [--out dist-release]
 *                         [--key ruta.pem] [--min-shell 1]
 *
 * La llave privada se toma de --key, de la variable RELEASE_SIGNING_KEY (contenido PEM)
 * o de .secrets/release-private.pem.
 *
 * Versión: en "stable" es la de package.json. En "beta" se le agrega -beta.N (N = número de
 * ejecución, o la fecha/hora si se corre en tu PC), así la beta siempre es menor que la estable final.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const asar = require('@electron/asar');

const root = path.join(__dirname, '..');

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue;
    const key = argv[i].slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[key] = true; else { out[key] = next; i++; }
  }
  return out;
}

function loadPrivateKey(keyPath) {
  if (keyPath) return fs.readFileSync(keyPath, 'utf8');
  if (process.env.RELEASE_SIGNING_KEY) return process.env.RELEASE_SIGNING_KEY.replace(/\\n/g, '\n');
  const def = path.join(root, '.secrets', 'release-private.pem');
  if (fs.existsSync(def)) return fs.readFileSync(def, 'utf8');
  throw new Error('No se encontró la llave privada. Ejecuta "npm run keygen" o define RELEASE_SIGNING_KEY.');
}

function copyDir(from, to, skip) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    if (skip && skip(e.name)) continue;
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (e.isDirectory()) copyDir(a, b, skip); else fs.copyFileSync(a, b);
  }
}

async function buildRelease(options) {
  const channel = options.channel;
  if (!['stable', 'beta'].includes(channel)) throw new Error('Usa --channel stable o --channel beta.');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const baseVersion = options.version || pkg.version;
  if (!/^\d+\.\d+\.\d+$/.test(baseVersion)) throw new Error(`La versión debe ser x.y.z (recibida: ${baseVersion}).`);
  const stamp = options.build || process.env.GITHUB_RUN_NUMBER ||
    new Date().toISOString().replace(/\D/g, '').slice(2, 12);       // aammddhhmm
  const version = channel === 'beta' ? `${baseVersion}-beta.${stamp}` : baseVersion;
  const minShell = Number(options.minShell || options['min-shell'] || 1);
  const outDir = path.resolve(root, options.out || 'dist-release');

  // 1) Carpeta temporal con el código (src) y la versión estampada
  const stage = fs.mkdtempSync(path.join(require('os').tmpdir(), 'interip-stage-'));
  try {
    copyDir(options.srcDir || path.join(root, 'src'), stage);
    fs.writeFileSync(path.join(stage, 'version.json'), JSON.stringify({ version }) + '\n');

    // 2) Paquete .asar
    fs.rmSync(outDir, { recursive: true, force: true });
    fs.mkdirSync(outDir, { recursive: true });
    const bundleName = `bundle-${version}.asar`;
    const bundlePath = path.join(outDir, bundleName);
    await asar.createPackage(stage, bundlePath);

    // 3) Huella y firma
    const data = fs.readFileSync(bundlePath);
    const sha256 = crypto.createHash('sha256').update(data).digest('hex');
    const { signedMessage } = require('../src/core/updater');
    const sig = crypto.sign(null, signedMessage({ version, minShell, sha256 }),
      crypto.createPrivateKey(loadPrivateKey(options.key))).toString('base64');

    // 4) Manifiesto del canal
    const repo = options.repo || process.env.GITHUB_REPOSITORY || require('../src/config').REPO;
    const installersBase = `https://github.com/${repo}/releases/download/installers`;
    const manifest = {
      name: 'Inter-IP',
      channel,
      version,
      date: new Date().toISOString(),
      notes: typeof options.notes === 'string' ? options.notes : '',
      minShell,
      bundle: { url: bundleName, sha256, sig, size: data.length },
      shell: {
        page: `https://github.com/${repo}/releases/tag/installers`,
        win: `${installersBase}/Inter-IP-Setup.exe`,
        macArm: `${installersBase}/Inter-IP-mac-arm64.dmg`,
        macIntel: `${installersBase}/Inter-IP-mac-x64.dmg`,
        linux: `${installersBase}/Inter-IP-linux.AppImage`,
      },
    };
    fs.writeFileSync(path.join(outDir, `${channel}.json`), JSON.stringify(manifest, null, 2) + '\n');
    return { version, channel, outDir, bundlePath, manifest };
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

module.exports = { buildRelease };

if (require.main === module) {
  const args = parseArgs(process.argv.slice(2));
  buildRelease(args).then((r) => {
    console.log(`Listo: ${r.channel} ${r.version}`);
    console.log(`  Carpeta: ${r.outDir}`);
    console.log(`  Archivos: ${path.basename(r.bundlePath)}, ${r.channel}.json`);
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `version=${r.version}\n`);
  }).catch((e) => { console.error('Error:', e.message); process.exit(1); });
}
