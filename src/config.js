'use strict';
/**
 * Configuración de las actualizaciones.
 *
 * Reemplaza REPO por el repositorio de GitHub donde se publican las versiones (ej. "miequipo/inter-ip").
 * El repositorio debe ser público para que las laptops del equipo puedan descargar sin credenciales.
 */

const REPO = 'johanreto-dev/inter-ip';

const base = `https://github.com/${REPO}/releases`;

module.exports = {
  REPO,
  configured: !REPO.startsWith('OWNER/'),

  /** Dirección del archivo que describe la última versión de cada canal. */
  manifestUrl(channel) {
    const override = process.env.INTERIP_UPDATE_BASE;          // para pruebas locales
    if (override) return `${override.replace(/\/$/, '')}/${channel}.json`;
    return channel === 'beta'
      ? `${base}/download/beta/beta.json`                      // lanzamiento fijo "beta"
      : `${base}/latest/download/stable.json`;                 // último lanzamiento estable
  },

  /** Dónde descargar el instalador completo (cuando una actualización pide una cáscara más nueva). */
  installersPage: `${base}/tag/installers`,

  /** Portal al que se entra una vez conectado a un kit (botón de la nube). */
  portalUrl: 'http://u.com',

  /** Llave pública para verificar que las actualizaciones las firmó el equipo. */
  publicKeyPem: require('./core/pubkey'),
};
