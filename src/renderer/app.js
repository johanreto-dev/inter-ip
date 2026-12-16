(() => {
  'use strict';

  // ------------------------------------------------------------ Utilidades
  const $ = (sel, root = document) => root.querySelector(sel);
  const make = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const svg = (paths, size = 18, sw = 1.9) =>
    `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

  const ICON = {
    edit: svg('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>'),
    trash: svg('<path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="m19 6-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/>'),
    copy: svg('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>'),
    chevron: svg('<path d="m6 9 6 6 6-6"/>', 18, 2.2).replace('<svg', '<svg class="chev"'),
    plug: svg('<path d="M9 2v6M15 2v6"/><path d="M6 8h12v4a6 6 0 0 1-12 0Z"/><path d="M12 18v4"/>', 26, 1.8),
    unplug: svg('<path d="m19 5 3-3M2 22l3-3"/><path d="M6.3 20.3a2.4 2.4 0 0 0 3.4 0L12 18l-6-6-2.3 2.3a2.4 2.4 0 0 0 0 3.4Z"/><path d="m7.5 13.5 2.5-2.5M10.5 16.5 13 14"/><path d="M12 6l6 6 2.3-2.3a2.4 2.4 0 0 0 0-3.4l-2.6-2.6a2.4 2.4 0 0 0-3.4 0Z"/>', 26, 1.8),
    alert: svg('<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/>', 18),
    info: svg('<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>', 18),
    download: svg('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/>', 16, 2.2),
    trashBig: svg('<path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="m19 6-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/>', 24),
    rocket: svg('<path d="M4.5 16.5c-1.5 1.3-2 5-2 5s3.7-.5 5-2c.7-.8.7-2.1-.1-2.9a2.2 2.2 0 0 0-2.9-.1Z"/><path d="m12 15-3-3a22 22 0 0 1 2-3.9A12.9 12.9 0 0 1 22 2c0 2.7-.8 7.5-6 11a22 22 0 0 1-4 2Z"/><path d="M9 12H4s.6-3 2-4c1.6-1.1 5 0 5 0M12 15v5s3-.6 4-2c1.1-1.6 0-5 0-5"/>', 24),
  };

  // ------------------------------------------------------------ Estado
  let S = null;                       // estado que manda el programa principal
  let update = { state: 'idle' };
  let busy = false;
  let query = '';
  const open = new Set();             // kits con los dominios desplegados
  let settingsModal = null;
  let updateModal = null;
  let probeData = null;               // último sondeo: { at, vpn, results: { ip: { up, ms } } }
  let probing = false;
  let onlyOnline = false;

  // ------------------------------------------------------------ Llamadas al programa principal
  async function call(fn, arg) {
    const r = await fn(arg);
    if (!r || !r.ok) throw Object.assign(new Error((r && r.error && r.error.message) || 'Error desconocido'), (r && r.error) || {});
    return r;
  }

  // ------------------------------------------------------------ Tema
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  function applyTheme() {
    const pref = (S && S.settings.theme) || 'auto';
    document.documentElement.dataset.theme = pref === 'auto' ? (mq.matches ? 'dark' : 'light') : pref;
  }
  mq.addEventListener('change', applyTheme);

  // ------------------------------------------------------------ Avisos
  function toast(message, kind = 'info', ms = 3400) {
    const t = make(`<div class="toast ${kind}" role="status"><span class="t-dot"></span><span>${esc(message)}</span></div>`);
    $('#toasts').appendChild(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 260); }, ms);
  }

  function showError(err) {
    if (err && err.code === 'CANCELLED') toast(err.message, 'info', 4200);
    else toast(err && err.message ? err.message : 'Ocurrió un error inesperado.', 'error', 6500);
  }

  // ------------------------------------------------------------ Ventanas modales
  function modal(html, { wide = false, dismissable = true, onClose } = {}) {
    const overlay = make(`<div class="overlay"><div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">${html}</div></div>`);
    const box = $('.modal', overlay);
    let closed = false;
    const api = {
      overlay, box,
      close(result) {
        if (closed) return;
        closed = true;
        overlay.classList.add('closing'); box.classList.add('closing');
        setTimeout(() => overlay.remove(), 160);
        document.removeEventListener('keydown', onKey, true);
        if (onClose) onClose(result);
      },
    };
    function onKey(e) {
      if (e.key !== 'Escape' || !dismissable) return;
      const all = document.querySelectorAll('.overlay:not(.closing)');
      if (all[all.length - 1] === overlay) { e.preventDefault(); e.stopPropagation(); api.close(false); }
    }
    document.addEventListener('keydown', onKey, true);
    overlay.addEventListener('mousedown', (e) => { if (e.target === overlay && dismissable) api.close(false); });
    box.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) api.close(false); });
    $('#modalRoot').appendChild(overlay);
    const focus = $('[autofocus], input:not([type=hidden]), textarea, .btn-primary', box);
    if (focus) setTimeout(() => focus.focus(), 30);
    return api;
  }

  function confirmModal({ title, body, confirmText, danger = true }) {
    return new Promise((resolve) => {
      const m = modal(`
        <div class="confirm">
          <div class="confirm-icon ${danger ? '' : 'blue'}">${danger ? ICON.trashBig : ICON.rocket}</div>
          <div><h3>${esc(title)}</h3><p>${body}</p></div>
        </div>
        <div class="modal-foot">
          <button class="btn" type="button" data-close id="cfCancel">Cancelar</button>
          <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" type="button" id="cfOk">${esc(confirmText)}</button>
        </div>`, { onClose: (r) => resolve(r === true) });
      $('#cfOk', m.box).addEventListener('click', () => m.close(true));
      // por seguridad, el foco empieza en "Cancelar"
      setTimeout(() => $('#cfCancel', m.box).focus(), 40);
    });
  }

  // ------------------------------------------------------------ Dibujo: estado, lista, pie
  function renderStatus() {
    const card = $('#statusCard');
    const active = S.kits.filter((k) => k.active);
    if (active.length === 0) {
      card.className = 'status-card';
      card.innerHTML = `
        <div class="status-icon">${ICON.unplug}</div>
        <div class="status-body">
          <div class="status-label">Estado</div>
          <div class="status-name">Sin conexión a ningún kit</div>
          <div class="status-sub">Activa uno de la lista para conectarte.</div>
        </div>`;
      return;
    }
    const main = active[0];
    const title = active.length === 1 ? esc(main.name) : `${active.length} kits activos`;
    const sub = active.length === 1
      ? `<span class="mono">${esc(main.ip)}</span> · ${plural(domainList(main).length, 'dominio', 'dominios')}${liveText(main)}`
      : esc(active.map((k) => k.name).join(', '));
    card.className = 'status-card connected';
    card.innerHTML = `
      <div class="status-icon">${ICON.plug}</div>
      <div class="status-body">
        <div class="status-label">Conectado a</div>
        <div class="status-name">${title}</div>
        <div class="status-sub">${sub}</div>
      </div>
      <button class="btn" id="btnDisconnect" type="button">Desconectar</button>`;
  }

  // Cada línea del hosts puede traer varios dominios separados por espacio: se cuentan uno por uno
  const domainList = (k) => k.domains.join(' ').split(/\s+/).filter(Boolean);
  const cardSig = (k) => `${k.name}|${k.ip}|${k.domains.join('\n')}`;

  // ¿Responde el kit? 'up' | 'down' | 'checking' | 'unknown' | null (comprobación apagada)
  function liveOf(k) {
    if (!S.settings.statusCheck) return null;
    const r = probeData && probeData.results[k.ip];
    if (r) return r.up ? 'up' : 'down';
    return probing ? 'checking' : 'unknown';
  }
  function liveText(k) {
    const st = liveOf(k);
    if (st === 'up') { const r = probeData.results[k.ip]; return ` · responde${r.ms ? ` (${r.ms} ms)` : ''}`; }
    if (st === 'down') return ' · sin respuesta';
    return '';
  }
  const onlineCount = () => (probeData ? S.kits.filter((k) => liveOf(k) === 'up').length : 0);

  function cardHtml(k) {
    return `
      <li class="kit" data-name="${esc(k.name)}">
        <div class="kit-row" data-action="expand">
          <button class="switch" type="button" role="switch" data-action="toggle" aria-checked="${k.active}" aria-label="Conectar a ${esc(k.name)}"></button>
          <span class="live" data-state="unknown" hidden></span>
          <div class="kit-main"><div class="kit-name">${esc(k.name)}</div><div class="kit-meta"></div></div>
          <span class="badge" hidden>ACTIVO</span>
          <span class="kit-ip">${esc(k.ip)}</span>
          <div class="kit-actions">
            <button class="icon-btn" type="button" data-action="copy" title="Copiar IP" aria-label="Copiar IP">${ICON.copy}</button>
            <button class="icon-btn" type="button" data-action="edit" title="Editar kit" aria-label="Editar kit">${ICON.edit}</button>
            <button class="icon-btn danger" type="button" data-action="delete" title="Borrar kit" aria-label="Borrar kit">${ICON.trash}</button>
            <button class="icon-btn" type="button" data-action="expand" title="Ver dominios" aria-label="Ver dominios">${ICON.chevron}</button>
          </div>
        </div>
        <div class="kit-domains"></div>
      </li>`;
  }

  function fillCard(li, k) {
    li.classList.toggle('active', k.active);
    li.classList.toggle('open', open.has(k.name));
    const sw = $('.switch', li);
    sw.setAttribute('aria-checked', String(k.active));
    $('.badge', li).hidden = !k.active;
    const st = liveOf(k);
    const dot = $('.live', li);
    dot.hidden = st === null;
    dot.dataset.state = st || 'unknown';
    dot.title = { up: 'Encendido: responde', down: 'Sin respuesta', checking: 'Comprobando…', unknown: 'Sin comprobar' }[st] || '';
    li.classList.toggle('offline', st === 'down');
    $('.kit-meta', li).textContent = `${plural(domainList(k).length, 'dominio', 'dominios')}${liveText(k)}${k.active ? ' · conectado' : ''}${k.unnamed ? ' · sin nombre en el hosts (edítalo para nombrarlo)' : ''}`;
    if (li.dataset.sig !== cardSig(k)) {
      li.dataset.sig = cardSig(k);
      $('.kit-name', li).textContent = k.name;
      $('.kit-ip', li).textContent = k.ip;
      $('.kit-domains', li).innerHTML = domainList(k).map((d) => `<span class="chip">${esc(d)}</span>`).join('');
    }
  }

  function renderList() {
    const list = $('#kitList');
    const existing = new Map([...list.children].map((li) => [li.dataset.name, li]));
    let prev = null;
    for (const k of S.kits) {
      let li = existing.get(k.name);
      if (!li) { li = make(cardHtml(k)); }
      existing.delete(k.name);
      fillCard(li, k);
      const want = prev ? prev.nextSibling : list.firstChild;
      if (want !== li) list.insertBefore(li, want);
      prev = li;
    }
    for (const li of existing.values()) li.remove();
    applyFilter();
    $('#empty').hidden = S.kits.length > 0;
    $('.toolbar').hidden = S.kits.length === 0;
  }

  function applyFilter() {
    const q = query.trim().toLowerCase();
    let shown = 0;
    for (const li of $('#kitList').children) {
      const k = S.kits.find((x) => x.name === li.dataset.name);
      const hit = (!q || (k && (k.name.toLowerCase().includes(q) || k.ip.includes(q) || k.domains.some((d) => d.toLowerCase().includes(q)))))
        && (!onlyOnline || (k && liveOf(k) === 'up'));
      li.hidden = !hit;
      if (hit) shown++;
    }
    $('#noResults').hidden = !(S.kits.length > 0 && shown === 0);
    const base = (q || onlyOnline) && S.kits.length ? `${shown} de ${S.kits.length}` : plural(S.kits.length, 'kit', 'kits');
    const up = onlineCount();
    $('#kitCount').textContent = probeData && S.settings.statusCheck && S.kits.length ? `${base} · ${plural(up, 'encendido', 'encendidos')}` : base;
  }

  // Aviso cuando no hay VPN o nada responde, y botones de comprobación
  function renderProbeUi() {
    const on = !!S.settings.statusCheck;
    $('#btnOnline').hidden = !on;
    $('#btnProbe').hidden = !on;
    $('#btnProbe').classList.toggle('spin', probing);
    $('#btnOnline').setAttribute('aria-pressed', String(onlyOnline && on));
    const b = $('#vpnBanner');
    const none = on && probeData && S.kits.length > 0 && onlineCount() === 0;
    if (!none) { b.hidden = true; return; }
    b.hidden = false;
    const info = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>';
    b.innerHTML = probeData.vpn.connected
      ? `${info}<div><strong>Ningún kit responde ahora.</strong> Puede que estén apagados o que tu conexión aún no los alcance.</div>`
      : `${info}<div><strong>No estás conectado a la VPN.</strong> Por eso ningún kit responde. Conéctate con Tailscale u OpenVPN y se revisará solo.</div>`;
  }

  // Revisa qué kits responden (las IP las lee el programa principal del hosts)
  async function runProbe(manual) {
    if (probing || !S || !S.settings.statusCheck || S.kits.length === 0) return;
    probing = true; renderList(); renderProbeUi();
    try {
      const r = await window.api.probe();
      if (r && r.ok) probeData = r;
      else if (manual) toast('No se pudo comprobar los kits.', 'error');
    } catch (e) { if (manual) toast('No se pudo comprobar los kits.', 'error'); }
    probing = false;
    if (S) { renderList(); renderStatus(); renderProbeUi(); }
    if (manual && probeData) toast(`${plural(onlineCount(), 'kit encendido', 'kits encendidos')} de ${S.kits.length}`, 'info', 2600);
  }

  // Si aparece una IP nueva (kit agregado o editado), se comprueba sin esperar
  function maybeProbe() {
    if (!S || probing || !S.settings.statusCheck) return;
    if (!probeData || S.kits.some((k) => !probeData.results[k.ip])) runProbe(false);
  }

  function renderBanner() {
    const b = $('#banner');
    if (S.canWriteDirect) { b.hidden = true; return; }
    b.hidden = false;
    if (S.platform === 'win32') {
      b.className = 'banner';
      b.innerHTML = `${ICON.alert}<div><strong>Falta el permiso de administrador.</strong> Para cambiar el archivo hosts, cierra la app y ábrela con clic derecho › <em>Ejecutar como administrador</em>.</div>`;
    } else {
      b.className = 'banner info';
      b.innerHTML = `${ICON.info}<div>Cuando cambies un kit, el sistema te pedirá tu <strong>contraseña</strong> para poder modificar el archivo hosts.</div>`;
    }
  }

  function renderFooter() {
    $('#hostsPath').textContent = S.hostsPath;
    const src = S.versionSource === 'actualización' ? ' · actualizada' : '';
    $('#footVersion').textContent = `Versión ${S.version}${src}`;
    $('#betaTag').hidden = !(S.version.includes('-beta') || S.settings.channel === 'beta');
  }

  function renderUpdatePill() {
    const p = $('#updatePill');
    const dot = '<span class="dot"></span>';
    switch (update.state) {
      case 'available':
        p.hidden = false; p.disabled = false;
        p.innerHTML = `${dot}Actualización ${esc(update.latest.version)}`; break;
      case 'downloading':
        p.hidden = false; p.disabled = true;
        p.innerHTML = `${dot}Descargando ${Math.round((update.progress || 0) * 100)}%`; break;
      case 'ready':
        p.hidden = false; p.disabled = true;
        p.innerHTML = `${dot}Reiniciando…`; break;
      case 'shell-too-old':
        p.hidden = false; p.disabled = false;
        p.innerHTML = `${dot}Requiere instalador nuevo`; break;
      default:
        p.hidden = true;
    }
  }

  function renderAll() {
    applyTheme();
    renderStatus(); renderList(); renderBanner(); renderFooter(); renderUpdatePill(); renderProbeUi();
  }

  function setBusy(v) {
    busy = v;
    $('#kitList').classList.toggle('busy', v);
    for (const id of ['btnAdd', 'btnAddEmpty']) { const b = $('#' + id); if (b) b.disabled = v; }
    const d = $('#btnDisconnect'); if (d) d.disabled = v;
  }

  async function refresh() {
    const r = await call(window.api.getState);
    S = r.state; update = S.update;
    renderAll();
    renderSettingsIfOpen();
    maybeProbe();
  }

  function applyState(state) {
    S = state; update = S.update;
    renderAll();
    renderSettingsIfOpen();
    maybeProbe();
  }

  // ------------------------------------------------------------ Acciones sobre los kits
  async function toggleKit(name, enable) {
    if (busy) return;
    setBusy(true);
    const li = [...$('#kitList').children].find((x) => x.dataset.name === name);
    // respuesta inmediata en pantalla; si falla, se vuelve a leer el estado real
    if (li) {
      if (enable && S.settings.exclusive) for (const o of $('#kitList').children) $('.switch', o).setAttribute('aria-checked', 'false');
      $('.switch', li).setAttribute('aria-checked', String(enable));
    }
    if (!S.canWriteDirect && S.platform !== 'win32') toast('Confirma con tu contraseña en la ventana del sistema.', 'info', 5000);
    try {
      const r = await call(window.api.toggleKit, { name, enable });
      applyState(r.state);
      toast(enable ? `Conectado a ${name}` : `${name} desactivado`, enable ? 'ok' : 'info');
    } catch (e) {
      showError(e);
      try { await refresh(); } catch (_) { /* nada */ }
    } finally { setBusy(false); }
  }

  async function disconnect() {
    if (busy) return;
    setBusy(true);
    try {
      const r = await call(window.api.disconnect);
      applyState(r.state);
      toast('Desconectado de todos los kits', 'info');
    } catch (e) { showError(e); try { await refresh(); } catch (_) { /* nada */ } }
    finally { setBusy(false); }
  }

  async function deleteKit(name) {
    const k = S.kits.find((x) => x.name === name);
    if (!k) return;
    const ok = await confirmModal({
      title: '¿Seguro que quieres borrar este kit?',
      body: `Se quitará <b>${esc(k.name)}</b> (${esc(k.ip)}) y sus ${plural(domainList(k).length, 'dominio', 'dominios')} del archivo hosts.\n\nSe guarda una copia de respaldo antes de borrar.`,
      confirmText: 'Sí, borrar',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const r = await call(window.api.removeKit, { name });
      open.delete(name);
      applyState(r.state);
      toast(`Kit borrado: ${name}`, 'info');
    } catch (e) { showError(e); try { await refresh(); } catch (_) { /* nada */ } }
    finally { setBusy(false); }
  }

  // ------------------------------------------------------------ Formulario de kit (nuevo / editar)
  function kitModal(kit) {
    const editing = !!kit;
    const m = modal(`
      <form id="kitForm" novalidate autocomplete="off">
        <div class="modal-head">
          <h3>${editing ? 'Editar kit' : 'Nuevo kit'}</h3>
          <p>${editing ? 'Cambia el nombre, la IP o los dominios. Seguirá activo o inactivo como estaba.' : 'Se agrega a la lista. Puedes activarlo ahora o después.'}</p>
        </div>
        <div class="modal-body">
          <div class="field"><label for="fName">Nombre del kit</label>
            <input class="input" id="fName" name="name" placeholder="Ej. CRFA Antioquia" maxlength="80" autofocus></div>
          <div class="field"><label for="fIp">Dirección IP</label>
            <input class="input mono" id="fIp" name="ip" placeholder="100.87.206.84" inputmode="decimal" style="max-width:240px"></div>
          <div class="field"><label for="fDom">Dominios</label>
            <textarea class="textarea" id="fDom" name="domains" spellcheck="false" placeholder="ucursos.uayki.com&#10;u.com"></textarea>
            <div class="hint">Un renglón por línea del hosts. Varios dominios en un renglón, separados por espacio.</div></div>
          ${editing ? '' : `<div class="row" style="padding-top:4px"><div class="row-text"><strong>Activar al guardar</strong><span>Te conecta a este kit de inmediato.</span></div>
            <button class="switch" type="button" role="switch" id="fAct" aria-checked="false" aria-label="Activar al guardar"></button></div>`}
        </div>
        <div class="modal-foot">
          <span class="form-error" id="formErr" style="margin-right:auto" role="alert"></span>
          <button class="btn" type="button" data-close>Cancelar</button>
          <button class="btn btn-primary" type="submit" id="fSave">${editing ? 'Guardar cambios' : 'Guardar kit'}</button>
        </div>
      </form>`);
    const f = $('#kitForm', m.box);
    const name = $('#fName', f), ip = $('#fIp', f), dom = $('#fDom', f), err = $('#formErr', f), save = $('#fSave', f);
    if (editing) { name.value = kit.name; ip.value = kit.ip; dom.value = kit.domains.join('\n'); }
    else dom.value = S.template || '';
    const act = $('#fAct', f);
    if (act) act.addEventListener('click', () => act.setAttribute('aria-checked', String(act.getAttribute('aria-checked') !== 'true')));
    for (const x of [name, ip, dom]) x.addEventListener('input', () => { x.classList.remove('invalid'); err.textContent = ''; });
    dom.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.stopPropagation(); });

    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (save.disabled) return;
      save.disabled = true; save.textContent = 'Guardando…'; err.textContent = '';
      try {
        const data = { name: name.value, ip: ip.value, domains: dom.value };
        const r = editing
          ? await call(window.api.updateKit, Object.assign({ oldName: kit.name }, data))
          : await call(window.api.addKit, Object.assign({ activate: act && act.getAttribute('aria-checked') === 'true' }, data));
        if (editing && kit.name !== r.name) { if (open.delete(kit.name)) open.add(r.name); }
        applyState(r.state);
        m.close(true);
        toast(editing ? `Kit actualizado: ${r.name}` : `Kit agregado: ${r.name}`, 'ok');
      } catch (ex) {
        err.textContent = ex.message;
        const msg = ex.message || '';
        const bad = /IP/.test(msg) ? ip : /dominio|#/.test(msg) ? dom : /nombre|llamado|IP\./.test(msg) ? name : null;
        if (bad) { bad.classList.add('invalid'); bad.focus(); }
        save.disabled = false; save.textContent = editing ? 'Guardar cambios' : 'Guardar kit';
      }
    });
  }

  // ------------------------------------------------------------ Actualización
  function updateModalHtml() {
    const u = update;
    const v = u.latest ? esc(u.latest.version) : '';
    const meta = u.latest
      ? `<div class="version-line"><span>Tu versión <b>${esc(S.version)}</b></span><span>→</span><span>Nueva <b>${v}</b></span>${u.latest.date ? `<span>· ${esc(new Date(u.latest.date).toLocaleDateString('es'))}</span>` : ''}</div>`
      : '';
    const notes = u.latest && u.latest.notes ? `<div class="notes-box">${esc(u.latest.notes)}</div>` : '';
    if (u.state === 'downloading' || u.state === 'ready') {
      const pct = Math.round((u.progress || 0) * 100);
      return `<div class="modal-head"><h3>${u.state === 'ready' ? 'Listo, reiniciando…' : 'Descargando actualización…'}</h3>
        <p>${u.state === 'ready' ? 'La app se abrirá de nuevo en un momento.' : 'No cierres la app. Se reiniciará sola al terminar.'}</p></div>
        <div class="modal-body"><div class="progress"><i style="width:${pct}%"></i></div></div><div class="modal-foot"></div>`;
    }
    if (u.state === 'shell-too-old') {
      return `<div class="modal-head"><h3>Hace falta el instalador nuevo</h3><p>${esc(u.error || '')}</p></div>
        <div class="modal-body">${meta}</div>
        <div class="modal-foot"><button class="btn" data-close type="button">Ahora no</button><button class="btn btn-primary" id="updShell" type="button">Descargar instalador</button></div>`;
    }
    if (u.state === 'error') {
      return `<div class="modal-head"><h3>No se pudo actualizar</h3><p>${esc(u.error || 'Error desconocido')}</p></div>
        <div class="modal-body">${meta}</div>
        <div class="modal-foot"><button class="btn" data-close type="button">Cerrar</button><button class="btn btn-primary" id="updGo" type="button">Reintentar</button></div>`;
    }
    return `<div class="modal-head"><h3>Nueva versión disponible</h3><p>Se instala en segundos y la app se reinicia sola.</p></div>
      <div class="modal-body">${meta}${notes}</div>
      <div class="modal-foot"><button class="btn" data-close type="button">Más tarde</button>
      <button class="btn btn-primary" id="updGo" type="button">${ICON.download} Actualizar ahora</button></div>`;
  }

  function openUpdateModal() {
    if (updateModal) return;
    updateModal = modal(updateModalHtml(), { onClose: () => { updateModal = null; } });
    bindUpdateModal();
  }

  function bindUpdateModal() {
    if (!updateModal) return;
    const go = $('#updGo', updateModal.box);
    if (go) go.addEventListener('click', () => startUpdate());
    const sh = $('#updShell', updateModal.box);
    if (sh) sh.addEventListener('click', () => window.api.openShellPage());
  }

  function renderUpdateModal() {
    if (!updateModal) return;
    $('.modal', updateModal.overlay).innerHTML = updateModalHtml();
    bindUpdateModal();
  }

  async function startUpdate(version) {
    try { await call(window.api.applyUpdate, { version }); }
    catch (e) { /* el estado de error llega por el evento de actualización */ }
  }

  // ------------------------------------------------------------ Ajustes
  function fmtDate(iso) { try { return new Date(iso).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' }); } catch (e) { return ''; } }

  function updateStatusLine() {
    const u = update;
    if (u.state === 'disabled') return `<p class="note">Las actualizaciones automáticas funcionan en la app instalada (no en modo desarrollo).</p>`;
    if (u.state === 'unconfigured') return `<p class="note err">Las actualizaciones aún no están configuradas: falta indicar el repositorio en <code>src/config.js</code>.</p>`;
    if (u.state === 'checking') return `<p class="note"><span class="spinner"></span> Buscando actualizaciones…</p>`;
    if (u.state === 'error') return `<p class="note err">${esc(u.error)}</p>`;
    if (u.state === 'available') return `<p class="note ok">Hay una versión nueva: <b>${esc(u.latest.version)}</b>.</p>`;
    if (u.state === 'uptodate') return `<p class="note ok">Estás al día${u.checkedAt ? ` · revisado ${esc(fmtDate(u.checkedAt))}` : ''}.</p>`;
    return '';
  }

  function settingsHtml() {
    const st = S.settings;
    const canCheck = !['disabled', 'unconfigured', 'downloading', 'ready'].includes(update.state);
    const other = update.latest && update.latest.version !== S.version && update.state !== 'available';
    const seg = (key, val, label, cur) => `<button type="button" data-set="${key}" data-value="${val}" aria-pressed="${cur === val}">${label}</button>`;
    return `
      <div class="modal-head"><h3>Ajustes</h3><p>Preferencias de la app, actualizaciones y archivos.</p></div>
      <div class="modal-body">
        <div class="section"><h4>General</h4>
          <div class="row"><div class="row-text"><strong>Un solo kit a la vez</strong><span>Al conectar un kit, los demás se desactivan solos.</span></div>
            <button class="switch" type="button" role="switch" id="sExclusive" aria-checked="${st.exclusive}" aria-label="Un solo kit a la vez"></button></div>
          <div class="row"><div class="row-text"><strong>Mostrar qué kits están encendidos</strong><span>Comprueba cada kit con la VPN conectada y marca los que responden.</span></div>
            <button class="switch" type="button" role="switch" id="sStatus" aria-checked="${st.statusCheck !== false}" aria-label="Mostrar qué kits están encendidos"></button></div>
          <div class="row"><div class="row-text"><strong>Apariencia</strong><span>Claro, oscuro o el del sistema.</span></div>
            <div class="segmented">${seg('theme', 'auto', 'Auto', st.theme)}${seg('theme', 'light', 'Claro', st.theme)}${seg('theme', 'dark', 'Oscuro', st.theme)}</div></div>
        </div>

        <div class="section"><h4>Actualizaciones</h4>
          <div class="row"><div class="row-text"><strong>Canal</strong><span>Estable: lo que usa todo el equipo. Beta: pruebas antes de publicar.</span></div>
            <div class="segmented">${seg('channel', 'stable', 'Estable', st.channel)}${seg('channel', 'beta', 'Beta', st.channel)}</div></div>
          <dl class="kv" style="margin-top:8px">
            <dt>Versión instalada</dt><dd><b>${esc(S.version)}</b> · ${esc(S.versionSource)}</dd>
            <dt>Cáscara</dt><dd>${esc(S.shellVersion)}</dd>
          </dl>
          ${updateStatusLine()}
          <div class="btn-row">
            <button class="btn btn-sm" type="button" id="sCheck" ${canCheck ? '' : 'disabled'}>Buscar actualizaciones</button>
            ${update.state === 'available' ? `<button class="btn btn-sm btn-primary" type="button" id="sInstall">Actualizar a ${esc(update.latest.version)}</button>` : ''}
            ${other ? `<button class="btn btn-sm" type="button" id="sInstallOther" data-version="${esc(update.latest.version)}">Instalar ${esc(update.latest.version)} (${st.channel === 'beta' ? 'beta' : 'estable'})</button>` : ''}
            ${update.canRollback ? `<button class="btn btn-sm btn-ghost" type="button" id="sRollback">Volver a la versión anterior</button>` : ''}
          </div>
        </div>

        <div class="section"><h4>Archivos</h4>
          <div class="btn-row" style="margin-top:0">
            <button class="btn btn-sm" type="button" id="sEditHosts">${S.platform === 'win32' ? 'Editar hosts en el Bloc de notas' : 'Abrir hosts en el editor'}</button>
            <button class="btn btn-sm" type="button" id="sHosts">Mostrar archivo hosts</button>
            <button class="btn btn-sm" type="button" id="sBackups">Abrir respaldos</button>
          </div>
          <p class="note">Cada cambio guarda antes una copia del hosts original, por si necesitas volver atrás.</p>
        </div>
      </div>
      <div class="modal-foot"><button class="btn btn-primary" type="button" data-close>Listo</button></div>`;
  }

  function openSettings() {
    if (settingsModal) return;
    settingsModal = modal(settingsHtml(), { wide: true, onClose: () => { settingsModal = null; } });
    settingsModal.box.addEventListener('click', onSettingsClick);
  }

  function renderSettingsIfOpen() {
    if (!settingsModal) return;
    const scroll = $('.modal-body', settingsModal.box);
    const y = scroll ? scroll.scrollTop : 0;
    $('.modal', settingsModal.overlay).innerHTML = settingsHtml();
    const nb = $('.modal-body', settingsModal.box); if (nb) nb.scrollTop = y;
  }

  async function onSettingsClick(e) {
    const t = e.target.closest('button');
    if (!t) return;
    try {
      if (t.id === 'sExclusive') {
        const r = await call(window.api.setSettings, { exclusive: t.getAttribute('aria-checked') !== 'true' });
        S.settings = r.settings; renderSettingsIfOpen();
      } else if (t.id === 'sStatus') {
        const r = await call(window.api.setSettings, { statusCheck: t.getAttribute('aria-checked') !== 'true' });
        S.settings = r.settings;
        if (!S.settings.statusCheck) onlyOnline = false;
        renderAll(); renderSettingsIfOpen();
        if (S.settings.statusCheck) runProbe(false);
      } else if (t.dataset.set) {
        const r = await call(window.api.setSettings, { [t.dataset.set]: t.dataset.value });
        S.settings = r.settings; update = r.update; renderAll();
      } else if (t.id === 'sCheck') {
        update = Object.assign({}, update, { state: 'checking' }); renderSettingsIfOpen();
        const r = await call(window.api.checkUpdate);
        update = r.update; renderUpdatePill(); renderSettingsIfOpen();
      } else if (t.id === 'sInstall') {
        if (settingsModal) settingsModal.close(true);
        openUpdateModal(); startUpdate();
      } else if (t.id === 'sInstallOther') {
        const version = t.dataset.version;
        if (settingsModal) settingsModal.close(true);
        openUpdateModal(); startUpdate(version);
      } else if (t.id === 'sRollback') {
        const ok = await confirmModal({
          title: '¿Volver a la versión anterior?',
          body: 'La app se reiniciará con la versión que tenías antes. Esta versión no se volverá a ofrecer hasta que salga una más nueva.',
          confirmText: 'Sí, volver', danger: false,
        });
        if (!ok) return;
        await call(window.api.rollback);
        toast('Reiniciando con la versión anterior…', 'info', 6000);
      } else if (t.id === 'sEditHosts') {
        const r = await window.api.editHosts();
        if (r && r.ok === false) toast(r.error.message, 'error', 5000);
        else if (r && r.readOnly) toast('Se abrió solo para leer. Para cambiarlo usa la lista de kits.', 'info', 5000);
      } else if (t.id === 'sHosts') { await window.api.openHosts(); }
      else if (t.id === 'sBackups') { await window.api.openBackups(); }
    } catch (err) { showError(err); try { await refresh(); } catch (_) { /* nada */ } }
  }

  // ------------------------------------------------------------ Eventos de la pantalla
  $('#kitList').addEventListener('click', async (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    const li = t.closest('.kit');
    if (!li) return;
    const name = li.dataset.name;
    switch (t.dataset.action) {
      case 'toggle': toggleKit(name, t.getAttribute('aria-checked') !== 'true'); break;
      case 'expand': {
        const o = li.classList.toggle('open');
        if (o) open.add(name); else open.delete(name);
        break;
      }
      case 'copy': {
        const k = S.kits.find((x) => x.name === name);
        if (k) { await window.api.copy({ text: k.ip }); toast(`IP copiada: ${k.ip}`, 'ok', 2200); }
        break;
      }
      case 'edit': kitModal(S.kits.find((x) => x.name === name)); break;
      case 'delete': deleteKit(name); break;
      default: break;
    }
  });

  $('#statusCard').addEventListener('click', (e) => { if (e.target.closest('#btnDisconnect')) disconnect(); });
  $('#btnAdd').addEventListener('click', () => kitModal(null));
  $('#btnAddEmpty').addEventListener('click', () => kitModal(null));
  $('#btnSettings').addEventListener('click', openSettings);
  $('#btnPortal').addEventListener('click', async () => {
    const r = await window.api.openPortal();
    if (r && r.ok === false) toast('No se pudo abrir el navegador.', 'error');
  });
  $('#btnProbe').addEventListener('click', () => runProbe(true));
  $('#btnOnline').addEventListener('click', () => {
    onlyOnline = !onlyOnline;
    renderProbeUi(); applyFilter();
    if (onlyOnline && !probeData) runProbe(false);
  });
  $('#updatePill').addEventListener('click', openUpdateModal);
  $('#search').addEventListener('input', (e) => { query = e.target.value; applyFilter(); });

  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
    const inModal = !!document.querySelector('.overlay:not(.closing)');
    if (e.key === '/' && !typing && !inModal) { e.preventDefault(); $('#search').focus(); }
    else if (e.key === 'Escape' && !inModal && document.activeElement === $('#search')) {
      $('#search').value = ''; query = ''; applyFilter(); $('#search').blur();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n' && !inModal) { e.preventDefault(); kitModal(null); }
  });

  // Al volver a la ventana se vuelve a leer el hosts (por si se cambió desde otro lado)
  let lastFocusRefresh = 0;
  window.addEventListener('focus', () => {
    if (busy || document.querySelector('.overlay:not(.closing)') || Date.now() - lastFocusRefresh < 1500) return;
    lastFocusRefresh = Date.now();
    refresh().catch(() => {});
    if (probeData && Date.now() - Date.parse(probeData.at) > 20000) runProbe(false);
  });

  // Mientras la ventana está a la vista, se vuelve a comprobar cada 45 s
  setInterval(() => {
    if (!document.hidden && !busy && !document.querySelector('.overlay:not(.closing)')) runProbe(false);
  }, 45000);

  window.api.onUpdate((u) => {
    update = u;
    if (S) S.update = u;
    renderUpdatePill();
    renderUpdateModal();
    renderSettingsIfOpen();
  });

  // ------------------------------------------------------------ Arranque
  (async () => {
    try {
      await refresh();
      window.api.markReady();
    } catch (e) {
      document.body.innerHTML = `<div class="empty" style="height:100vh;justify-content:center"><p class="empty-title">No se pudo abrir el archivo hosts</p><p class="empty-text">${esc(e.message)}</p></div>`;
      window.api.markReady();
    }
  })();
})();
