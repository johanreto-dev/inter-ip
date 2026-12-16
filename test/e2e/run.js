'use strict';
// La versión instalada en las pruebas es la del proyecto; las "actualizaciones" de prueba usan 9.x para ser siempre más nuevas.
const BASE_RX = new RegExp(require('../../src/version.json').version.replace(/\./g, '\\.'));
/**
 * Pruebas de extremo a extremo: abren la app real y la manejan como un usuario.
 * Uso: npm run test:e2e
 */

const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');

const { launch, shot, tmpDir, root, withUpdateServer } = require('./harness');
const bootState = require('../../boot-state');
const H = require('../../src/core/hosts');

const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const kitState = (text) => Object.fromEntries(H.parseKits(text).map((k) => [k.name, k.active]));
const card = (page, name) => page.locator(`.kit[data-name="${name}"]`);
const status = (page) => page.locator('#statusCard .status-name');

// ----------------------------------------------------------------------------- Uso diario

test('abre y muestra los kits con su IP y el kit conectado', async () => {
  const t = await launch();
  try {
    const { page } = t;
    assert.equal(await page.locator('.kit').count(), 2);
    assert.match(await status(page).innerText(), /CRFA Antioquia/);
    assert.match(await card(page, 'CRFA Nueva Esperanza').innerText(), /100\.114\.62\.115/);
    assert.match(await card(page, 'CRFA Antioquia').innerText(), /100\.87\.206\.84/);
    assert.equal(await card(page, 'CRFA Antioquia').locator('.badge').isVisible(), true);
    assert.equal(await card(page, 'CRFA Nueva Esperanza').locator('.badge').isVisible(), false);
    assert.match(await page.locator('#kitCount').innerText(), /2 kits/);
    await shot(page, '01-principal-claro');
  } finally { await t.close(); }
});

test('activar un kit cambia el hosts y desactiva el otro', async () => {
  const t = await launch();
  try {
    const { page } = t;
    await card(page, 'CRFA Nueva Esperanza').locator('.switch').click();
    await page.locator('#statusCard .status-name', { hasText: 'CRFA Nueva Esperanza' }).waitFor();
    assert.deepEqual(kitState(t.read()), { 'CRFA Nueva Esperanza': true, 'CRFA Antioquia': false });
    assert.equal(await card(page, 'CRFA Antioquia').locator('.switch').getAttribute('aria-checked'), 'false');
    assert.match(await page.locator('.toast').first().innerText(), /Conectado a CRFA Nueva Esperanza/);
    // lo demás del archivo no se tocó
    assert.ok(t.read().includes('127.0.0.1 miapp.local'));
    assert.ok(t.read().includes('# Copyright (c) Microsoft Corp.'));
    // se creó el respaldo del original
    assert.ok(fs.existsSync(path.join(t.userData, 'backups', 'hosts.original')));
  } finally { await t.close(); }
});

test('desactivar y "Desconectar"', async () => {
  const t = await launch();
  try {
    const { page } = t;
    await card(page, 'CRFA Antioquia').locator('.switch').click();
    await page.locator('#statusCard', { hasText: 'Sin conexión' }).waitFor();
    assert.deepEqual(kitState(t.read()), { 'CRFA Nueva Esperanza': false, 'CRFA Antioquia': false });
    await card(page, 'CRFA Nueva Esperanza').locator('.switch').click();
    await page.locator('#btnDisconnect').waitFor();
    await page.locator('#btnDisconnect').click();
    await page.locator('#statusCard', { hasText: 'Sin conexión' }).waitFor();
    assert.deepEqual(kitState(t.read()), { 'CRFA Nueva Esperanza': false, 'CRFA Antioquia': false });
  } finally { await t.close(); }
});

test('buscar filtra por nombre, IP y dominio; sin resultados avisa', async () => {
  const t = await launch();
  try {
    const { page } = t;
    await page.keyboard.press('/');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'search');
    await page.fill('#search', 'esperanza');
    assert.equal(await page.locator('.kit:visible').count(), 1);
    assert.match(await page.locator('#kitCount').innerText(), /1 de 2/);
    await page.fill('#search', '100.87');
    assert.equal(await page.locator('.kit:visible').count(), 1);
    await page.fill('#search', 'uadmin.com');
    assert.equal(await page.locator('.kit:visible').count(), 2);
    await page.fill('#search', 'zzz');
    assert.equal(await page.locator('.kit:visible').count(), 0);
    assert.equal(await page.locator('#noResults').isVisible(), true);
    await shot(page, '02-sin-resultados');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.kit:visible').count(), 2);
  } finally { await t.close(); }
});

test('desplegar dominios y copiar la IP', async () => {
  const t = await launch();
  try {
    const { page } = t;
    const c = card(page, 'CRFA Antioquia');
    await c.locator('.kit-row').click({ position: { x: 300, y: 20 } });
    await c.locator('.chip').first().waitFor();
    assert.equal(await c.locator('.chip').count(), 7, 'un chip por dominio, aunque varios compartan línea');
    await shot(page, '03-dominios');
    await c.locator('[data-action="copy"]').click();
    const copied = await t.app.evaluate(({ clipboard }) => clipboard.readText());
    assert.equal(copied, '100.87.206.84');
  } finally { await t.close(); }
});

// ----------------------------------------------------------------------------- Agregar / editar / borrar

test('agregar un kit: valida, lo guarda al final del hosts y puede activarlo', async () => {
  const t = await launch();
  try {
    const { page } = t;
    await page.click('#btnAdd');
    await page.locator('#fName').waitFor();
    // la plantilla de dominios viene de los kits existentes
    assert.match(await page.inputValue('#fDom'), /ucursos\.uayki\.com/);
    await shot(page, '04-nuevo-kit');
    // sin nombre
    await page.click('#fSave');
    assert.match(await page.locator('#formErr').innerText(), /nombre/i);
    // IP inválida
    await page.fill('#fName', 'CRFA Cali');
    await page.fill('#fIp', '999.1.1.1');
    await page.click('#fSave');
    assert.match(await page.locator('#formErr').innerText(), /IP no es válida/);
    // nombre repetido
    await page.fill('#fName', 'CRFA Antioquia');
    await page.fill('#fIp', '100.1.2.3');
    await page.click('#fSave');
    assert.match(await page.locator('#formErr').innerText(), /Ya existe/);
    await shot(page, '05-error-formulario');
    // correcto, activando
    await page.fill('#fName', 'CRFA Cali');
    await page.click('#fAct');
    await page.click('#fSave');
    await card(page, 'CRFA Cali').waitFor();
    assert.deepEqual(kitState(t.read()), { 'CRFA Nueva Esperanza': false, 'CRFA Antioquia': false, 'CRFA Cali': true });
    assert.match(await status(page).innerText(), /CRFA Cali/);
    assert.ok(t.read().includes('#CRFA Cali'));
    assert.ok(t.read().includes('100.1.2.3 ucursos.uayki.com'));
  } finally { await t.close(); }
});

test('editar un kit conserva su estado y no toca a los demás', async () => {
  const t = await launch();
  try {
    const { page } = t;
    await card(page, 'CRFA Antioquia').locator('[data-action="edit"]').click();
    await page.locator('#fName').waitFor();
    assert.equal(await page.inputValue('#fName'), 'CRFA Antioquia');
    assert.equal(await page.inputValue('#fIp'), '100.87.206.84');
    await page.fill('#fName', 'CRFA Antioquia Norte');
    await page.fill('#fIp', '100.87.0.9');
    await page.fill('#fDom', 'ucursos.uayki.com\nu.com');
    await page.click('#fSave');
    await card(page, 'CRFA Antioquia Norte').waitFor();
    const kits = H.parseKits(t.read());
    assert.deepEqual(kits.map((k) => k.name), ['CRFA Nueva Esperanza', 'CRFA Antioquia Norte']);
    assert.equal(kits[1].active, true);
    assert.equal(kits[1].ip, '100.87.0.9');
    assert.equal(kits[1].domains.length, 2);
    assert.equal(kits[0].domains.length, 3);
    assert.match(await status(page).innerText(), /CRFA Antioquia Norte/);
  } finally { await t.close(); }
});

test('borrar pide confirmación: cancelar no borra, confirmar sí', async () => {
  const t = await launch();
  try {
    const { page } = t;
    const before = t.read();
    await card(page, 'CRFA Nueva Esperanza').locator('[data-action="delete"]').click();
    await page.locator('#cfOk').waitFor();
    assert.match(await page.locator('.confirm').innerText(), /Seguro que quieres borrar este kit/i);
    assert.match(await page.locator('.confirm').innerText(), /CRFA Nueva Esperanza/);
    await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'cfCancel', null, { timeout: 2000 })
      .catch(() => { throw new Error('el foco debe empezar en Cancelar'); });
    await shot(page, '06-confirmar-borrado');
    await page.click('#cfCancel');
    await page.locator('.overlay').waitFor({ state: 'detached' });
    assert.equal(t.read(), before);
    assert.equal(await page.locator('.kit').count(), 2);
    // Esc también cancela
    await card(page, 'CRFA Nueva Esperanza').locator('[data-action="delete"]').click();
    await page.locator('#cfOk').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('.overlay').waitFor({ state: 'detached' });
    assert.equal(t.read(), before);
    // confirmar
    await card(page, 'CRFA Nueva Esperanza').locator('[data-action="delete"]').click();
    await page.click('#cfOk');
    await card(page, 'CRFA Nueva Esperanza').waitFor({ state: 'detached' });
    assert.deepEqual(H.parseKits(t.read()).map((k) => k.name), ['CRFA Antioquia']);
    assert.ok(t.read().includes('127.0.0.1 miapp.local'));
  } finally { await t.close(); }
});

test('un kit de una sola línea sin nombre (OpenVPN) se reconoce, se activa y se puede nombrar', async () => {
  const line = '100.116.116.69 ucursos.com cordilleraazul.uayki.com ucursos.uayki.com mundo.uayki.com u.com';
  const t = await launch({ hosts: `127.0.0.1 localhost\n# Added by Docker Desktop\n192.168.65.2 host.docker.internal\n# End of section\n\n#${line}\n` });
  try {
    const { page } = t;
    assert.equal(await page.locator('#empty').isVisible(), false, 'no debe pedir crear el primer kit');
    assert.equal(await page.locator('.kit').count(), 1, 'solo el kit de OpenVPN, no las líneas de sistema ni de Docker');
    const k = card(page, 'Kit 100.116.116.69');
    assert.match(await k.innerText(), /5 dominios.*sin nombre/s);
    await shot(page, '17-kit-sin-nombre');

    await k.locator('[data-action="toggle"]').click();
    await page.waitForFunction(() => document.querySelector('.kit .switch').getAttribute('aria-checked') === 'true');
    assert.ok(t.read().includes('\n' + line), 'queda sin # y en la misma línea');
    assert.ok(t.read().includes('127.0.0.1 localhost'));

    await k.locator('[data-action="edit"]').click();
    await page.fill('#fName', 'CRFA OpenVPN');
    await page.click('#fSave');
    await card(page, 'CRFA OpenVPN').waitFor();
    assert.match(t.read(), /#CRFA OpenVPN\r?\n100\.116\.116\.69 ucursos\.com/);
    assert.equal(await card(page, 'CRFA OpenVPN').locator('.badge').isVisible(), true, 'sigue activo después de nombrarlo');
  } finally { await t.close(); }
});

test('el botón de la nube abre u.com en el navegador predeterminado', async () => {
  const t = await launch();
  try {
    const { page } = t;
    // se reemplaza la apertura real del navegador por un registro
    await t.app.evaluate(({ shell }) => { global.__opened = []; shell.openExternal = async (u) => { global.__opened.push(u); }; });
    await page.click('#btnPortal');
    await page.waitForFunction(() => true);
    await page.waitForTimeout(300);
    assert.deepEqual(await t.app.evaluate(() => global.__opened), ['http://u.com']);
    await shot(page, '18-boton-nube');
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    await shot(page, '18b-boton-nube-oscuro');
    await page.setViewportSize({ width: 560, height: 700 });
    await shot(page, '18c-boton-nube-angosta');
  } finally { await t.close(); }
});

test('muestra qué kits están encendidos, filtra, avisa si no hay VPN y se puede apagar', async () => {
  const t = await launch();
  try {
    const { page } = t;
    const dot = (n) => card(page, n).locator('.live');
    await page.waitForFunction(() => document.querySelector('.kit[data-name="CRFA Antioquia"] .live')?.dataset.state === 'up');
    assert.equal(await dot('CRFA Nueva Esperanza').getAttribute('data-state'), 'down');
    assert.match(await card(page, 'CRFA Antioquia').locator('.kit-meta').innerText(), /responde \(18 ms\)/);
    assert.match(await card(page, 'CRFA Nueva Esperanza').locator('.kit-meta').innerText(), /sin respuesta/);
    assert.match(await page.locator('#kitCount').innerText(), /2 kits · 1 encendido$/);
    assert.equal(await page.locator('#vpnBanner').isVisible(), false);
    await shot(page, '19-encendidos');
    // filtro "Solo encendidos"
    await page.click('#btnOnline');
    assert.equal(await card(page, 'CRFA Nueva Esperanza').isVisible(), false);
    assert.equal(await card(page, 'CRFA Antioquia').isVisible(), true);
    assert.match(await page.locator('#kitCount').innerText(), /1 de 2/);
    await shot(page, '19b-solo-encendidos');
    await page.click('#btnOnline');
    assert.equal(await card(page, 'CRFA Nueva Esperanza').isVisible(), true);
    // "Revisar ahora"
    await page.click('#btnProbe');
    await page.waitForFunction(() => !document.querySelector('#btnProbe').classList.contains('spin'));
    assert.equal(await dot('CRFA Antioquia').getAttribute('data-state'), 'up');
    // apagar la función en Ajustes oculta puntos y botones
    await page.click('#btnSettings');
    await page.click('#sStatus');
    await page.waitForFunction(() => document.querySelector('#sStatus')?.getAttribute('aria-checked') === 'false');
    await page.click('.modal [data-close]');
    assert.equal(await dot('CRFA Antioquia').isVisible(), false);
    assert.equal(await page.locator('#btnOnline').isVisible(), false);
    assert.doesNotMatch(await page.locator('#kitCount').innerText(), /encendido/);
  } finally { await t.close(); }

  // nada responde y no hay VPN: avisa en vez de marcar todo como caído sin explicación
  const n = await launch({ env: { INTERIP_PROBE_FAKE: '{}', INTERIP_PROBE_VPN: '0' } });
  try {
    await n.page.waitForSelector('#vpnBanner:not([hidden])');
    assert.match(await n.page.locator('#vpnBanner').innerText(), /No estás conectado a la VPN/);
    await shot(n.page, '19c-sin-vpn');
  } finally { await n.close(); }
});

test('sin kits muestra la pantalla de bienvenida y permite crear el primero', async () => {
  // hosts sin kits propios; el bloque de Docker no debe confundirse con un kit
  const t = await launch({ hosts: '# Added by Docker Desktop\n192.168.65.2 host.docker.internal\n# End of section\n127.0.0.1 localhost\n' });
  try {
    const { page } = t;
    assert.equal(await page.locator('#empty').isVisible(), true);
    assert.equal(await page.locator('.toolbar').isVisible(), false);
    await shot(page, '07-vacio');
    await page.click('#btnAddEmpty');
    await page.fill('#fName', 'Mi primer kit');
    await page.fill('#fIp', '10.0.0.5');
    await page.fill('#fDom', 'app.local');
    await page.click('#fSave');
    await card(page, 'Mi primer kit').waitFor();
    assert.equal(await page.locator('#empty').isVisible(), false);
    assert.ok(t.read().includes('127.0.0.1 localhost'));
  } finally { await t.close(); }
});

// ----------------------------------------------------------------------------- Ajustes

test('ajustes: varios kits a la vez, tema oscuro y canal beta', async () => {
  const t = await launch();
  try {
    const { page } = t;
    await page.click('#btnSettings');
    await page.locator('#sExclusive').waitFor();
    await shot(page, '08-ajustes-claro');
    await page.click('#sExclusive');                     // apaga "un solo kit"
    await page.locator('#sExclusive[aria-checked="false"]').waitFor();
    await page.click('button[data-set="theme"][data-value="dark"]');
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    await page.click('button[data-set="channel"][data-value="beta"]');
    await page.locator('#betaTag').waitFor({ state: 'visible' });
    await shot(page, '09-ajustes-oscuro');
    await page.click('.modal-foot .btn-primary');
    await page.locator('.overlay').waitFor({ state: 'detached' });
    await card(page, 'CRFA Nueva Esperanza').locator('.switch').click();
    await page.locator('#statusCard', { hasText: '2 kits activos' }).waitFor();
    assert.deepEqual(kitState(t.read()), { 'CRFA Nueva Esperanza': true, 'CRFA Antioquia': true });
    await shot(page, '10-principal-oscuro');
    const saved = JSON.parse(fs.readFileSync(path.join(t.userData, 'settings.json'), 'utf8'));
    assert.deepEqual([saved.exclusive, saved.theme, saved.channel], [false, 'dark', 'beta']);
  } finally { await t.close(); }
});

test('las preferencias se conservan al volver a abrir la app', async () => {
  const t = await launch({ scheme: 'dark' });
  try {
    await t.page.click('#btnSettings');
    await t.page.click('button[data-set="theme"][data-value="light"]');
    await t.page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
  } finally { await t.close(); }
  const t2 = await launch({ userData: t.userData, scheme: 'dark' });
  try {
    assert.equal(await t2.page.evaluate(() => document.documentElement.dataset.theme), 'light');
  } finally { await t2.close(); }
});

test('ventana angosta: la lista sigue ordenada', async () => {
  const t = await launch({ width: 780, height: 640 });
  try {
    await t.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(780, 640));
    await t.page.waitForTimeout(300);
    await shot(t.page, '11-angosta');
    assert.equal(await t.page.locator('.kit').count(), 2);
  } finally { await t.close(); }
});

// ----------------------------------------------------------------------------- Actualizaciones

test('actualización: aparece el aviso, se instala y la app arranca con la versión nueva', async () => {
  await withUpdateServer(async ({ publish, env }) => {
    await publish('stable', '9.0.0', { notes: 'Mejoras de prueba\n- Se ve más bonito' });
    const t = await launch({ env });
    let userData;
    try {
      const { page } = t;
      userData = t.userData;
      await page.locator('#updatePill:not([hidden])').waitFor({ timeout: 10000 });
      assert.match(await page.locator('#updatePill').innerText(), /9\.0\.0/);
      await shot(page, '12-aviso-actualizacion');
      await page.click('#updatePill');
      await page.locator('#updGo').waitFor();
      assert.match(await page.locator('.modal').innerText(), /Mejoras de prueba/);
      await shot(page, '13-modal-actualizacion');
      await page.click('#updGo');
      await page.locator('.modal h3', { hasText: /reiniciando/i }).waitFor({ timeout: 15000 });
      const st = bootState.load(userData);
      assert.equal(st.current.version, '9.0.0');
      assert.ok(fs.existsSync(st.current.file));
    } finally { await t.close(); }

    // Segundo arranque (como después del reinicio): debe cargar el código descargado
    const t2 = await launch({ userData, env });
    try {
      await t2.page.waitForFunction(() => /9\.0\.0/.test(document.querySelector('#footVersion').textContent));
      assert.match(await t2.page.locator('#footVersion').innerText(), /9\.0\.0.*actualizada/);
      assert.equal(await t2.page.locator('#updatePill').isVisible(), false, 'ya está al día');
      await t2.page.waitForTimeout(500);
      assert.equal(bootState.load(userData).pending, null, 'la app confirmó que cargó bien');
      await shot(t2.page, '14-version-actualizada');

      // Volver a la versión anterior desde Ajustes
      await t2.page.click('#btnSettings');
      await t2.page.locator('#sRollback').waitFor();
      await t2.page.click('#sRollback');
      await t2.page.click('#cfOk');
      await t2.page.waitForTimeout(500);
      assert.equal(bootState.load(userData).current, null);
    } finally { await t2.close(); }

    const t3 = await launch({ userData, env });
    try {
      assert.match(await t3.page.locator('#footVersion').innerText(), BASE_RX);
      await t3.page.waitForTimeout(1500);
      assert.equal(await t3.page.locator('#updatePill').isVisible(), false, 'no vuelve a ofrecer la versión que se dejó');
    } finally { await t3.close(); }
  });
});

test('una actualización que no abre se descarta sola y la app sigue funcionando', async () => {
  await withUpdateServer(async ({ publish, env }) => {
    // paquete "roto": su main.js lanza un error
    const broken = tmpDir('broken');
    const copy = (a, b) => { fs.mkdirSync(b, { recursive: true }); for (const e of fs.readdirSync(a, { withFileTypes: true })) { const x = path.join(a, e.name), y = path.join(b, e.name); e.isDirectory() ? copy(x, y) : fs.copyFileSync(x, y); } };
    copy(path.join(root, 'src'), broken);
    fs.appendFileSync(path.join(broken, 'main.js'), "\nthrow new Error('versión rota a propósito');\n");
    await publish('stable', '9.0.0', { srcDir: broken });

    const t = await launch({ env });
    let userData;
    try {
      userData = t.userData;
      await t.page.locator('#updatePill:not([hidden])').waitFor({ timeout: 10000 });
      await t.page.click('#updatePill');
      await t.page.click('#updGo');
      await t.page.locator('.modal h3', { hasText: /reiniciando/i }).waitFor({ timeout: 15000 });
    } finally { await t.close(); }

    // Arranque con la versión rota: la app se cierra sola y la marca como mala (en uso real se reinicia sola)
    await assert.rejects(() => launch({ userData, env }), 'la versión rota no debe llegar a abrir ventana');
    const st = bootState.load(userData);
    assert.deepEqual(st.bad, ['9.0.0']);
    assert.equal(st.current, null);

    // Siguiente arranque: vuelve a la versión del instalador y todo funciona
    const t2 = await launch({ userData, env });
    try {
      assert.match(await t2.page.locator('#footVersion').innerText(), BASE_RX);
      assert.equal(await t2.page.locator('.kit').count(), 2, 'la app funciona con la versión del instalador');
      await t2.page.waitForTimeout(1500);
      assert.equal(await t2.page.locator('#updatePill').isVisible(), false, 'no se vuelve a ofrecer la versión que falló');
    } finally { await t2.close(); }
  });
});

test('una actualización con firma falsa se rechaza y avisa', async () => {
  await withUpdateServer(async ({ publish, env }) => {
    await publish('stable', '9.0.0');
    const other = crypto.generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' });
    const t = await launch({ env: Object.assign({}, env, { INTERIP_TEST_PUBKEY: other }) });
    try {
      await t.page.locator('#updatePill:not([hidden])').waitFor({ timeout: 10000 });
      await t.page.click('#updatePill');
      await t.page.click('#updGo');
      await t.page.locator('.modal h3', { hasText: /No se pudo actualizar/ }).waitFor({ timeout: 10000 });
      assert.match(await t.page.locator('.modal').innerText(), /firma/i);
      await shot(t.page, '15-firma-invalida');
      assert.equal(bootState.load(t.userData).current, null);
    } finally { await t.close(); }
  });
});

test('canal beta: ofrece la beta y el canal estable no', async () => {
  await withUpdateServer(async ({ publish, env }) => {
    await publish('stable', '2.0.0');
    await publish('beta', '9.1.0', { build: '3', notes: 'Solo para pruebas' });
    const t = await launch({ env });
    try {
      const { page } = t;
      await page.waitForTimeout(2000);
      assert.equal(await page.locator('#updatePill').isVisible(), false, 'en estable no se ofrece la beta');
      await page.click('#btnSettings');
      await page.click('button[data-set="channel"][data-value="beta"]');
      await page.locator('#updatePill:not([hidden])').waitFor({ timeout: 10000 });
      assert.match(await page.locator('#updatePill').innerText(), /9\.1\.0-beta\.3/);
      await page.waitForTimeout(300);
      await shot(page, '16-canal-beta');
    } finally { await t.close(); }
  });
});

// ----------------------------------------------------------------------------- Ejecución

(async () => {
  const only = process.argv[2];
  let failed = 0;
  for (const t of tests) {
    if (only && !t.name.includes(only)) continue;
    const started = Date.now();
    try {
      await t.fn();
      console.log(`✔ ${t.name} (${Date.now() - started} ms)`);
    } catch (e) {
      failed++;
      console.log(`✖ ${t.name}\n    ${String(e && e.message || e).split('\n').join('\n    ')}`);
    }
  }
  console.log(failed ? `\n${failed} prueba(s) fallaron` : '\nTodas las pruebas pasaron');
  process.exit(failed ? 1 : 0);
})();
