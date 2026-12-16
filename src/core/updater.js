'use strict';
/**
 * Actualizador. Sin dependencias de Electron: se puede probar con Node solo.
 *
 * Cómo funciona:
 *  1. Cada canal (stable / beta) publica un archivo <canal>.json con la última versión.
 *  2. Se descarga el paquete (.asar) de esa versión, se comprueba su huella SHA-256 y su firma
 *     digital (Ed25519). Solo se acepta lo firmado por el equipo.
 *  3. Se guarda como "versión actual" y, al reiniciar, boot.js la carga. Si falla al abrir,
 *     boot-state.js vuelve sola a la anterior.
 */

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

const defaultBootState = (global.__interip && global.__interip.bootState) || require('../../boot-state');

const VERSION_RX = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
const MAX_BUNDLE_BYTES = 60 * 1024 * 1024;

class UpdateError extends Error {
  constructor(code, message, extra) {
    super(message);
    this.code = code;
    Object.assign(this, extra || {});
  }
}

/** Texto que se firma: ata la versión, la cáscara mínima y la huella del paquete. */
function signedMessage({ version, minShell, sha256 }) {
  return Buffer.from(`inter-ip|${version}|${minShell || 1}|${sha256}`);
}

function verifySignature(publicKeyPem, manifest) {
  try {
    return crypto.verify(
      null,
      signedMessage({ version: manifest.version, minShell: manifest.minShell, sha256: manifest.bundle.sha256 }),
      crypto.createPublicKey(publicKeyPem),
      Buffer.from(manifest.bundle.sig, 'base64')
    );
  } catch (e) {
    return false;
  }
}

function validManifest(m) {
  return !!(m && typeof m === 'object' && typeof m.version === 'string' && VERSION_RX.test(m.version) &&
    m.bundle && typeof m.bundle.url === 'string' && /^[0-9a-f]{64}$/.test(String(m.bundle.sha256 || '')) &&
    typeof m.bundle.sig === 'string' && m.bundle.sig.length > 20);
}

function createUpdater(opts) {
  const {
    userData, baselineVersion, shellApi, publicKeyPem, manifestUrl,
    fetchImpl = globalThis.fetch, timeoutMs = 10000, downloadTimeoutMs = 90000,
    bootState = defaultBootState,
  } = opts;
  const compare = bootState.compareVersions;
  const bundlesDir = path.join(userData, 'updates', 'bundles');
  const lastManifests = {};     // versión -> manifiesto completo (con su dirección de origen)

  const state = () => bootState.load(userData);
  const currentVersion = () => { const s = state(); return s.current ? s.current.version : baselineVersion; };

  async function fetchJson(url) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, {
        signal: ctrl.signal,
        headers: { accept: 'application/json', 'cache-control': 'no-cache', 'user-agent': 'Inter-IP-Updater' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally { clearTimeout(timer); }
  }

  function summarize(m) {
    return {
      version: m.version, channel: m.channel || null, notes: m.notes || '', date: m.date || null,
      minShell: m.minShell || 1, shell: m.shell || null, size: (m.bundle && m.bundle.size) || null,
    };
  }

  /**
   * Busca la versión más nueva del canal. En "beta" se mira también "stable" y se elige la mayor.
   * Devuelve { current, latest, isNewer, channel, offered }.
   */
  async function check(channel) {
    const channels = channel === 'beta' ? ['beta', 'stable'] : ['stable'];
    const results = await Promise.all(channels.map(async (c) => {
      const url = manifestUrl(c);
      try {
        const m = await fetchJson(url);
        m.__source = url;
        return { c, m };
      } catch (error) { return { c, error }; }
    }));

    const good = results.filter((r) => r.m && validManifest(r.m));
    if (good.length === 0) {
      const firstErr = results.find((r) => r.error);
      if (firstErr) {
        throw new UpdateError('NETWORK', 'No se pudo consultar las actualizaciones. Revisa tu conexión e inténtalo de nuevo.');
      }
      throw new UpdateError('NO_RELEASE', 'Todavía no hay versiones publicadas en este canal.');
    }

    const st = state();
    for (const r of good) lastManifests[r.m.version] = r.m;
    const eligible = good.filter((r) => !st.bad.includes(r.m.version));
    const pool = eligible.length ? eligible : good;
    const latest = pool.map((r) => r.m).sort((a, b) => compare(b.version, a.version))[0];
    const cur = currentVersion();
    // "ignore" = la versión más alta que el usuario dejó atrás con "volver a la anterior": no se re-ofrece
    const ignored = !!st.ignore && compare(latest.version, st.ignore) <= 0;
    const isNewer = compare(latest.version, cur) > 0 && !st.bad.includes(latest.version) && !ignored;
    return { current: cur, latest: summarize(latest), isNewer, channel };
  }

  /** Descarga el paquete de `version`, verifica huella y firma, y lo deja listo. */
  async function download(version, onProgress) {
    const m = lastManifests[version];
    if (!m) throw new UpdateError('UNKNOWN_VERSION', 'Esa versión ya no está disponible. Busca actualizaciones otra vez.');
    if ((m.minShell || 1) > shellApi) {
      throw new UpdateError('SHELL_TOO_OLD',
        'Esta actualización necesita instalar la aplicación de nuevo (instalador completo).', { shell: m.shell || null });
    }
    if (!verifySignature(publicKeyPem, m)) {
      throw new UpdateError('BAD_SIGNATURE', 'La firma de la actualización no es válida. No se instaló por seguridad.');
    }

    let url;
    try { url = new URL(m.bundle.url, m.__source).toString(); }
    catch (e) { throw new UpdateError('BAD_MANIFEST', 'La dirección de la actualización no es válida.'); }

    await fsp.mkdir(bundlesDir, { recursive: true });
    const tmp = path.join(bundlesDir, `download-${process.pid}-${Date.now()}.tmp`);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), downloadTimeoutMs);
    try {
      const res = await fetchImpl(url, { signal: ctrl.signal, headers: { 'user-agent': 'Inter-IP-Updater' } });
      if (!res.ok) throw new UpdateError('NETWORK', `No se pudo descargar la actualización (HTTP ${res.status}).`);
      const total = Number(res.headers.get('content-length')) || m.bundle.size || 0;
      if (total > MAX_BUNDLE_BYTES) throw new UpdateError('TOO_BIG', 'La actualización es demasiado grande.');

      const hash = crypto.createHash('sha256');
      const out = fs.createWriteStream(tmp);
      let received = 0;
      try {
        for await (const chunk of res.body) {
          received += chunk.length;
          if (received > MAX_BUNDLE_BYTES) throw new UpdateError('TOO_BIG', 'La actualización es demasiado grande.');
          hash.update(chunk);
          if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
          if (onProgress) onProgress(total ? Math.min(1, received / total) : 0, received);
        }
      } finally {
        await new Promise((r) => out.end(r));
      }

      if (hash.digest('hex') !== m.bundle.sha256) {
        throw new UpdateError('BAD_HASH', 'La descarga llegó dañada (la huella no coincide). Inténtalo de nuevo.');
      }
      const file = path.join(bundlesDir, `bundle-${m.version}.asar`);
      await fsp.rename(tmp, file);
      if (onProgress) onProgress(1, received);
      return { version: m.version, file, sha256: m.bundle.sha256, minShell: m.minShell || 1 };
    } catch (e) {
      await fsp.unlink(tmp).catch(() => {});
      if (e instanceof UpdateError) throw e;
      if (e && e.name === 'AbortError') throw new UpdateError('NETWORK', 'La descarga tardó demasiado. Inténtalo de nuevo.');
      throw new UpdateError('NETWORK', `No se pudo descargar la actualización: ${e.message}`);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Deja la versión descargada como "actual" (se usará al reiniciar). */
  async function install(info) {
    const st = state();
    st.previous = st.current;
    st.current = { version: info.version, file: info.file, sha256: info.sha256, minShell: info.minShell, installedAt: new Date().toISOString() };
    st.pending = null;
    st.ignore = null;
    bootState.save(userData, st);
    await cleanup();
  }

  /** Descarga e instala en un solo paso. */
  async function downloadAndInstall(version, onProgress) {
    const info = await download(version, onProgress);
    await install(info);
    return { version: info.version };
  }

  async function cleanup() {
    const st = state();
    const keep = new Set([st.current && st.current.file, st.previous && st.previous.file].filter(Boolean));
    let files = [];
    try { files = await fsp.readdir(bundlesDir); } catch (e) { return; }
    for (const f of files) {
      const full = path.join(bundlesDir, f);
      if ((f.endsWith('.asar') && !keep.has(full)) || f.endsWith('.tmp')) await fsp.unlink(full).catch(() => {});
    }
  }

  function canRollback() {
    return !!state().current;
  }

  /** Vuelve a la versión anterior (o a la del instalador). Se aplica al reiniciar. */
  function rollback() {
    const st = state();
    if (!st.current) throw new UpdateError('NO_PREVIOUS', 'Ya estás en la versión original.');
    const leaving = st.current.version;
    st.current = st.previous;
    st.previous = null;
    st.pending = null;
    st.ignore = st.ignore && compare(st.ignore, leaving) > 0 ? st.ignore : leaving;
    bootState.save(userData, st);
    return { version: st.current ? st.current.version : baselineVersion, left: leaving };
  }

  return { check, download, install, downloadAndInstall, rollback, canRollback, currentVersion, cleanup, state };
}

module.exports = { createUpdater, UpdateError, verifySignature, signedMessage, validManifest };
