'use strict';
/**
 * Estado de arranque de las actualizaciones. Vive en la "cáscara" (el instalador) y NO se
 * actualiza a distancia: decide qué versión del código se carga al abrir la app y protege
 * contra versiones que fallan al arrancar (vuelve sola a la anterior).
 *
 *   state.json = {
 *     v: 1,
 *     current:  { version, file, sha256, minShell } | null,   // versión descargada en uso (null = la del instalador)
 *     previous: { ... } | null,                                // la anterior, para poder volver atrás
 *     pending:  "x.y.z" | null,                                // se marca al abrir y se borra cuando la app cargó bien
 *     bad:      ["x.y.z", ...],                                // versiones que fallaron en este equipo
 *     ignore:   "x.y.z" | null                                 // versión que el usuario dejó atrás con "volver a la anterior"
 *   }
 */

const fs = require('fs');
const path = require('path');

function stateFile(userData) {
  return path.join(userData, 'updates', 'state.json');
}

function emptyState() {
  return { v: 1, current: null, previous: null, pending: null, bad: [], ignore: null };
}

function load(userData) {
  try {
    const raw = JSON.parse(fs.readFileSync(stateFile(userData), 'utf8'));
    return Object.assign(emptyState(), raw, { bad: Array.isArray(raw.bad) ? raw.bad : [] });
  } catch (e) {
    return emptyState();
  }
}

function save(userData, state) {
  const file = stateFile(userData);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, file);
}

/** Compara versiones tipo semver (con sufijo opcional -beta.N). Devuelve <0, 0 o >0. */
function compareVersions(a, b) {
  const parse = (v) => {
    const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(String(v));
    if (!m) return null;
    return { n: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ? m[4].split('.') : [] };
  };
  const pa = parse(a), pb = parse(b);
  if (!pa || !pb) throw new Error(`Versión inválida: ${!pa ? a : b}`);
  for (let i = 0; i < 3; i++) if (pa.n[i] !== pb.n[i]) return pa.n[i] < pb.n[i] ? -1 : 1;
  if (!pa.pre.length && !pb.pre.length) return 0;
  if (!pa.pre.length) return 1;     // 1.0.0 > 1.0.0-beta
  if (!pb.pre.length) return -1;
  for (let i = 0; i < Math.max(pa.pre.length, pb.pre.length); i++) {
    const x = pa.pre[i], y = pb.pre[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const nx = /^\d+$/.test(x), ny = /^\d+$/.test(y);
    if (nx && ny) { if (Number(x) !== Number(y)) return Number(x) < Number(y) ? -1 : 1; }
    else if (nx !== ny) return nx ? -1 : 1;
    else if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

/**
 * Decide qué código cargar al abrir la app.
 * Devuelve { file, version } con la versión descargada a usar, o null para usar la del instalador.
 */
function resolveBoot({ userData, baselineVersion, shellApi }) {
  const st = load(userData);
  let changed = false;

  // La última vez se abrió esta versión y nunca llegó a cargar bien -> se descarta
  if (st.pending) {
    if (st.current && st.current.version === st.pending) {
      st.bad.push(st.current.version);
      st.current = st.previous;
      st.previous = null;
    }
    st.pending = null;
    changed = true;
  }

  let cur = st.current;
  if (cur) {
    let valid = false;
    try {
      valid = fs.existsSync(cur.file) &&
        compareVersions(cur.version, baselineVersion) > 0 &&
        (cur.minShell || 1) <= shellApi &&
        !st.bad.includes(cur.version);
    } catch (e) { valid = false; }
    if (!valid) { st.current = null; cur = null; changed = true; }
  }

  if (cur) { st.pending = cur.version; changed = true; }
  if (changed) { try { save(userData, st); } catch (e) { /* se sigue con lo que haya */ } }
  return cur ? { file: cur.file, version: cur.version } : null;
}

/** La app cargó bien: ya no hay riesgo con esta versión. */
function markGood(userData) {
  const st = load(userData);
  if (st.pending) { st.pending = null; try { save(userData, st); } catch (e) { /* nada */ } }
}

/** El código descargado lanzó un error al cargar: se descarta ya mismo. */
function markCrashed(userData, version) {
  const st = load(userData);
  if (st.current && st.current.version === version) {
    st.bad.push(version);
    st.current = st.previous;
    st.previous = null;
  }
  st.pending = null;
  try { save(userData, st); } catch (e) { /* nada */ }
}

module.exports = { stateFile, load, save, compareVersions, resolveBoot, markGood, markCrashed };
