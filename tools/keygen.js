'use strict';
/**
 * Genera el par de llaves con que se firman las actualizaciones.
 *  - La llave PÚBLICA se guarda en src/core/pubkey.js (va dentro de la app, no es secreta).
 *  - La llave PRIVADA se guarda en .secrets/release-private.pem (NUNCA se sube a GitHub como archivo:
 *    se pega una sola vez como "secret" llamado RELEASE_SIGNING_KEY en la configuración del repositorio).
 *
 * Uso: npm run keygen          (si ya existen, no las reemplaza; usa --force para cambiarlas)
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const privFile = path.join(root, '.secrets', 'release-private.pem');
const pubFile = path.join(root, 'src', 'core', 'pubkey.js');
const force = process.argv.includes('--force');

if (fs.existsSync(privFile) && !force) {
  console.log('Ya existe una llave privada en .secrets/release-private.pem. No se cambió nada (usa --force para reemplazarla).');
  console.log('OJO: si la reemplazas, las apps ya instaladas dejarán de aceptar actualizaciones hasta que instalen un instalador nuevo.');
  process.exit(0);
}

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' });
const pubPem = publicKey.export({ type: 'spki', format: 'pem' });

fs.mkdirSync(path.dirname(privFile), { recursive: true });
fs.writeFileSync(privFile, privPem, { mode: 0o600 });
fs.writeFileSync(pubFile,
  `'use strict';\n// Llave pública para verificar las actualizaciones (generada con "npm run keygen"). No es secreta.\nmodule.exports = ${JSON.stringify(pubPem)};\n`);

console.log('Listo.');
console.log('  Llave pública : src/core/pubkey.js');
console.log('  Llave privada : .secrets/release-private.pem  (guárdala; no se sube al repositorio)');
