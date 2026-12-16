'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../../src/core/hosts');

const SAMPLE = [
  '# Copyright (c) Microsoft Corp.',
  '#\t127.0.0.1       localhost',
  '127.0.0.1 miapp.local',
  '',
  '#CRFA Nueva Esperanza',
  '#100.114.62.115 ucursos.uayki.com',
  '#100.114.62.115 u.com',
  '#100.114.62.115 mundo.uayki.com ucursos.com ucloudnet.com',
  '',
  '#CRFA Antioquia',
  '100.87.206.84 ucursos.uayki.com',
  '100.87.206.84 u.com',
  '100.87.206.84 mundo.uayki.com ucursos.com ucloudnet.com',
  '',
].join('\r\n');

const state = (text) => Object.fromEntries(H.parseKits(text).map((k) => [k.name, k.active]));

test('lee los kits con IP, dominios y estado', () => {
  const kits = H.parseKits(SAMPLE);
  assert.deepEqual(kits.map((k) => k.name), ['CRFA Nueva Esperanza', 'CRFA Antioquia']);
  assert.equal(kits[0].ip, '100.114.62.115');
  assert.equal(kits[0].active, false);
  assert.equal(kits[1].active, true);
  assert.deepEqual(kits[1].domains, ['ucursos.uayki.com', 'u.com', 'mundo.uayki.com ucursos.com ucloudnet.com']);
});

test('no confunde los comentarios del sistema ni líneas sueltas con kits', () => {
  const names = H.parseKits(SAMPLE).map((k) => k.name);
  assert.ok(!names.some((n) => /127\.0\.0\.1|Copyright/.test(n)));
});

test('activar un kit desactiva los demás (modo exclusivo)', () => {
  const r = H.setActive(SAMPLE, 'CRFA Nueva Esperanza', true, true);
  assert.deepEqual(state(r.text), { 'CRFA Nueva Esperanza': true, 'CRFA Antioquia': false });
});

test('sin modo exclusivo se pueden tener varios activos', () => {
  const r = H.setActive(SAMPLE, 'CRFA Nueva Esperanza', true, false);
  assert.deepEqual(state(r.text), { 'CRFA Nueva Esperanza': true, 'CRFA Antioquia': true });
});

test('desactivar y desactivar todo', () => {
  const r = H.setActive(SAMPLE, 'CRFA Antioquia', false, true);
  assert.deepEqual(state(r.text), { 'CRFA Nueva Esperanza': false, 'CRFA Antioquia': false });
  const all = H.deactivateAll(H.setActive(SAMPLE, 'CRFA Nueva Esperanza', true, false).text);
  assert.deepEqual(state(all.text), { 'CRFA Nueva Esperanza': false, 'CRFA Antioquia': false });
});

test('las líneas que no son de kits quedan intactas y se conserva CRLF', () => {
  const r = H.setActive(SAMPLE, 'CRFA Nueva Esperanza', true, true);
  const before = SAMPLE.split('\r\n'), after = r.text.split('\r\n');
  assert.equal(after.length, before.length);
  for (const i of [0, 1, 2, 3, 4, 8, 9]) assert.equal(after[i], before[i]);
  assert.ok(!/[^\r]\n/.test(r.text), 'no debe mezclar saltos de línea');
});

test('conserva LF en archivos de Mac/Linux', () => {
  const lf = SAMPLE.replace(/\r\n/g, '\n');
  const r = H.setActive(lf, 'CRFA Nueva Esperanza', true, true);
  assert.ok(!r.text.includes('\r'));
});

test('quita un BOM al inicio sin dañar el archivo', () => {
  const r = H.setActive('﻿' + SAMPLE, 'CRFA Nueva Esperanza', true, true);
  assert.ok(!r.text.startsWith('﻿'));
  assert.equal(H.parseKits(r.text).length, 2);
});

test('activar un kit que no existe da error', () => {
  assert.match(H.setActive(SAMPLE, 'Nada', true, true).error, /No se encontró/);
});

test('validaciones al agregar', () => {
  const ok = { name: 'X', ip: '10.0.0.1', domains: 'a.com' };
  assert.match(H.addKit(SAMPLE, { ...ok, ip: '999.1.1.1' }).error, /IP no es válida/);
  assert.match(H.addKit(SAMPLE, { ...ok, ip: '1.2.3' }).error, /IP no es válida/);
  assert.match(H.addKit(SAMPLE, { ...ok, name: '   ' }).error, /nombre/);
  assert.match(H.addKit(SAMPLE, { ...ok, name: '10.1.1.1 algo' }).error, /empezar como una IP/);
  assert.match(H.addKit(SAMPLE, { ...ok, domains: '  \n ' }).error, /al menos un dominio/);
  assert.match(H.addKit(SAMPLE, { ...ok, domains: 'a.com #x' }).error, /#/);
  assert.match(H.addKit(SAMPLE, { ...ok, name: 'CRFA Antioquia' }).error, /Ya existe/);
  assert.match(H.addKit(SAMPLE, { ...ok, name: 'x'.repeat(81) }).error, /muy largo/);
});

test('agregar un kit lo deja al final, inactivo, con formato igual al resto', () => {
  const r = H.addKit(SAMPLE, { name: '#  CRFA Cali ', ip: '100.1.2.3', domains: 'u.com\nwiki.com uapps.com' });
  assert.equal(r.name, 'CRFA Cali');
  const kits = H.parseKits(r.text);
  assert.equal(kits[2].name, 'CRFA Cali');
  assert.equal(kits[2].active, false);
  assert.deepEqual(kits[2].domains, ['u.com', 'wiki.com uapps.com']);
  assert.ok(r.text.includes('\r\n#CRFA Cali\r\n#100.1.2.3 u.com\r\n#100.1.2.3 wiki.com uapps.com'));
  assert.ok(r.text.endsWith('\r\n'));
});

test('agregar y activar a la vez (exclusivo)', () => {
  const r = H.addKit(SAMPLE, { name: 'CRFA Bogota', ip: '100.9.9.9', domains: 'u.com' }, { activate: true, exclusive: true });
  assert.deepEqual(state(r.text), { 'CRFA Nueva Esperanza': false, 'CRFA Antioquia': false, 'CRFA Bogota': true });
});

test('agregar en un archivo vacío', () => {
  const r = H.addKit('', { name: 'A', ip: '1.1.1.1', domains: 'a.com' });
  assert.equal(H.parseKits(r.text).length, 1);
});

test('editar cambia nombre, IP y dominios y conserva a los demás kits', () => {
  const r = H.updateKit(SAMPLE, 'CRFA Antioquia', { name: 'CRFA Antioquia 2', ip: '100.87.0.9', domains: 'ucursos.uayki.com\nu.com\nwiki.com' });
  const kits = H.parseKits(r.text);
  assert.deepEqual(kits.map((k) => k.name), ['CRFA Nueva Esperanza', 'CRFA Antioquia 2']);
  assert.equal(kits[1].ip, '100.87.0.9');
  assert.equal(kits[1].domains.length, 3);
  assert.equal(kits[1].active, true, 'conserva que estaba activo');
  assert.equal(kits[0].active, false);
  assert.equal(kits[0].domains.length, 3);
});

test('editar un kit inactivo lo deja inactivo', () => {
  const r = H.updateKit(SAMPLE, 'CRFA Nueva Esperanza', { name: 'CRFA Nueva Esperanza', ip: '100.1.1.1', domains: 'u.com' });
  assert.deepEqual(state(r.text), { 'CRFA Nueva Esperanza': false, 'CRFA Antioquia': true });
});

test('editar: nombre repetido da error, mismo nombre no', () => {
  assert.match(H.updateKit(SAMPLE, 'CRFA Antioquia', { name: 'CRFA Nueva Esperanza', ip: '1.1.1.1', domains: 'a.com' }).error, /Ya existe/);
  assert.ok(H.updateKit(SAMPLE, 'CRFA Antioquia', { name: 'CRFA Antioquia', ip: '1.1.1.1', domains: 'a.com' }).text);
  assert.match(H.updateKit(SAMPLE, 'Nada', { name: 'X', ip: '1.1.1.1', domains: 'a.com' }).error, /No se encontró/);
});

test('borrar un kit del medio y el último deja el resto intacto', () => {
  const a = H.removeKit(SAMPLE, 'CRFA Nueva Esperanza');
  assert.deepEqual(H.parseKits(a.text).map((k) => k.name), ['CRFA Antioquia']);
  assert.ok(a.text.includes('127.0.0.1 miapp.local'));
  const b = H.removeKit(a.text, 'CRFA Antioquia');
  assert.deepEqual(H.parseKits(b.text), []);
  assert.ok(b.text.includes('# Copyright (c) Microsoft Corp.'));
  assert.ok(!/\r\n\r\n\r\n/.test(b.text), 'no acumula renglones vacíos');
  assert.match(H.removeKit(SAMPLE, 'Nada').error, /No se encontró/);
});

test('plantilla de dominios viene del primer kit', () => {
  assert.equal(H.domainTemplate(SAMPLE).split('\n')[0], 'ucursos.uayki.com');
  assert.equal(H.domainTemplate(''), '');
});

// --- Kits sin nombre (una sola línea "#IP dominios...", como los de OpenVPN) ---

const OVPN = '#100.116.116.69 ucursos.com cordilleraazul.uayki.com mundo.uayki.com u.com uadmin.com';
const SYS = '127.0.0.1 localhost\n# Added by Docker Desktop\n192.168.65.2 host.docker.internal\n# End of section\n';

test('un kit de una sola línea sin nombre se reconoce, con la IP por nombre', () => {
  const kits = H.parseKits(`${SYS}\n${OVPN}\n`);
  assert.equal(kits.length, 1);
  assert.equal(kits[0].name, 'Kit 100.116.116.69');
  assert.equal(kits[0].unnamed, true);
  assert.equal(kits[0].active, false);
  assert.equal(kits[0].ip, '100.116.116.69');
  assert.equal(kits[0].domains.join(' ').split(/\s+/).length, 5);
});

test('activar y desactivar un kit sin nombre solo toca su línea', () => {
  const text = `${SYS}\n${OVPN}\n`;
  const on = H.setActive(text, 'Kit 100.116.116.69', true, true).text;
  assert.equal(on, text.replace('#100.116.116.69', '100.116.116.69'));
  assert.equal(H.parseKits(on)[0].active, true);
  assert.equal(H.deactivateAll(on).text, text);
});

test('kits con nombre y sin nombre conviven; con activar uno se apagan los otros', () => {
  const text = `#CRFA Antioquia\n100.87.206.84 a.com b.com\n\n${OVPN}\n`;
  assert.deepEqual(H.parseKits(text).map((k) => k.name), ['CRFA Antioquia', 'Kit 100.116.116.69']);
  const r = H.setActive(text, 'Kit 100.116.116.69', true, true).text;
  assert.deepEqual(state(r), { 'CRFA Antioquia': false, 'Kit 100.116.116.69': true });
});

test('líneas seguidas con IPs distintas son kits distintos; con la misma IP, el mismo', () => {
  const t = '#10.8.0.1 a.com\n#10.8.0.1 b.com\n#10.8.0.2 c.com\n';
  const kits = H.parseKits(t);
  assert.deepEqual(kits.map((k) => k.name), ['Kit 10.8.0.1', 'Kit 10.8.0.2']);
  assert.equal(kits[0].index.length, 2);
});

test('dos bloques sin nombre con la misma IP reciben nombres distintos', () => {
  const t = '#10.8.0.1 a.com\n\n#10.8.0.2 z.com\n\n#10.8.0.1 b.com\n';
  assert.deepEqual(H.parseKits(t).map((k) => k.name), ['Kit 10.8.0.1', 'Kit 10.8.0.2', 'Kit 10.8.0.1 (2)']);
});

test('editar un kit sin nombre le pone nombre y conserva si estaba activo', () => {
  const text = `127.0.0.1 localhost\n\n100.116.116.69 a.com b.com\n`;
  const r = H.updateKit(text, 'Kit 100.116.116.69', { name: 'CRFA Antioquia', ip: '100.116.116.69', domains: 'a.com b.com' });
  assert.equal(r.error, undefined);
  assert.equal(r.text, `127.0.0.1 localhost\n\n#CRFA Antioquia\n100.116.116.69 a.com b.com\n`);
  assert.deepEqual(state(r.text), { 'CRFA Antioquia': true });
});

test('borrar un kit sin nombre quita solo su línea', () => {
  const text = `127.0.0.1 localhost\n\n${OVPN}\n\n#Otro\n#1.2.3.4 x.com\n`;
  const r = H.removeKit(text, 'Kit 100.116.116.69');
  assert.equal(r.text, `127.0.0.1 localhost\n\n#Otro\n#1.2.3.4 x.com\n`);
});

test('el bloque que escribe Tailscale (con sus equipos .ts.net) no cuenta como kits', () => {
  const t = [
    '#CRFA Antioquia', '#100.87.206.84 a.uayki.com', '',
    '# TailscaleHostsSectionStart', '# This section contains MagicDNS hosts.', '# Do not edit by hand.', '',
    '#100.70.162.82 desktop-92270u3.pangolin-pollux.ts.net.',
    '100.124.238.103 desktop-9o5fn31.pangolin-pollux.ts.net.',
    '#100.92.32.9 otro-equipo-sin-ts-net',   // dentro de la sección: tampoco es un kit
    '', '# TailscaleHostsSectionEnd', '',
    '#100.1.1.1 fuera.uayki.com',           // después de la sección sí es un bloque sin nombre
  ].join('\n');
  assert.deepEqual(H.parseKits(t).map((k) => k.name), ['CRFA Antioquia', 'Kit 100.1.1.1']);
});

test('los ejemplos del hosts de Windows y las líneas del sistema no cuentan como kits', () => {
  const win = [
    '# Copyright (c) 1993-2009 Microsoft Corp.', '#', '# For example:', '#',
    '#      102.54.94.97     rhino.acme.com          # source server',
    '#       38.25.63.10     x.acme.com              # x client host', '',
    '# localhost name resolution is handled within DNS itself.',
    '#\t127.0.0.1       localhost', '#\t::1             localhost', '127.0.0.1 localhost', '255.255.255.255 broadcasthost',
  ].join('\n');
  assert.deepEqual(H.parseKits(win), []);
});

test('no toma como kits los bloques que escriben Docker, WSL y similares', () => {
  const t = [
    '# Added by Docker Desktop', '192.168.65.2 host.docker.internal', '192.168.65.2 gateway.docker.internal', '# End of section',
    '# Generated by WSL', '172.20.0.1 host.wsl.local', '',
    '#Mi Kit', '#10.0.0.1 a.com', '',
  ].join('\n');
  assert.deepEqual(H.parseKits(t).map((k) => k.name), ['Mi Kit']);
  assert.match(H.addKit(t, { name: 'Added by Docker', ip: '1.1.1.1', domains: 'a.com' }).error, /otros programas/);
});

test('dos kits pegados sin línea en blanco se leen por separado', () => {
  const t = '#A\n#1.1.1.1 a.com\n#B\n2.2.2.2 b.com\n';
  assert.deepEqual(H.parseKits(t).map((k) => [k.name, k.active]), [['A', false], ['B', true]]);
});
