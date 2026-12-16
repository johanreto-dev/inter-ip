'use strict';
/**
 * Utilidades para las pruebas de extremo a extremo: abren la app real (Electron) con un archivo
 * hosts y una carpeta de datos temporales, y la controlan con Playwright.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const { _electron } = require('playwright-core');
const { buildRelease } = require('../../tools/release');

const root = path.join(__dirname, '..', '..');
const electronPath = require('electron');

const SAMPLE_HOSTS = [
  '# Copyright (c) Microsoft Corp.',
  '#\t127.0.0.1       localhost',
  '127.0.0.1 miapp.local',
  '',
  '#CRFA Nueva Esperanza',
  '#100.114.62.115 ucursos.uayki.com',
  '#100.114.62.115 u.com',
  '#100.114.62.115 mundo.uayki.com ucursos.com ucloudnet.com ucloud.com uadmin.com',
  '',
  '#CRFA Antioquia',
  '100.87.206.84 ucursos.uayki.com',
  '100.87.206.84 u.com',
  '100.87.206.84 mundo.uayki.com ucursos.com ucloudnet.com ucloud.com uadmin.com',
  '',
].join(os.platform() === 'win32' ? '\r\n' : '\n');

function tmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `interip-${prefix}-`));
}

/** Abre la app. Devuelve { app, page, hostsFile, userData, close } */
async function launch({ hosts = SAMPLE_HOSTS, userData, env = {}, scheme = 'light', width = 1020, height = 780, packagedExe } = {}) {
  const dir = tmpDir('e2e');
  const hostsFile = path.join(dir, 'hosts');
  if (!fs.existsSync(hostsFile)) fs.writeFileSync(hostsFile, hosts);
  userData = userData || path.join(dir, 'userdata');
  const app = await _electron.launch({
    executablePath: packagedExe || electronPath,
    args: packagedExe ? ['--no-sandbox'] : [root, '--no-sandbox'],
    env: Object.assign({}, process.env, {
      INTERIP_HOSTS: hostsFile,
      INTERIP_USERDATA: userData,
      INTERIP_E2E: '1',
      INTERIP_NO_RELAUNCH: '1',
      // sin tocar la red: solo "CRFA Antioquia" (100.87.206.84) responde, en 18 ms
      INTERIP_PROBE_FAKE: '{"100.87.206.84": 18}',
    }, env),
    colorScheme: scheme,
  });
  const page = await app.firstWindow();
  await page.setViewportSize({ width, height }).catch(() => {});
  await page.waitForSelector('#statusCard .status-name', { timeout: 15000 });
  return {
    app, page, hostsFile, userData, dir,
    read: () => fs.readFileSync(hostsFile, 'utf8'),
    close: async () => { await app.close().catch(() => {}); },
  };
}

async function shot(page, name) {
  const dir = path.join(__dirname, 'shots');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${name}.png`);
  await page.screenshot({ path: file });
  return file;
}

/**
 * Levanta un "GitHub falso" local que sirve las actualizaciones.
 *   real=false: se firma con llaves de prueba y la app las acepta (modo desarrollo).
 *   real=true : se firma con la llave real del proyecto (.secrets/), para probar la app empaquetada.
 */
async function withUpdateServer(fn, { real = false } = {}) {
  let keys = null;
  let keyFile;
  if (!real) {
    keys = crypto.generateKeyPairSync('ed25519');
    keyFile = path.join(tmpDir('key'), 'priv.pem');
    fs.writeFileSync(keyFile, keys.privateKey.export({ type: 'pkcs8', format: 'pem' }));
  }
  const site = tmpDir('site');
  const server = http.createServer((req, res) => {
    const file = path.join(site, decodeURIComponent(req.url.split('?')[0]));
    if (!file.startsWith(site) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    const data = fs.readFileSync(file);
    res.writeHead(200, { 'content-length': data.length });
    res.end(data);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const publish = async (channel, version, extra = {}) => {
    const out = tmpDir('out');
    const r = await buildRelease(Object.assign({ channel, version, build: '1', out, key: keyFile }, extra));
    for (const f of fs.readdirSync(out)) fs.copyFileSync(path.join(out, f), path.join(site, f));
    return r;
  };
  const env = real
    ? { INTERIP_UPDATE_BASE: base }
    : {
      INTERIP_FORCE_UPDATER: '1',
      INTERIP_UPDATE_BASE: base,
      INTERIP_TEST_PUBKEY: keys.publicKey.export({ type: 'spki', format: 'pem' }),
    };
  try { await fn({ publish, env, base, keyFile }); } finally { server.close(); }
}

module.exports = { launch, shot, tmpDir, SAMPLE_HOSTS, root, withUpdateServer };
