'use strict';
const BASE_RX = new RegExp(require('../../src/version.json').version.replace(/\./g, '\\.'));
/**
 * Prueba la app YA EMPAQUETADA (como la recibe el equipo), con actualizaciones firmadas con la llave real.
 *   1) npx electron-builder --win --dir "-c.win.requestedExecutionLevel=asInvoker" "-c.directories.output=dist-test"
 *   2) node test/e2e/packaged.js [ruta/a/Inter-IP.exe]
 */

const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { launch, shot, tmpDir, root, withUpdateServer } = require('./harness');
const bootState = require('../../boot-state');

const exe = process.argv[2] || path.join(root, 'dist-test', 'win-unpacked', 'Inter-IP.exe');
if (!fs.existsSync(exe)) { console.error('No existe la app empaquetada:', exe); process.exit(2); }
if (!fs.existsSync(path.join(root, '.secrets', 'release-private.pem'))) { console.error('Falta .secrets/release-private.pem (npm run keygen)'); process.exit(2); }

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('empaquetada: abre, lee el hosts y avisa que falta configurar el repositorio', async () => {
  const t = await launch({ packagedExe: exe });
  try {
    assert.equal(await t.page.locator('.kit').count(), 2);
    assert.match(await t.page.locator('#footVersion').innerText(), BASE_RX);
    await t.page.click('#btnSettings');
    await t.page.locator('#sCheck').waitFor();
    assert.match(await t.page.locator('.modal').innerText(), /aún no están configuradas/);
    await shot(t.page, 'p1-empaquetada');
  } finally { await t.close(); }
});

test('empaquetada: actualización firmada con la llave real -> instala, arranca y vuelve atrás', async () => {
  await withUpdateServer(async ({ publish, env }) => {
    await publish('stable', '9.0.0', { notes: 'Prueba con la app empaquetada' });
    const t = await launch({ packagedExe: exe, env });
    const userData = t.userData;
    try {
      await t.page.locator('#updatePill:not([hidden])').waitFor({ timeout: 15000 });
      await t.page.click('#updatePill');
      await t.page.click('#updGo');
      await t.page.locator('.modal h3', { hasText: /reiniciando/i }).waitFor({ timeout: 20000 });
      assert.equal(bootState.load(userData).current.version, '9.0.0');
    } finally { await t.close(); }

    const t2 = await launch({ packagedExe: exe, userData, env });
    try {
      await t2.page.waitForFunction(() => /9\.0\.0/.test(document.querySelector('#footVersion').textContent));
      assert.match(await t2.page.locator('#footVersion').innerText(), /actualizada/);
      assert.equal(await t2.page.locator('.kit').count(), 2);
      await t2.page.waitForTimeout(600);
      assert.equal(bootState.load(userData).pending, null);
      await t2.page.click('#btnSettings');
      await t2.page.locator('#sRollback').click();
      await t2.page.click('#cfOk');
      await t2.page.waitForTimeout(500);
      assert.equal(bootState.load(userData).current, null);
    } finally { await t2.close(); }

    const t3 = await launch({ packagedExe: exe, userData, env });
    try {
      assert.match(await t3.page.locator('#footVersion').innerText(), BASE_RX);
    } finally { await t3.close(); }
  }, { real: true });
});

test('empaquetada: una actualización rota se descarta y la app sigue sirviendo', async () => {
  await withUpdateServer(async ({ publish, env }) => {
    const broken = tmpDir('broken');
    const copy = (a, b) => { fs.mkdirSync(b, { recursive: true }); for (const e of fs.readdirSync(a, { withFileTypes: true })) { const x = path.join(a, e.name), y = path.join(b, e.name); if (e.isDirectory()) copy(x, y); else fs.copyFileSync(x, y); } };
    copy(path.join(root, 'src'), broken);
    fs.appendFileSync(path.join(broken, 'main.js'), "\nthrow new Error('rota a propósito');\n");
    await publish('stable', '9.0.0', { srcDir: broken });
    const t = await launch({ packagedExe: exe, env });
    const userData = t.userData;
    try {
      await t.page.locator('#updatePill:not([hidden])').waitFor({ timeout: 15000 });
      await t.page.click('#updatePill');
      await t.page.click('#updGo');
      await t.page.locator('.modal h3', { hasText: /reiniciando/i }).waitFor({ timeout: 20000 });
    } finally { await t.close(); }
    await assert.rejects(() => launch({ packagedExe: exe, userData, env }));
    assert.deepEqual(bootState.load(userData).bad, ['9.0.0']);
    const t3 = await launch({ packagedExe: exe, userData, env });
    try {
      assert.match(await t3.page.locator('#footVersion').innerText(), BASE_RX);
      assert.equal(await t3.page.locator('.kit').count(), 2);
    } finally { await t3.close(); }
  }, { real: true });
});

test('empaquetada: una actualización firmada con OTRA llave se rechaza', async () => {
  const crypto = require('crypto');
  await withUpdateServer(async ({ publish, env }) => {
    await publish('stable', '9.0.0');            // firmada con una llave de prueba, no con la real
    const t = await launch({ packagedExe: exe, env: Object.assign({}, env) });
    try {
      await t.page.locator('#updatePill:not([hidden])').waitFor({ timeout: 15000 });
      await t.page.click('#updatePill');
      await t.page.click('#updGo');
      await t.page.locator('.modal h3', { hasText: /No se pudo actualizar/ }).waitFor({ timeout: 15000 });
      assert.match(await t.page.locator('.modal').innerText(), /firma/i);
      assert.equal(bootState.load(t.userData).current, null);
    } finally { await t.close(); }
  }, { real: false });
  void crypto;
});

(async () => {
  let failed = 0;
  for (const t of tests) {
    const started = Date.now();
    try { await t.fn(); console.log(`✔ ${t.name} (${Date.now() - started} ms)`); }
    catch (e) { failed++; console.log(`✖ ${t.name}\n    ${String(e && e.message || e).split('\n').join('\n    ')}`); }
  }
  console.log(failed ? `\n${failed} prueba(s) fallaron` : '\nTodas las pruebas de la app empaquetada pasaron');
  process.exit(failed ? 1 : 0);
})();
