'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('net');
const probe = require('../../src/core/probe');

const tcpOf = (map) => async (ip, port) => map[`${ip}:${port}`] || { state: 'timeout', ms: 1500 };
const noPing = async () => ({ ok: false, ms: null });

test('un puerto abierto cuenta como encendido y da el tiempo de respuesta', async () => {
  const r = await probe.probeHost('100.1.1.1', { deps: { tcp: tcpOf({ '100.1.1.1:443': { state: 'open', ms: 30 } }), ping: noPing } });
  assert.deepEqual(r, { up: true, ms: 30, via: 'tcp/443' });
});

test('una conexión rechazada también es una máquina encendida', async () => {
  const r = await probe.probeHost('100.1.1.1', { deps: { tcp: tcpOf({ '100.1.1.1:80': { state: 'refused', ms: 12 } }), ping: noPing } });
  assert.equal(r.up, true);
  assert.equal(r.ms, 12);
});

test('sin TCP, un ping que responde lo marca encendido', async () => {
  const r = await probe.probeHost('100.1.1.1', { deps: { tcp: tcpOf({}), ping: async () => ({ ok: true, ms: 40 }) } });
  assert.deepEqual(r, { up: true, ms: 40, via: 'ping' });
});

test('sin respuesta de nada, está apagado (o inalcanzable)', async () => {
  const r = await probe.probeHost('100.1.1.1', { deps: { tcp: tcpOf({}), ping: noPing } });
  assert.deepEqual(r, { up: false, ms: null, via: null });
});

test('solo se sondean IPv4 válidas (nada de nombres ni comandos)', async () => {
  let called = false;
  const deps = { tcp: async () => { called = true; return { state: 'open', ms: 1 }; }, ping: async () => { called = true; return { ok: true }; } };
  for (const bad of ['u.com', '1.1.1.1; calc', '', '-n 5', '::1']) {
    assert.equal((await probe.probeHost(bad, { deps })).up, false);
  }
  assert.equal(called, false);
});

test('probeAll repite cada IP una sola vez y respeta varios kits', async () => {
  const seen = [];
  const deps = { tcp: async (ip) => { seen.push(ip); return ip === '100.1.1.2' ? { state: 'open', ms: 5 } : { state: 'timeout', ms: 9 }; }, ping: noPing };
  const out = await probe.probeAll(['100.1.1.1', '100.1.1.2', '100.1.1.1'], { deps, timeout: 50 });
  assert.equal(out['100.1.1.1'].up, false);
  assert.equal(out['100.1.1.2'].up, true);
  assert.equal(seen.filter((i) => i === '100.1.1.1').length, 2);   // 2 puertos, una sola vez la IP
});

test('tcpProbe real: abierto, rechazado y tiempo agotado', async () => {
  const srv = net.createServer((s) => s.end());
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  assert.equal((await probe.tcpProbe('127.0.0.1', port, 1000)).state, 'open');
  await new Promise((r) => srv.close(r));
  assert.equal((await probe.tcpProbe('127.0.0.1', port, 1000)).state, 'refused');
  const slow = await probe.tcpProbe('10.255.255.1', 9, 150, () => new (require('events'))());
  assert.equal(slow.state, 'timeout');
});

test('argumentos de ping por sistema', () => {
  assert.deepEqual(probe.pingArgs('1.2.3.4', 1500, 'win32'), ['-n', '1', '-w', '1500', '1.2.3.4']);
  assert.deepEqual(probe.pingArgs('1.2.3.4', 1500, 'darwin'), ['-c', '1', '-W', '1500', '1.2.3.4']);
  assert.deepEqual(probe.pingArgs('1.2.3.4', 1500, 'linux'), ['-c', '1', '-W', '2', '1.2.3.4']);
});

test('detectVpn reconoce Tailscale, OpenVPN y la falta de VPN', () => {
  const v4 = (address, internal = false) => [{ family: 'IPv4', address, internal }];
  assert.equal(probe.detectVpn({ Ethernet: v4('192.168.1.5'), lo: v4('127.0.0.1', true) }).connected, false);
  const ts = probe.detectVpn({ Ethernet: v4('192.168.1.5'), Tailscale: v4('100.88.1.2') });
  assert.equal(ts.connected, true);
  assert.deepEqual(ts.via, ['Tailscale']);
  assert.equal(probe.detectVpn({ 'Local Area Connection': v4('10.8.0.6'), 'OpenVPN TAP-Windows6': v4('10.8.0.6') }).connected, true);
  assert.equal(probe.detectVpn({ utun3: v4('10.9.0.2') }).connected, true);
  // un adaptador VPN sin conexión (169.254) no cuenta
  assert.equal(probe.detectVpn({ 'OpenVPN TAP-Windows6': v4('169.254.3.4') }).connected, false);
  assert.equal(probe.inCgnat('100.63.0.1'), false);
  assert.equal(probe.inCgnat('100.64.0.1'), true);
  assert.equal(probe.inCgnat('100.127.255.1'), true);
  assert.equal(probe.inCgnat('100.128.0.1'), false);
});
