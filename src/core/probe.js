'use strict';

// Comprueba si cada kit "responde" (equipo encendido y alcanzable por la VPN).
// Un equipo se considera encendido si:
//   - acepta una conexión TCP (443 o 80), o
//   - la rechaza activamente (ECONNREFUSED: la máquina existe y contestó), o
//   - responde a un ping.
// Solo se sondean IP que vienen del archivo hosts, nunca direcciones escritas en pantalla.

const net = require('net');
const os = require('os');
const { execFile } = require('child_process');

const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const DEFAULT_PORTS = [443, 80];

function tcpProbe(ip, port, timeout, connect = net.connect) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    let done = false;
    const sock = connect({ host: ip, port });
    const finish = (state) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { sock.destroy(); } catch (e) { /* nada */ }
      resolve({ state, ms: Date.now() - t0 });
    };
    const timer = setTimeout(() => finish('timeout'), timeout);
    sock.once('connect', () => finish('open'));
    sock.once('error', (e) => finish(e && e.code === 'ECONNREFUSED' ? 'refused' : 'error'));
  });
}

function pingArgs(ip, timeout, platform) {
  if (platform === 'win32') return ['-n', '1', '-w', String(timeout), ip];
  if (platform === 'darwin') return ['-c', '1', '-W', String(timeout), ip];   // macOS: milisegundos
  return ['-c', '1', '-W', String(Math.max(1, Math.ceil(timeout / 1000))), ip]; // Linux: segundos
}

function ping(ip, timeout, platform = process.platform) {
  return new Promise((resolve) => {
    execFile('ping', pingArgs(ip, timeout, platform),
      { timeout: timeout + 2500, windowsHide: true }, (err, stdout) => {
        const out = String(stdout || '');
        // En Windows, "Host de destino inaccesible" también sale con código 0: se exige TTL=
        const ok = !err && (platform !== 'win32' || /TTL=/i.test(out));
        const m = /(?:time|tiempo)\s*[=<]\s*([\d.,]+)/i.exec(out);
        resolve({ ok, ms: ok && m ? Math.max(1, Math.round(parseFloat(m[1].replace(',', '.')))) : null });
      });
  });
}

/**
 * @returns {Promise<{up:boolean, ms:number|null, via:string|null}>}
 * `deps` permite sustituir la red en las pruebas.
 */
async function probeHost(ip, { timeout = 1500, ports = DEFAULT_PORTS, deps = {} } = {}) {
  if (!IPV4.test(ip)) return { up: false, ms: null, via: null };
  const tcp = deps.tcp || tcpProbe;
  const pingFn = deps.ping || ping;
  const results = await Promise.all(ports.map((p) => tcp(ip, p, timeout).then((r) => Object.assign({ port: p }, r))));
  const hit = results.filter((r) => r.state === 'open' || r.state === 'refused').sort((a, b) => a.ms - b.ms)[0];
  if (hit) return { up: true, ms: Math.max(1, hit.ms), via: hit.state === 'open' ? `tcp/${hit.port}` : 'tcp' };
  const p = await pingFn(ip, timeout);
  if (p.ok) return { up: true, ms: p.ms, via: 'ping' };
  return { up: false, ms: null, via: null };
}

async function probeAll(ips, { concurrency = 12, timeout, deps } = {}) {
  const list = [...new Set(ips)];
  const out = {};
  let next = 0;
  const worker = async () => {
    while (next < list.length) {
      const ip = list[next++];
      out[ip] = await probeHost(ip, { timeout, deps });
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, list.length) }, worker));
  return out;
}

const inCgnat = (a) => { const [x, y] = a.split('.').map(Number); return x === 100 && y >= 64 && y <= 127; };   // 100.64.0.0/10 (Tailscale)
const VPN_NAME = /tailscale|openvpn|wintun|\btap\b|tap-windows|\btun\d*|utun\d*|\bwg\d*|wireguard|zerotier|\bppp/i;

/** ¿Hay una VPN levantada? Mira las interfaces de red del equipo. */
function detectVpn(interfaces = os.networkInterfaces()) {
  const via = [];
  for (const [name, addrs] of Object.entries(interfaces)) {
    for (const a of addrs || []) {
      if (a.family !== 'IPv4' && a.family !== 4) continue;
      if (a.internal || a.address.startsWith('169.254.')) continue;
      if (inCgnat(a.address) || VPN_NAME.test(name)) { via.push(name); break; }
    }
  }
  return { connected: via.length > 0, via };
}

module.exports = { probeHost, probeAll, tcpProbe, ping, pingArgs, detectVpn, inCgnat };
