'use strict';

const path = require('path');
const { app, BrowserWindow, ipcMain, shell, clipboard, Menu, nativeTheme, dialog } = require('electron');

const hosts = require('./core/hosts');
const system = require('./core/system');
const { createSettings } = require('./core/settings');
const { createUpdater, UpdateError } = require('./core/updater');
const probe = require('./core/probe');
const config = require('./config');
const VERSION = require('./version.json').version;

const boot = global.__interip || {
  // arrancado sin boot.js (p. ej. pruebas): se comporta como código del instalador
  bootState: require('../boot-state'), shellApi: 1, shellVersion: app.getVersion(),
  baselineVersion: VERSION, running: { version: VERSION, source: 'instalador' },
};

if (process.env.INTERIP_USERDATA) app.setPath('userData', process.env.INTERIP_USERDATA);
const userData = app.getPath('userData');
const backupDir = path.join(userData, 'backups');
const settings = createSettings(userData);

if (!app.requestSingleInstanceLock()) { app.quit(); return; }
app.setAppUserModelId('com.interip.app');

let win = null;
let busy = Promise.resolve();          // cola: los cambios al hosts se hacen de uno en uno

// ---------------------------------------------------------------- Actualizaciones

// El actualizador solo se activa en la app instalada (o a la fuerza en pruebas).
const updatesEnabled = app.isPackaged || process.env.INTERIP_FORCE_UPDATER === '1';
let publicKey = config.publicKeyPem;
if (!app.isPackaged && process.env.INTERIP_TEST_PUBKEY) publicKey = process.env.INTERIP_TEST_PUBKEY;

const updater = createUpdater({
  userData,
  baselineVersion: boot.baselineVersion,
  shellApi: boot.shellApi,
  publicKeyPem: publicKey,
  manifestUrl: config.manifestUrl,
  bootState: boot.bootState,
});

const update = {
  state: updatesEnabled ? (config.configured || process.env.INTERIP_UPDATE_BASE ? 'idle' : 'unconfigured') : 'disabled',
  latest: null, progress: 0, error: null, shell: null, checkedAt: null,
};

function pushUpdate() {
  if (win && !win.isDestroyed()) win.webContents.send('update:state', publicUpdate());
}

function publicUpdate() {
  return Object.assign({}, update, { canRollback: updater.canRollback(), current: VERSION });
}

async function checkUpdates({ silent }) {
  if (update.state === 'unconfigured' || update.state === 'disabled') return publicUpdate();
  if (update.state === 'downloading' || update.state === 'ready') return publicUpdate();
  update.state = 'checking'; update.error = null; pushUpdate();
  try {
    const r = await updater.check(settings.get().channel);
    update.checkedAt = new Date().toISOString();
    update.latest = r.latest;
    update.state = r.isNewer ? 'available' : 'uptodate';
  } catch (e) {
    update.state = silent ? 'idle' : 'error';
    update.error = silent ? null : e.message;
  }
  pushUpdate();
  return publicUpdate();
}

async function applyUpdate(version) {
  const target = version || (update.latest && update.latest.version);
  if (!target) throw new UpdateError('NONE', 'No hay ninguna actualización para instalar.');
  update.state = 'downloading'; update.progress = 0; update.error = null; update.shell = null; pushUpdate();
  try {
    await updater.downloadAndInstall(target, (p) => { update.progress = p; pushUpdate(); });
    update.state = 'ready'; update.progress = 1; pushUpdate();
    settings.set({ lastRunVersion: null });
    if (process.env.INTERIP_NO_RELAUNCH !== '1') setTimeout(() => { app.relaunch(); app.exit(0); }, 900);
  } catch (e) {
    update.state = 'error'; update.error = e.message; update.shell = e.shell || null;
    if (e.code === 'SHELL_TOO_OLD') update.state = 'shell-too-old';
    pushUpdate();
    throw e;
  }
}

// ---------------------------------------------------------------- Estado para la interfaz

async function snapshot() {
  const text = await system.readHosts();
  const kits = hosts.parseKits(text).map((k) => ({ name: k.name, unnamed: k.unnamed, ip: k.ip, active: k.active, domains: k.domains }));
  const direct = await system.canWriteDirect();
  return {
    kits,
    hostsPath: system.hostsPath(),
    platform: process.platform,
    canWriteDirect: direct,
    settings: settings.get(),
    version: VERSION,
    versionSource: boot.running.source,
    shellVersion: boot.shellVersion,
    update: publicUpdate(),
    template: hosts.domainTemplate(text),
  };
}

function enqueue(fn) {
  const run = busy.then(fn, fn);
  busy = run.catch(() => {});
  return run;
}

/** Lee el hosts, aplica un cambio, lo escribe y devuelve el estado nuevo. */
function mutate(change) {
  return enqueue(async () => {
    const text = await system.readHosts();
    const r = change(text);
    if (r.error) return { ok: false, error: { code: 'INVALID', message: r.error } };
    await system.writeHosts(r.text, { backupDir });
    return { ok: true, name: r.name, state: await snapshot() };
  });
}

/** Envuelve un manejador IPC para devolver siempre { ok, ... } sin lanzar errores hacia la interfaz. */
function handle(channel, fn) {
  ipcMain.handle(channel, async (_e, arg) => {
    try { return await fn(arg || {}); }
    catch (e) {
      return { ok: false, error: { code: e.code || 'ERROR', message: e.message || String(e), shell: e.shell || null } };
    }
  });
}

handle('state:get', async () => ({ ok: true, state: await snapshot() }));
handle('kit:toggle', ({ name, enable }) => mutate((t) => hosts.setActive(t, name, !!enable, settings.get().exclusive)));
handle('kit:disconnect', () => mutate((t) => hosts.deactivateAll(t)));
handle('kit:add', ({ name, ip, domains, activate }) =>
  mutate((t) => hosts.addKit(t, { name, ip, domains }, { activate: !!activate, exclusive: settings.get().exclusive })));
handle('kit:update', ({ oldName, name, ip, domains }) => mutate((t) => hosts.updateKit(t, oldName, { name, ip, domains })));
handle('kit:remove', ({ name }) => mutate((t) => hosts.removeKit(t, name)));

// Comprueba qué kits responden. Solo usa las IP del hosts (la pantalla no puede pedir otras).
let probing = null;
async function runProbe() {
  const text = await system.readHosts();
  const ips = hosts.parseKits(text).map((k) => k.ip);
  const fake = process.env.INTERIP_PROBE_FAKE;     // pruebas: {"100.1.1.1": 12} => responde en 12 ms; ausente => sin respuesta
  let results; let vpn;
  if (fake) {
    const map = JSON.parse(fake);
    results = {};
    for (const ip of new Set(ips)) results[ip] = map[ip] != null ? { up: true, ms: map[ip], via: 'tcp/443' } : { up: false, ms: null, via: null };
    vpn = { connected: process.env.INTERIP_PROBE_VPN !== '0', via: [] };
  } else {
    vpn = probe.detectVpn();
    results = await probe.probeAll(ips);
  }
  return { ok: true, at: new Date().toISOString(), vpn, results };
}
handle('probe:run', async () => {
  if (!probing) probing = runProbe().finally(() => { probing = null; });
  return probing;
});

handle('settings:set', async (patch) => {
  const before = settings.get();
  const next = settings.set(patch);
  if (patch.theme !== undefined) nativeTheme.themeSource = next.theme === 'auto' ? 'system' : next.theme;
  if (patch.channel !== undefined && patch.channel !== before.channel) {
    update.state = updatesEnabled && (config.configured || process.env.INTERIP_UPDATE_BASE) ? 'idle' : update.state;
    update.latest = null;
    checkUpdates({ silent: true });
  }
  return { ok: true, settings: next, update: publicUpdate() };
});

handle('update:check', async () => ({ ok: true, update: await checkUpdates({ silent: false }) }));
handle('update:apply', async ({ version }) => { await applyUpdate(version); return { ok: true, update: publicUpdate() }; });
handle('update:rollback', async () => {
  const r = updater.rollback();
  if (process.env.INTERIP_NO_RELAUNCH !== '1') setTimeout(() => { app.relaunch(); app.exit(0); }, 700);
  return { ok: true, version: r.version };
});
handle('update:restart', async () => { app.relaunch(); app.exit(0); return { ok: true }; });
handle('update:shellPage', async () => { shell.openExternal(config.installersPage); return { ok: true }; });

// Abre el portal en el navegador predeterminado. La dirección es fija (no viene de la pantalla).
handle('app:openPortal', async () => { await shell.openExternal(config.portalUrl); return { ok: true }; });
// Windows: Bloc de notas como administrador. Mac/Linux: el editor predeterminado (solo lectura, editar el hosts allí pide sudo).
handle('app:editHosts', async () => {
  if (process.platform === 'win32') { await system.openHostsInNotepad(); return { ok: true }; }
  const err = await shell.openPath(system.hostsPath());
  if (err) throw new Error(`No se pudo abrir el archivo: ${err}`);
  return { ok: true, readOnly: true };
});
handle('app:openHosts', async () => { shell.showItemInFolder(system.hostsPath()); return { ok: true }; });
handle('app:openBackups', async () => {
  require('fs').mkdirSync(backupDir, { recursive: true });
  await shell.openPath(backupDir);
  return { ok: true };
});
handle('app:copy', async ({ text }) => { clipboard.writeText(String(text || '')); return { ok: true }; });
handle('app:markReady', async () => { boot.bootState.markGood(userData); return { ok: true }; });

// ---------------------------------------------------------------- Ventana

function createWindow() {
  win = new BrowserWindow({
    width: 1020, height: 780, minWidth: 760, minHeight: 560,
    show: false,
    title: 'Inter-IP',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0B1020' : '#F6F7F9',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  win.once('ready-to-show', () => win.show());
  // La versión se da por buena solo cuando la pantalla avisa (app:markReady) que dibujó bien.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

function buildMenu() {
  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' },
    ]));
  } else {
    Menu.setApplicationMenu(null);
  }
}

app.on('second-instance', () => {
  if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
});

app.whenReady().then(() => {
  const s = settings.get();
  nativeTheme.themeSource = s.theme === 'auto' ? 'system' : s.theme;
  buildMenu();
  createWindow();

  if (updatesEnabled && s.autoCheck !== false) {
    setTimeout(() => checkUpdates({ silent: true }), process.env.INTERIP_E2E ? 800 : 4000);
    setInterval(() => checkUpdates({ silent: true }), 30 * 60 * 1000);
  }
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { app.quit(); });

process.on('uncaughtException', (e) => {
  console.error(e);
  if (app.isReady()) dialog.showErrorBox('Inter-IP', e && e.message ? e.message : String(e));
});
