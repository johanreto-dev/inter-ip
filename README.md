# Inter-IP

Selector de kits para el equipo. En lugar de editar el archivo `hosts` a mano (abrir el Bloc de notas como
administrador, comentar y descomentar líneas), se elige el kit con un interruptor.

Funciona en **Windows, macOS y Linux** y se **actualiza sola** cuando publicas una versión nueva.

---

## Para quien usa la app

| | |
|---|---|
| **Conectar a un kit** | Activa su interruptor. Se cambia el `hosts` al instante; no hay que guardar. |
| **Un solo kit a la vez** | Viene activado (Ajustes). Al conectar uno, los demás se apagan solos. |
| **Agregar / editar / borrar** | Botón **Nuevo kit**, y los iconos de lápiz y papelera en cada tarjeta. Borrar pide confirmación. |
| **Buscar** | Tecla `/` o la caja de búsqueda (por nombre, IP o dominio). |
| **Copiar IP** | Icono de copiar en la tarjeta. |
| **Ver dominios** | Clic en la tarjeta (o en la flecha). |
| **Desconectar** | Botón en el panel verde de arriba: apaga todos los kits. |

La app lee tu `hosts` tal como está: cada bloque `#Nombre` seguido de líneas con IP es un kit
(comentadas = apagado, sin comentar = activo). Lo demás del archivo no se toca.

Si un bloque **no tiene nombre** (por ejemplo una sola línea `#100.116.116.69 dominio1 dominio2…`), también se muestra
como kit, llamado `Kit <IP>`. Se puede activar igual, y con el lápiz le pones un nombre. Las líneas del sistema
(`127.0.0.1 localhost`, bloques de Docker, WSL, etc.) nunca se toman como kits.

**Respaldos:** antes de cada cambio se guarda una copia del `hosts` (Ajustes › Abrir respaldos).
La primera copia, `hosts.original`, nunca se sobrescribe.

### Permisos por sistema

- **Windows:** la app pide permiso de administrador **una vez al abrirla** (aviso de Windows).
- **macOS:** al cambiar un kit, el sistema pide tu contraseña (o Touch ID).
- **Linux:** al cambiar un kit, aparece la ventana de contraseña del sistema (`pkexec`, parte de *polkit*).

---

## Instalación

Los instaladores se descargan de **Releases › installers** del repositorio (ver "Configuración inicial").

- **Windows:** `Inter-IP-Setup.exe`. Si aparece *"Windows protegió su PC"*: **Más información › Ejecutar de todos modos**
  (pasa porque el instalador no tiene firma de pago; es normal).
- **macOS:** `Inter-IP-mac-arm64.dmg` (Apple Silicon: M1/M2/M3…) o `Inter-IP-mac-x64.dmg` (Intel).
  Arrastra la app a *Aplicaciones*. La primera vez macOS la bloqueará por no estar firmada por Apple:
  clic derecho › **Abrir**, o en Terminal: `xattr -cr /Applications/Inter-IP.app`.
- **Linux:** `Inter-IP-linux.AppImage` → `chmod +x Inter-IP-linux.AppImage` y ábrelo. También hay `.deb`.

---

## Configuración inicial (una sola vez)

Las actualizaciones viajan por **GitHub Releases**. El repositorio debe ser **público** (así las laptops descargan
sin credenciales; en él solo está el código de la app, **nunca** tus kits ni IPs: esos viven en el `hosts` de cada quien).

1. **Crea el repositorio** en GitHub (público) y sube este proyecto.
2. **Indica el repositorio** en [`src/config.js`](src/config.js): cambia `OWNER/REPO` por `tuusuario/inter-ip`.
3. **Guarda la llave de firma** (para que nadie pueda inyectar actualizaciones falsas):
   - En tu PC ya se generó con `npm run keygen`: la privada está en `.secrets/release-private.pem`.
   - En GitHub: *Settings › Secrets and variables › Actions › New repository secret* →
     nombre **`RELEASE_SIGNING_KEY`**, valor: **todo el contenido** de ese archivo.
   - Guarda una copia de ese archivo en un lugar seguro (gestor de contraseñas). **No lo subas al repositorio**
     (ya está en `.gitignore`). Si la pierdes, hay que repartir instaladores nuevos.
4. **Crea los instaladores:** pestaña *Actions › Crear instaladores › Run workflow*. Tarda unos minutos y deja
   los instaladores de los 3 sistemas en *Releases › installers*. Repártelos al equipo. **Es lo último que
   tendrás que repartir a mano.**

---

## Tu flujo de trabajo: cambiar la app sin molestar al equipo

Hay dos canales de actualización:

- **Estable**: lo que usa todo el equipo.
- **Beta**: solo lo recibe quien lo elige en *Ajustes › Actualizaciones › Canal*. Ahí pruebas tú.

```
 trabajas en la rama "dev"  ──►  npm start  (pruebas locales, sin tocar a nadie)
          │
          ├─► Actions › "Publicar actualización" › canal = beta   → solo tu app (canal Beta) la recibe
          │
          └─► cuando esté lista:  merge a "main", sube la versión y
              Actions › "Publicar actualización" › canal = stable → TODO el equipo recibe el aviso
```

1. Cambia el código (la interfaz está en `src/renderer/`, la lógica en `src/core/`). Prueba con `npm start`.
2. Corre las pruebas: `npm test` (lógica) y `npm run test:e2e` (abre la app real y la maneja).
3. **Publicar para probar:** *Actions › Publicar actualización › Run workflow* eligiendo tu rama y `beta`.
   Tu app (canal Beta) mostrará **Actualización disponible**.
4. **Publicar para todos:** pasa los cambios a `main`, sube la versión con `npm run bump -- patch`
   (o `minor` / `major` / `2.3.0`), súbelo, y ejecuta el mismo workflow desde `main` con `stable`.
   El campo *notes* se muestra al equipo antes de actualizar.

Las laptops revisan al abrir la app y cada 30 minutos. Ven el botón **Actualización x.y.z**, pulsan **Actualizar ahora**
y la app se reinicia sola con la versión nueva (unos segundos).

### Redes de seguridad

- **Firma digital:** solo se instala lo firmado con tu llave. Una actualización alterada o falsa se rechaza.
- **Si una versión no arranca:** se descarta sola y la app vuelve a la anterior (y no se vuelve a ofrecer esa versión).
- **Volver atrás a mano:** *Ajustes › Actualizaciones › Volver a la versión anterior*.
- Cada cambio al `hosts` guarda antes una copia.

### ¿Cuándo hace falta un instalador nuevo?

Casi nunca. Las actualizaciones normales (interfaz, lógica, ajustes) no lo necesitan. Solo si cambias la "cáscara":
`boot.js`, `boot-state.js` o la versión de Electron. En ese caso sube `SHELL_API` en `boot.js`, publica con
`--min-shell 2` y ejecuta *Crear instaladores*; la app avisa al equipo que descargue el instalador nuevo.

---

## Desarrollo

```powershell
npm install
node node_modules/electron/install.js   # npm 11 bloquea el script de instalación de Electron
npm start                               # abre la app (en desarrollo no se actualiza sola)
npm test                                # pruebas de lógica y actualizaciones (rápidas)
npm run test:e2e                        # abre la app real y la maneja como un usuario (capturas en test/e2e/shots)
npm run dist                            # instalador de Windows en dist/
```

Para probar sin tocar tu `hosts` real: `INTERIP_HOSTS=C:\ruta\hosts-de-prueba npm start`.

Estructura:

```
boot.js · boot-state.js      cáscara: elige qué código cargar y protege contra versiones rotas (casi nunca cambia)
src/main.js · preload.js     programa principal y puente seguro hacia la pantalla
src/core/hosts.js            lectura y edición del hosts (pura, con pruebas)
src/core/system.js           ruta del hosts, permisos, respaldos y caché DNS por sistema operativo
src/core/updater.js          descarga, verificación de firma, instalación y vuelta atrás
src/renderer/                interfaz (HTML, CSS, JS sin frameworks)
tools/release.js             construye y firma una actualización
.github/workflows/           los "botones" de publicar y de crear instaladores
```

## Solución de problemas

- **Windows: "Falta el permiso de administrador"** → cierra la app y ábrela con clic derecho › *Ejecutar como administrador*
  (el instalador ya lo hace por defecto).
- **El cambio no se refleja en el navegador** → la app limpia la caché DNS, pero el navegador guarda la suya:
  cierra y abre la pestaña. Si usas VPN (Tailscale / OpenVPN) debe estar conectada aparte.
- **Antivirus o Windows Security bloquea el cambio del hosts** → agrega una excepción para Inter-IP.
- **Mac: "la app está dañada"** → `xattr -cr /Applications/Inter-IP.app`.
- **Linux: no sale la ventana de contraseña** → instala `polkit` (`sudo apt install policykit-1`).
- **"Actualizaciones aún no configuradas"** → falta el paso 2 de *Configuración inicial*.

## Kits encendidos

Cada kit muestra un punto de estado: verde si la IP responde (puerto 443/80 o ping), hueco si no. Arriba aparece el resumen ("18 kits · 12 encendidos"), el filtro **Encendidos** y el botón de revisar ahora. Se actualiza solo cada 45 s con la ventana a la vista. Si no hay VPN (Tailscale/OpenVPN) avisa en vez de marcar todo como caído. Se puede apagar en Ajustes › General.
