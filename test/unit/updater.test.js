'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const bootState = require('../../boot-state');
const { createUpdater, UpdateError } = require('../../src/core/updater');
const { buildRelease } = require('../../tools/release');

const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), `interip-${p}-`));
const keypair = () => crypto.generateKeyPairSync('ed25519');
const pem = (k, type) => k.export({ type, format: 'pem' });

/** Publica una versión de prueba en una carpeta y la sirve por HTTP local. */
async function setup() {
  const keys = keypair();
  const keyFile = path.join(tmp('key'), 'priv.pem');
  fs.writeFileSync(keyFile, pem(keys.privateKey, 'pkcs8'));
  const site = tmp('site');
  const server = http.createServer((req, res) => {
    const file = path.join(site, decodeURIComponent(req.url.split('?')[0]));
    if (!file.startsWith(site) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    const data = fs.readFileSync(file);
    res.writeHead(200, { 'content-length': data.length });
    res.end(data);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  async function publish(channel, version, extra) {
    const out = tmp('out');
    const r = await buildRelease({ channel, version, build: extra && extra.build || '1', out, key: keyFile, notes: extra && extra.notes || '', minShell: extra && extra.minShell });
    for (const f of fs.readdirSync(out)) fs.copyFileSync(path.join(out, f), path.join(site, f));
    return r;
  }
  function makeUpdater({ baseline = '2.0.0', shellApi = 1, publicKey } = {}) {
    const userData = tmp('ud');
    return {
      userData,
      u: createUpdater({
        userData, baselineVersion: baseline, shellApi,
        publicKeyPem: publicKey || pem(keys.publicKey, 'spki'),
        manifestUrl: (c) => `${base}/${c}.json`,
        timeoutMs: 2000,
      }),
    };
  }
  return { base, site, keys, publish, makeUpdater, close: () => server.close() };
}

test('compareVersions ordena estables y betas', () => {
  const c = bootState.compareVersions;
  assert.ok(c('2.0.1', '2.0.0') > 0);
  assert.ok(c('2.1.0', '2.0.9') > 0);
  assert.ok(c('2.0.0', '2.0.0-beta.5') > 0);
  assert.ok(c('2.0.0-beta.10', '2.0.0-beta.9') > 0);
  assert.ok(c('2.0.0-beta.2', '1.9.9') > 0);
  assert.equal(c('1.2.3', '1.2.3'), 0);
  assert.throws(() => c('abc', '1.0.0'));
});

test('src/version.json coincide con package.json', () => {
  const pkg = require('../../package.json');
  assert.equal(require('../../src/version.json').version, pkg.version);
});

test('la llave pública incluida en la app es válida', () => {
  const pub = require('../../src/core/pubkey');
  assert.doesNotThrow(() => crypto.createPublicKey(pub));
});

test('detecta una actualización estable más nueva, la descarga e instala', async () => {
  const s = await setup();
  try {
    await s.publish('stable', '2.1.0', { notes: 'Novedades de prueba' });
    const { u, userData } = s.makeUpdater();
    const r = await u.check('stable');
    assert.equal(r.isNewer, true);
    assert.equal(r.latest.version, '2.1.0');
    assert.equal(r.latest.notes, 'Novedades de prueba');
    const progress = [];
    await u.downloadAndInstall('2.1.0', (p) => progress.push(p));
    assert.equal(progress[progress.length - 1], 1);
    assert.equal(u.currentVersion(), '2.1.0');
    const boot = bootState.resolveBoot({ userData, baselineVersion: '2.0.0', shellApi: 1 });
    assert.equal(boot.version, '2.1.0');
    assert.ok(fs.existsSync(boot.file));
  } finally { s.close(); }
});

test('no ofrece nada si ya está en la última versión', async () => {
  const s = await setup();
  try {
    await s.publish('stable', '2.0.0');
    const { u } = s.makeUpdater();
    assert.equal((await u.check('stable')).isNewer, false);
  } finally { s.close(); }
});

test('canal beta: usa la mayor entre beta y estable; estable ignora la beta', async () => {
  const s = await setup();
  try {
    await s.publish('stable', '2.1.0');
    await s.publish('beta', '2.2.0', { build: '7' });
    const { u } = s.makeUpdater();
    const beta = await u.check('beta');
    assert.equal(beta.latest.version, '2.2.0-beta.7');
    assert.equal(beta.isNewer, true);
    const stable = await u.check('stable');
    assert.equal(stable.latest.version, '2.1.0');
    // si la estable ya superó a la beta, en beta se ofrece la estable
    await s.publish('stable', '2.2.0');
    assert.equal((await u.check('beta')).latest.version, '2.2.0');
  } finally { s.close(); }
});

test('rechaza una actualización firmada con otra llave', async () => {
  const s = await setup();
  try {
    await s.publish('stable', '2.1.0');
    const { u } = s.makeUpdater({ publicKey: pem(keypair().publicKey, 'spki') });
    await u.check('stable');
    await assert.rejects(() => u.downloadAndInstall('2.1.0'), (e) => e.code === 'BAD_SIGNATURE');
    assert.equal(u.currentVersion(), '2.0.0');
  } finally { s.close(); }
});

test('rechaza un paquete alterado (la huella no coincide)', async () => {
  const s = await setup();
  try {
    const r = await s.publish('stable', '2.1.0');
    const file = path.join(s.site, path.basename(r.bundlePath));
    const data = fs.readFileSync(file); data[data.length - 1] ^= 0xff; fs.writeFileSync(file, data);
    const { u } = s.makeUpdater();
    await u.check('stable');
    await assert.rejects(() => u.downloadAndInstall('2.1.0'), (e) => e.code === 'BAD_HASH');
    assert.equal(u.currentVersion(), '2.0.0');
  } finally { s.close(); }
});

test('no permite pasar una versión vieja como nueva (la firma incluye la versión)', async () => {
  const s = await setup();
  try {
    await s.publish('stable', '2.1.0');
    const manifestFile = path.join(s.site, 'stable.json');
    const m = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
    m.version = '9.9.9';                       // mismo paquete firmado, pero con otra versión
    fs.writeFileSync(manifestFile, JSON.stringify(m));
    const { u } = s.makeUpdater();
    await u.check('stable');
    await assert.rejects(() => u.downloadAndInstall('9.9.9'), (e) => e.code === 'BAD_SIGNATURE');
  } finally { s.close(); }
});

test('si pide una cáscara más nueva, avisa que hay que instalar el instalador', async () => {
  const s = await setup();
  try {
    await s.publish('stable', '2.1.0', { minShell: 2 });
    const { u } = s.makeUpdater({ shellApi: 1 });
    await u.check('stable');
    await assert.rejects(() => u.downloadAndInstall('2.1.0'), (e) => e.code === 'SHELL_TOO_OLD' && Boolean(e.shell && e.shell.page));
  } finally { s.close(); }
});

test('sin red devuelve un error claro; sin versiones publicadas también', async () => {
  const { u } = (await (async () => {
    const userData = tmp('ud');
    return { u: createUpdater({ userData, baselineVersion: '2.0.0', shellApi: 1, publicKeyPem: pem(keypair().publicKey, 'spki'),
      manifestUrl: () => 'http://127.0.0.1:1/stable.json', timeoutMs: 1000 }) };
  })());
  await assert.rejects(() => u.check('stable'), (e) => e.code === 'NETWORK');
  const s = await setup();
  try {
    const m = s.makeUpdater();
    await assert.rejects(() => m.u.check('stable'), (e) => e.code === 'NETWORK');   // 404 cuenta como no disponible
  } finally { s.close(); }
});

test('ignora manifiestos mal formados', async () => {
  const s = await setup();
  try {
    fs.writeFileSync(path.join(s.site, 'stable.json'), JSON.stringify({ version: 'basura', bundle: {} }));
    const { u } = s.makeUpdater();
    await assert.rejects(() => u.check('stable'), (e) => e instanceof UpdateError && e.code === 'NO_RELEASE');
  } finally { s.close(); }
});

test('volver a la versión anterior y luego a la del instalador', async () => {
  const s = await setup();
  try {
    await s.publish('stable', '2.1.0');
    const { u, userData } = s.makeUpdater();
    await u.check('stable');
    await u.downloadAndInstall('2.1.0');
    await s.publish('stable', '2.2.0');
    await u.check('stable');
    await u.downloadAndInstall('2.2.0');
    assert.equal(u.currentVersion(), '2.2.0');

    assert.equal(u.rollback().version, '2.1.0');
    assert.equal(bootState.resolveBoot({ userData, baselineVersion: '2.0.0', shellApi: 1 }).version, '2.1.0');
    bootState.markGood(userData);
    assert.equal(u.rollback().version, '2.0.0');
    assert.equal(bootState.resolveBoot({ userData, baselineVersion: '2.0.0', shellApi: 1 }), null);
    assert.throws(() => u.rollback(), (e) => e.code === 'NO_PREVIOUS');
    // la versión que se dejó atrás no se vuelve a ofrecer sola
    assert.equal((await u.check('stable')).isNewer, false);
  } finally { s.close(); }
});

test('si la versión nueva no llega a cargar bien, se descarta sola al siguiente arranque', async () => {
  const s = await setup();
  try {
    await s.publish('stable', '2.1.0');
    const { u, userData } = s.makeUpdater();
    await u.check('stable');
    await u.downloadAndInstall('2.1.0');
    const args = { userData, baselineVersion: '2.0.0', shellApi: 1 };
    assert.equal(bootState.resolveBoot(args).version, '2.1.0');     // primer arranque: se prueba
    // ...se cierra sin haber confirmado que cargó (markGood nunca se llamó)...
    assert.equal(bootState.resolveBoot(args), null);                // segundo arranque: vuelve a la del instalador
    assert.deepEqual(bootState.load(userData).bad, ['2.1.0']);
    assert.equal((await u.check('stable')).isNewer, false, 'no se vuelve a ofrecer una versión que falló');
  } finally { s.close(); }
});

test('si la versión nueva carga bien no se descarta', async () => {
  const s = await setup();
  try {
    await s.publish('stable', '2.1.0');
    const { u, userData } = s.makeUpdater();
    await u.check('stable');
    await u.downloadAndInstall('2.1.0');
    const args = { userData, baselineVersion: '2.0.0', shellApi: 1 };
    bootState.resolveBoot(args);
    bootState.markGood(userData);
    assert.equal(bootState.resolveBoot(args).version, '2.1.0');
  } finally { s.close(); }
});

test('si el instalador trae código más nuevo que la actualización guardada, manda el instalador', async () => {
  const s = await setup();
  try {
    await s.publish('stable', '2.1.0');
    const { u, userData } = s.makeUpdater();
    await u.check('stable');
    await u.downloadAndInstall('2.1.0');
    assert.equal(bootState.resolveBoot({ userData, baselineVersion: '2.5.0', shellApi: 1 }), null);
  } finally { s.close(); }
});

test('limpia paquetes viejos y conserva el actual y el anterior', async () => {
  const s = await setup();
  try {
    const { u, userData } = s.makeUpdater();
    for (const v of ['2.1.0', '2.2.0', '2.3.0']) {
      await s.publish('stable', v);
      await u.check('stable');
      await u.downloadAndInstall(v);
    }
    const files = fs.readdirSync(path.join(userData, 'updates', 'bundles')).sort();
    assert.deepEqual(files, ['bundle-2.2.0.asar', 'bundle-2.3.0.asar']);
  } finally { s.close(); }
});
