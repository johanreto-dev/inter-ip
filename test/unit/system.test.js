'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const system = require('../../src/core/system');

test('Bloc de notas: como administrador se abre directo con el hosts', () => {
  const c = system.notepadCommand('C:\\Windows\\System32\\drivers\\etc\\hosts', true);
  assert.equal(c.cmd, 'notepad.exe');
  assert.deepEqual(c.args, ['C:\\Windows\\System32\\drivers\\etc\\hosts']);
  assert.equal(c.elevate, false);
});

test('Bloc de notas: sin ser administrador pide el permiso (RunAs) y cita bien la ruta', () => {
  const c = system.notepadCommand("C:\\a b\\o'hosts", false);
  assert.equal(c.cmd, 'powershell.exe');
  assert.equal(c.elevate, true);
  const script = c.args[c.args.length - 1];
  assert.match(script, /-Verb RunAs/);
  assert.match(script, /notepad\.exe/);
  assert.ok(script.includes(`'"C:\\a b\\o''hosts"'`), 'la ruta va entre comillas y con la comilla simple duplicada');
});
