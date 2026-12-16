'use strict';
/**
 * Acceso al archivo hosts del sistema operativo: ruta, lectura, escritura con permisos,
 * respaldos y limpieza de caché DNS. Funciona en Windows, macOS y Linux.
 */

const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

class AppError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** Con INTERIP_HOSTS se puede apuntar a otro archivo (lo usan las pruebas automáticas). */
function hostOverride() {
  return process.env.INTERIP_HOSTS || null;
}

function hostsPath() {
  if (hostOverride()) return hostOverride();
  if (process.platform === 'win32') {
    return path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'drivers', 'etc', 'hosts');
  }
  return '/etc/hosts';
}

async function readHosts() {
  try {
    return (await fsp.readFile(hostsPath(), 'utf8')).replace(/^\uFEFF/, '');
  } catch (e) {
    throw new AppError('READ', `No se pudo leer el archivo hosts (${hostsPath()}): ${e.message}`);
  }
}

function run(cmd, args, opts) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, Object.assign({ windowsHide: true, timeout: 120000 }, opts || {}), (err, stdout, stderr) => {
      if (err) { err.stderr = String(stderr || ''); reject(err); } else resolve(String(stdout || ''));
    });
  });
}

/** ¿Puede esta app escribir el hosts sin pedir permiso extra? */
async function canWriteDirect() {
  if (hostOverride()) return true;
  if (process.platform === 'win32') {
    try { await run('fltmc', []); return true; } catch (e) { return false; }   // solo funciona como administrador
  }
  try { await fsp.access(hostsPath(), fs.constants.W_OK); return true; } catch (e) { return false; }
}

/**
 * Comando para abrir el hosts en el Bloc de notas (Windows).
 * Como administrador: se abre directo y hereda los permisos. Si no: PowerShell lo abre pidiendo permiso (UAC).
 */
function notepadCommand(file, isAdmin) {
  if (isAdmin) return { cmd: 'notepad.exe', args: [file], elevate: false };
  const quoted = String(file).replace(/'/g, "''");
  return {
    cmd: 'powershell.exe',
    args: ['-NoProfile', '-NonInteractive', '-Command', `Start-Process -FilePath notepad.exe -ArgumentList '"${quoted}"' -Verb RunAs`],
    elevate: true,
  };
}

/** Abre el hosts en el Bloc de notas como administrador. Devuelve { pid } si lo lanzó directamente. */
async function openHostsInNotepad() {
  const direct = await canWriteDirect();
  const c = notepadCommand(hostsPath(), direct);
  if (!c.elevate) {
    const { spawn } = require('child_process');
    const child = spawn(c.cmd, c.args, { detached: true, stdio: 'ignore', windowsHide: false });
    child.unref();
    return { pid: child.pid };
  }
  try { await run(c.cmd, c.args); } catch (e) {
    throw new AppError('CANCELLED', 'No se abrió el Bloc de notas: se canceló el permiso de administrador.');
  }
  return {};
}

// ---------------------------------------------------------------- Respaldos

async function backup(backupDir) {
  if (!backupDir) return;
  const src = hostsPath();
  try {
    await fsp.mkdir(backupDir, { recursive: true });
    const original = path.join(backupDir, 'hosts.original');
    try { await fsp.access(original); } catch (e) { await fsp.copyFile(src, original); }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    await fsp.copyFile(src, path.join(backupDir, `hosts-${stamp}.bak`));
    const files = (await fsp.readdir(backupDir)).filter((f) => f.endsWith('.bak')).sort();
    for (const f of files.slice(0, Math.max(0, files.length - 20))) {
      await fsp.unlink(path.join(backupDir, f)).catch(() => {});
    }
  } catch (e) {
    // un respaldo que falla no debe impedir el cambio, pero se avisa en consola
    console.warn('No se pudo crear el respaldo:', e.message);
  }
}

// ---------------------------------------------------------------- Escritura

async function flushDnsBestEffort() {
  if (hostOverride()) return;
  try {
    if (process.platform === 'win32') await run('ipconfig', ['/flushdns']);
    else if (process.platform === 'darwin') await run('dscacheutil', ['-flushcache']);
    else await run('resolvectl', ['flush-caches']);
  } catch (e) { /* no es crítico */ }
}

function privilegedCopy(tmp, dest) {
  if (process.platform === 'darwin') {
    const sh = `cat '${tmp}' > '${dest}' && { dscacheutil -flushcache; killall -HUP mDNSResponder; true; }`;
    const script = `do shell script ${JSON.stringify(sh)} with prompt "Inter-IP necesita tu permiso para cambiar el archivo hosts." with administrator privileges`;
    return run('osascript', ['-e', script]);
  }
  const sh = `cat '${tmp}' > '${dest}' && { (resolvectl flush-caches || systemd-resolve --flush-caches || nscd -i hosts) >/dev/null 2>&1; true; }`;
  return run('pkexec', ['sh', '-c', sh]);
}

async function writeViaPrivilege(text) {
  if (process.platform === 'win32') {
    throw new AppError('NEED_ADMIN',
      'Inter-IP necesita permisos de administrador para cambiar el archivo hosts. Ciérralo y ábrelo con clic derecho > "Ejecutar como administrador".');
  }
  const tmp = path.join(os.tmpdir(), `inter-ip-hosts-${process.pid}-${Date.now()}`);
  await fsp.writeFile(tmp, text, { encoding: 'utf8', mode: 0o600 });
  try {
    await privilegedCopy(tmp, hostsPath());
  } catch (e) {
    const msg = `${e.stderr || ''} ${e.message || ''}`;
    // macOS: "User canceled" (-128) · Linux pkexec: código 126 (diálogo cerrado) o 127 (sin autorizar)
    if (/user cancel|-128/i.test(msg) || e.code === 126 || e.code === 127) {
      throw new AppError('CANCELLED', 'Cancelaste la solicitud de permiso. No se hizo ningún cambio.');
    }
    if (e.code === 'ENOENT') {
      throw new AppError('NO_PRIVILEGE_TOOL',
        'No se encontró la herramienta para pedir permisos (pkexec). Instala "polkit" o abre Inter-IP con sudo.');
    }
    throw new AppError('WRITE', `No se pudo escribir el archivo hosts: ${msg.trim()}`);
  } finally {
    fsp.unlink(tmp).catch(() => {});
  }
}

/** Escribe el hosts (con respaldo previo). Pide permisos si hace falta. */
async function writeHosts(text, { backupDir } = {}) {
  await backup(backupDir);
  try {
    await fsp.writeFile(hostsPath(), text, 'utf8');
  } catch (e) {
    if (hostOverride() || !['EACCES', 'EPERM', 'EROFS'].includes(e.code)) {
      throw new AppError('WRITE', `No se pudo escribir el archivo hosts: ${e.message}`);
    }
    await writeViaPrivilege(text);
    return;       // el paso con permisos ya limpió la caché DNS
  }
  await flushDnsBestEffort();
}

module.exports = { AppError, hostsPath, readHosts, writeHosts, canWriteDirect, notepadCommand, openHostsInNotepad };
