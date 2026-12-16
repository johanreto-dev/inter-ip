'use strict';
/**
 * Punto de entrada de la app (la "cáscara"). Decide si abrir el código que viene en el
 * instalador o una versión más nueva descargada por el actualizador, y si esa versión falla
 * al arrancar, vuelve sola a la anterior.
 *
 * Este archivo cambia muy rara vez: solo se actualiza con un instalador nuevo.
 */

const path = require('path');
const { app } = require('electron');
const bootState = require('./boot-state');

const SHELL_API = 1;   // sube solo si el código nuevo necesita algo que la cáscara actual no tiene

if (process.env.INTERIP_USERDATA) app.setPath('userData', process.env.INTERIP_USERDATA);

const userData = app.getPath('userData');
const baselineEntry = path.join(__dirname, 'src', 'main.js');
const baselineVersion = require('./src/version.json').version;

let entry = baselineEntry;
let running = { version: baselineVersion, source: 'instalador' };
try {
  const boot = bootState.resolveBoot({ userData, baselineVersion, shellApi: SHELL_API });
  if (boot) {
    entry = path.join(boot.file, 'main.js');
    running = { version: boot.version, source: 'actualización' };
  }
} catch (e) {
  console.error('No se pudo leer el estado de actualizaciones:', e);
}

global.__interip = {
  bootState,
  shellApi: SHELL_API,
  shellVersion: app.getVersion(),
  baselineVersion,
  running,
  root: __dirname,
};

try {
  require(entry);
} catch (e) {
  if (entry === baselineEntry) throw e;
  // El código descargado falló al cargar y pudo dejar cosas a medias: se descarta y se reinicia limpio.
  console.error('La versión descargada falló al cargar; se descarta y se reinicia.', e);
  bootState.markCrashed(userData, running.version);
  if (process.env.INTERIP_NO_RELAUNCH !== '1') app.relaunch();
  app.exit(process.env.INTERIP_NO_RELAUNCH === '1' ? 3 : 0);
}
