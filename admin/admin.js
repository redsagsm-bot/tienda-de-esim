/* Panel de administración – JavaScript puro, consume /api/admin/* */
'use strict';
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&', '<': '<', '>': '>', '"': '"', "'": '&#39;' }[c]));
  const money = (n) => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(Number(n) || 0);
  const img = (p) => (typeof p === 'string' && /^(assets|uploads)\/[A-Za-z0-9_\-./]+$/.test(p) && !p.includes('..')) ? '../' + p : '../assets/img/placeholder.svg';
  const STATUS = { pendiente_pago: 'Pendiente de pago', pagado: 'Pagado', en_proceso: 'En proceso', enviado: 'Enviado', entregado: 'Entregado', cancelado: 'Cancelado', reembolsado: 'Reembolsado' };
  const pill = (s, label) => `<span class="pill ${esc(s)}">${esc(label || STATUS[s] || s)}</span>`;
  let CSRF = '', ME = null;
  const view = $('#view');

  async function api(path, { method = 'GET', body, form } = {}) {
    const o = { method, credentials: 'same-origin', headers: { Accept: 'application/json' } };
    if (method !== 'GET') o.headers['X-CSRF-Token'] = CSRF;
    if (form) o.body = form; else if (body !== undefined) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(body); }
    const r = await fetch('../api/admin/' + path, o);
    let d; try { d = await r.json(); } catch { d = { ok: false, error: 'Respuesta inválida (' + r.status + ')' }; }
    if (r.status === 401 && path !== 'login.php') { showLogin('Tu sesión expiró. Vuelve a entrar.'); throw new Error('Sesión expirada'); }
    if (r.status === 403 && d.must_change_password) { showPw(true); throw new Error(d.error); }
    if (!r.ok || !d.ok) throw Object.assign(new Error(d.error || 'Error'), { data: d });
    return d;
  }
  let tt; function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), 3500); }
  const err = (e) => toast('⚠️ ' + e.message);
  function modal(html) { $('#modal-body').innerHTML = html; $('#modal').hidden = false; const f = $('#modal-body input, #modal-body select, #modal-body textarea, #modal-body button'); if (f) f.focus(); return $('#modal-body'); }
  function closeModal() { $('#modal').hidden = true; $('#modal-body').innerHTML = ''; }
  $('.modal-x').addEventListener('click', closeModal);
  $('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal').hidden) closeModal(); });
  const formData = (f) => Object.fromEntries(new FormData(f));

  // ---------------- Sesión ----------------
  function showLogin(msg) { $('#app').hidden = true; $('#pw-view').hidden = true; $('#login-view').hidden = false; $('#login-msg').innerHTML = msg ? `<div class="msg warn">${esc(msg)}</div>` : ''; $('#login-form [name=username]').focus(); }
  function showPw(forced) { $('#pw-view').hidden = false; $('#login-view').hidden = true; $('#app').hidden = !!forced || $('#app').hidden; $('#pw-cancel').hidden = !!forced; $('#pw-why').textContent = forced ? 'Por seguridad debes reemplazar la contraseña temporal antes de continuar.' : 'Elige una contraseña nueva y robusta.'; }
  async function boot() {
    const r = await fetch('../api/admin/me.php', { credentials: 'same-origin' }).then((x) => x.json());
    CSRF = r.csrf;
    if (!r.logged) return showLogin();
    ME = r; if (r.must_change_password) return showPw(true);
    startApp();
  }
  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault(); const b = e.target.querySelector('button'); b.disabled = true;
    try {
      const d = await api('login.php', { method: 'POST', body: formData(e.target) });
      CSRF = d.csrf; ME = d; e.target.reset();
      if (d.must_change_password) showPw(true); else startApp();
    } catch (x) { $('#login-msg').innerHTML = `<div class="msg err">${esc(x.message)}</div>`; }
    b.disabled = false;
  });
  $('#pw-form').addEventListener('submit', async (e) => {
    e.preventDefault(); const d = formData(e.target);
    if (d.new !== d.confirm) { $('#pw-msg').innerHTML = '<div class="msg err">Las contraseñas no coinciden</div>'; return; }
    try { await api('change_password.php', { method: 'POST', body: { current: d.current, new: d.new } }); e.target.reset(); $('#pw-msg').innerHTML = ''; toast('Contraseña actualizada'); ME.must_change_password = false; startApp(); }
    catch (x) { $('#pw-msg').innerHTML = `<div class="msg err">${esc(x.message)}</div>`; }
  });
  $('#pw-cancel').addEventListener('click', () => { $('#pw-view').hidden = true; $('#app').hidden = false; });
  $('#btn-pw').addEventListener('click', () => showPw(false));
  $('#btn-logout').addEventListener('click', async () => { try { await api('logout.php', { method: 'POST' }); } catch {} location.reload(); });

  function startApp() {
    $('#login-view').hidden = true; $('#pw-view').hidden = true; $('#app').hidden = false;
    $('#who').textContent = '👤 ' + (ME.username || ''); if (ME.store_name) $('#store-name').textContent = ME.store_name;
    route();
  }
  const TABS = { dashboard, orders, products, esim, customers, messages, settings, paypal, audit };
  function route() {
    const t = (location.hash || '#dashboard').slice(1).split('/')[0];
    const fn = TABS[t] || dashboard;
    $$('#tabs a').forEach((a) => a.classList.toggle('active', a.dataset.tab === t));
    view.innerHTML = '<p class="muted">Cargando…</p>';
    fn().catch((e) => { view.innerHTML = `<div class="msg err">${esc(e.message)}</div>`; });
  }
  window.addEventListener('hashchange', () => { if (!$('#app').hidden) route(); });

  // ---------------- Dashboard ----------------
  function lineChart(series) {
    const W = 760, H = 240, P = 40; const max = Math.max(1, ...series.map((s) => s.total));
    const x = (i) => P + (i * (W - P * 2)) / Math.max(1, series.length - 1), y = (v) => H - P - (v / max) * (H - P * 2);
    const pts = series.map((s, i) => `${x(i).toFixed(1)},${y(s.total).toFixed(1)}`).join(' ');
    const ticks = [0, .5, 1].map((f) => `<line x1="${P}" x2="${W - P}" y1="${y(max * f)}" y2="${y(max * f)}" stroke="#e5ebf3"/><text x="${P - 6}" y="${y(max * f) + 4}" font-size="10" text-anchor="end" fill="#5A6B85">${Math.round(max * f)}</text>`).join('');
    const labels = series.map((s, i) => (i % Math.ceil(series.length / 8) === 0 ? `<text x="${x(i)}" y="${H - P + 16}" font-size="10" text-anchor="middle" fill="#5A6B85">${s.date.slice(5)}</text>` : '')).join('');
    const dots = series.map((s, i) => s.total ? `<circle cx="${x(i)}" cy="${y(s.total)}" r="3.5" fill="#E4002B"><title>${s.date}: ${money(s.total)} (${s.orders} pedidos)</title></circle>` : '').join('');
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Ventas por día">${ticks}<polygon points="${P},${H - P} ${pts} ${W - P},${H - P}" fill="rgba(47,164,231,.15)"/><polyline points="${pts}" fill="none" stroke="#0A4EA3" stroke-width="2.5"/>${dots}${labels}</svg>`;
  }
  function donut(by) {
    const cols = { pendiente_pago: '#F5B301', pagado: '#0A4EA3', en_proceso: '#2FA4E7', enviado: '#6C8EBF', entregado: '#0E9F6E', cancelado: '#E4002B', reembolsado: '#9B2C3F' };
    const ent = Object.entries(by); const tot = ent.reduce((a, [, n]) => a + +n, 0);
    if (!tot) return '<p class="muted">Sin pedidos todavía.</p>';
    let a0 = -Math.PI / 2, paths = '';
    ent.forEach(([k, n]) => { const a1 = a0 + (n / tot) * Math.PI * 2; const big = a1 - a0 > Math.PI ? 1 : 0;
      const p = (a) => `${(80 + 70 * Math.cos(a)).toFixed(2)},${(80 + 70 * Math.sin(a)).toFixed(2)}`;
      paths += n == tot ? `<circle cx="80" cy="80" r="70" fill="${cols[k] || '#999'}"/>` : `<path d="M80,80 L${p(a0)} A70,70 0 ${big} 1 ${p(a1)} Z" fill="${cols[k] || '#999'}"><title>${STATUS[k]}: ${n}</title></path>`; a0 = a1; });
    return `<svg viewBox="0 0 160 160" width="160" height="160" role="img" aria-label="Pedidos por estado">${paths}<circle cx="80" cy="80" r="40" fill="#fff"/><text x="80" y="86" text-anchor="middle" font-size="20" font-weight="700" fill="#062F66">${tot}</text></svg>
      <div>${ent.map(([k, n]) => `<div class="small"><span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${cols[k]}"></span> ${STATUS[k] || k}: <b>${n}</b></div>`).join('')}</div>`;
  }
  async function dashboard() {
    const d = await api('dashboard.php?days=30'); const k = d.kpis;
    const u = $('#unread'); u.hidden = !k.unread_messages; u.textContent = k.unread_messages;
    const maxTop = Math.max(1, ...d.top_products.map((t) => +t.total));
    view.innerHTML = `<h1>Dashboard</h1>
    <div class="kpis">
      <div class="kpi"><span>Ventas totales</span><b>${money(k.revenue)}</b></div>
      <div class="kpi"><span>Ventas últimos 30 días</span><b>${money(k.revenue_period)}</b></div>
      <div class="kpi"><span>Hoy</span><b>${money(k.revenue_today)}</b></div>
      <div class="kpi"><span>Pedidos pagados</span><b>${k.orders_paid}</b></div>
      <div class="kpi"><span>Ticket promedio</span><b>${money(k.avg_ticket)}</b></div>
      <div class="kpi ${k.pending_payment ? 'warn' : ''}"><span>Pendientes de pago</span><b>${k.pending_payment}</b></div>
      <div class="kpi ${k.pending_esim ? 'alert' : ''}"><span>eSIM por entregar</span><b>${k.pending_esim}</b></div>
      <div class="kpi"><span>Clientes</span><b>${k.customers}</b></div>
    </div>
    <div class="grid2"><div class="card"><h2 style="margin-top:0">Ventas por día (30 días)</h2>${lineChart(d.series)}</div>
    <div class="card"><h2 style="margin-top:0">Pedidos por estado</h2><div style="display:flex;gap:1rem;align-items:center;flex-wrap:wrap">${donut(d.by_status)}</div></div></div>
    <div class="grid2" style="margin-top:1rem"><div class="card"><h2 style="margin-top:0">Productos más vendidos</h2>${d.top_products.map((t) => `<div class="bar-row"><span>${esc(t.name)}</span><div class="bar" style="width:${(t.total / maxTop) * 100}%"></div><span class="num">${money(t.total)}</span></div>`).join('') || '<p class="muted">Sin ventas aún.</p>'}</div>
    <div class="card"><h2 style="margin-top:0">Inventario bajo</h2>${d.low_stock.map((p) => `<div class="small" style="display:flex;justify-content:space-between;padding:.2rem 0"><span>${esc(p.name)} <span class="muted">(${p.type === 'esim' ? 'códigos' : 'piezas'})</span></span><b style="color:${p.stock ? '#7a5200' : '#E4002B'}">${p.stock}</b></div>`).join('') || '<p class="muted">Todo en orden.</p>'}</div></div>
    <h2>Pedidos recientes</h2>${ordersTable(d.recent)}`;
  }

  // ---------------- Pedidos ----------------
  function ordersTable(rows) {
    if (!rows.length) return '<p class="muted">No hay pedidos.</p>';
    return `<div class="tbl-wrap"><table><thead><tr><th>Pedido</th><th>Cliente</th><th>Fecha</th><th>Estado</th><th class="num">Total</th><th></th></tr></thead><tbody>
      ${rows.map((o) => `<tr><td><b>${esc(o.order_number)}</b>${o.has_esim == 1 && o.esim_delivered == 0 && ['pagado', 'en_proceso'].includes(o.status) ? ' <span class="pill reservado">eSIM pendiente</span>' : ''}</td><td>${esc(o.customer_name)}<div class="muted small">${esc(o.customer_email || '')}</div></td><td class="small">${esc(o.created_at)}</td><td>${pill(o.status)}</td><td class="num">${money(o.total)}</td><td><a class="btn sm" href="#orders/${o.id}">Ver</a></td></tr>`).join('')}</tbody></table></div>`;
  }
  async function orders() {
    const id = location.hash.split('/')[1]; if (id) return orderDetail(+id);
    view.innerHTML = `<h1>Pedidos</h1><div class="toolbar"><input type="search" id="o-q" placeholder="Buscar número, nombre o correo" aria-label="Buscar"><select id="o-st" aria-label="Estado"><option value="">Todos los estados</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div><div id="o-list"></div>`;
    const load = async () => { const d = await api(`orders.php?q=${encodeURIComponent($('#o-q').value)}&status=${$('#o-st').value}`); $('#o-list').innerHTML = ordersTable(d.orders) + `<p class="muted small">${d.total} pedido(s)</p>`; };
    let t; $('#o-q').addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => load().catch(err), 300); });
    $('#o-st').addEventListener('change', () => load().catch(err));
    await load();
  }
  async function orderDetail(id) {
    const { order: o } = await api('orders.php?id=' + id);
    let addr = ''; try { const a = typeof o.shipping_address === 'string' ? JSON.parse(o.shipping_address) : o.shipping_address; if (a) addr = [`${a.street} ${a.ext_number}${a.int_number ? ' int. ' + a.int_number : ''}`, a.neighborhood, `CP ${a.zip}`, `${a.city}, ${a.state}`, a.references].filter(Boolean).join(', '); } catch { addr = o.shipping_address || ''; }
    const paid = ['pagado', 'en_proceso', 'enviado', 'entregado'].includes(o.status);
    const esimNeed = o.items.filter((i) => i.type === 'esim').reduce((a, i) => a + +i.quantity, 0);
    const delivered = o.esims.filter((e) => e.status === 'entregado').length;
    view.innerHTML = `<p><a href="#orders">← Pedidos</a></p><h1>Pedido ${esc(o.order_number)} ${pill(o.status)}</h1>
    <div class="grid2"><div>
      <div class="card"><h2 style="margin-top:0">Productos</h2><div class="tbl-wrap"><table><thead><tr><th>Producto</th><th>Tipo</th><th class="num">Precio</th><th class="num">Cant.</th><th class="num">Total</th></tr></thead><tbody>
      ${o.items.map((i) => `<tr><td>${esc(i.product_name)}</td><td>${i.type === 'esim' ? 'eSIM' : i.type === 'electronicos' ? 'Electrónicos' : 'Físico'}</td><td class="num">${money(i.unit_price)}</td><td class="num">${i.quantity}</td><td class="num">${money(i.line_total)}</td></tr>`).join('')}
      <tr><td colspan="4" class="num">Envío</td><td class="num">${money(o.shipping)}</td></tr><tr><td colspan="4" class="num"><b>Total</b></td><td class="num"><b>${money(o.total)} ${esc(o.currency)}</b></td></tr></tbody></table></div></div>
      ${esimNeed ? `<div class="card" style="margin-top:1rem"><h2 style="margin-top:0">eSIM (${delivered}/${esimNeed} entregadas)</h2>
        ${o.esims.length ? `<div class="tbl-wrap"><table><thead><tr><th>ICCID</th><th>Código</th><th>Estado</th><th>Entregada</th><th></th></tr></thead><tbody>${o.esims.map((e) => `<tr><td><code>${esc(e.iccid)}</code></td><td><code>${esc(e.activation_code)}</code></td><td>${pill(e.status)}</td><td class="small">${esc(e.delivered_at || '—')}</td><td><a class="btn sm" target="_blank" rel="noopener" href="../api/admin/esim.php?qr=${e.id}">QR</a></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Sin códigos asignados.</p>'}
        <p class="muted small">Los códigos reservados no se muestran al cliente hasta confirmar el pago.</p></div>` : ''}
      <div class="card" style="margin-top:1rem"><h2 style="margin-top:0">Pagos</h2>${o.payments.length ? o.payments.map((p) => `<div class="small">${esc(p.created_at)} · <b>${esc(p.method)}</b> · ${money(p.amount)} ${esc(p.currency)} · ref <code>${esc(p.provider_ref)}</code> · ${esc(p.status)} · por ${esc(p.created_by || '')}</div>`).join('') : '<p class="muted">Sin pagos registrados.</p>'}</div>
      <div class="card" style="margin-top:1rem"><details><summary>Historial / auditoría (${o.log.length})</summary>${o.log.map((l) => `<div class="small">${esc(l.created_at)} · <b>${esc(l.actor)}</b> · ${esc(l.action)} <span class="muted">${esc(l.details || '')}</span></div>`).join('')}</details></div>
    </div><div>
      <div class="card"><h2 style="margin-top:0">Acciones</h2><div class="actions" style="flex-direction:column;align-items:stretch">
        ${o.status === 'pendiente_pago' ? `<button class="btn green" data-act="mark_paid">✔ Marcar como pagado</button>` : ''}
        ${paid && esimNeed && delivered < esimNeed ? `<button class="btn primary" data-act="deliver">📲 Entregar eSIM ahora</button>` : ''}
        ${delivered ? `<button class="btn" data-act="resend">✉️ Reenviar eSIM por correo</button>` : ''}
        ${paid ? `<label>Cambiar estado<select id="st-new">${['en_proceso', 'enviado', 'entregado', 'reembolsado'].map((s) => `<option value="${s}" ${s === o.status ? 'selected' : ''}>${STATUS[s]}</option>`).join('')}</select></label><button class="btn" data-act="status">Guardar estado</button>` : ''}
        ${!['cancelado', 'reembolsado', 'entregado', 'enviado'].includes(o.status) ? `<button class="btn red" data-act="cancel">Cancelar pedido</button>` : ''}
      </div></div>
      <div class="card" style="margin-top:1rem"><h2 style="margin-top:0">Cliente</h2><p><b>${esc(o.customer_name)}</b><br><a href="mailto:${esc(o.customer_email)}">${esc(o.customer_email)}</a><br>${esc(o.customer_phone || '')}</p>
        ${addr ? `<p class="small"><b>Envío:</b> ${esc(addr)}</p>` : ''}<p class="small"><b>Método:</b> ${esc(o.payment_method)} · <b>Creado:</b> ${esc(o.created_at)}${o.paid_at ? ` · <b>Pagado:</b> ${esc(o.paid_at)}` : ''}</p>
        ${o.notes ? `<p class="small"><b>Nota del cliente:</b> ${esc(o.notes)}</p>` : ''}
        <label>Enlace privado del cliente<input readonly value="${esc(o.customer_link)}" onclick="this.select()"></label></div>
      <form class="card" style="margin-top:1rem" id="notes-f"><label>Guía de rastreo<input name="tracking" value="${esc(o.tracking_number || '')}" maxlength="100"></label><label style="margin-top:.6rem">Notas internas<textarea name="admin_notes" rows="3">${esc(o.admin_notes || '')}</textarea></label><button class="btn sm" style="margin-top:.6rem">Guardar notas</button></form>
    </div></div>`;
    view.addEventListener('click', async function h(e) {
      const b = e.target.closest('[data-act]'); if (!b) return;
      const act = b.dataset.act; const body = { id, action: act };
      if (act === 'mark_paid') { const ref = prompt(`Confirma que recibiste ${money(o.total)}.\nReferencia del pago (opcional):`, ''); if (ref === null) return; body.reference = ref; }
      if (act === 'cancel') { const r = prompt('Motivo de la cancelación (se liberará el inventario reservado):', ''); if (r === null) return; body.reason = r; }
      if (act === 'status') { body.status = $('#st-new').value; if (body.status === o.status) return; }
      b.disabled = true;
      try { await api('orders.php', { method: 'POST', body }); toast('Actualizado'); orderDetail(id); } catch (x) { err(x); b.disabled = false; }
    }, { once: true });
    $('#notes-f').addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await api('orders.php', { method: 'POST', body: { id, action: 'notes', ...formData(e.target) } }); toast('Notas guardadas'); } catch (x) { err(x); }
    });
  }

  // ---------------- Productos ----------------
  let META = { categories: [], companies: [] };
  async function products() {
    const d = await api('products.php'); META = d;
    view.innerHTML = `<h1>Productos</h1><div class="toolbar"><button class="btn primary" id="p-new">+ Nuevo producto</button><button class="btn ghost" id="p-cat">+ Categoría</button><button class="btn ghost" id="p-comp">+ Compañía</button><input type="search" id="p-q" placeholder="Filtrar…" aria-label="Filtrar productos"></div>
    <div class="tbl-wrap"><table><thead><tr><th></th><th>Producto</th><th>Tipo</th><th>Compañía</th><th class="num">Precio</th><th class="num">Inventario</th><th>Activo</th><th></th></tr></thead><tbody id="p-body">
    ${d.products.map((p) => `<tr data-id="${p.id}" data-name="${esc((p.name + ' ' + p.company + ' ' + p.category).toLowerCase())}"><td><img class="thumb" src="${esc(img(p.image))}" alt=""></td><td><b>${esc(p.name)}</b>${p.is_example == 1 ? ' <span class="pill reservado">EJEMPLO</span>' : ''}${p.featured == 1 ? ' ⭐' : ''}<div class="muted small">${esc(p.category)}</div></td><td>${p.type === 'esim' ? 'eSIM' : p.type === 'electronicos' ? 'Electrónicos' : 'Físico'}</td><td>${esc(p.company)}</td>
      <td class="num"><input type="number" step="0.01" min="0.01" value="${p.price}" data-quick="price" style="width:100px" aria-label="Precio"></td>
      <td class="num">${['fisico','electronicos'].includes(p.type) ? `<input type="number" min="0" value="${p.stock}" data-quick="stock" style="width:80px" aria-label="Stock">` : `<a href="#esim" title="Códigos disponibles">${p.inventory} códigos</a>`}</td>
      <td><input type="checkbox" data-quick="active" ${p.active == 1 ? 'checked' : ''} aria-label="Activo"></td>
      <td><button class="btn sm" data-edit>Editar</button> <button class="btn sm red" data-del>Eliminar</button></td></tr>`).join('')}</tbody></table></div>
    <p class="muted small">Inventario eSIM = códigos disponibles (se agregan en “Códigos eSIM”). Inventario físico = piezas en stock.</p>`;
    $('#p-new').onclick = () => productForm(null);
    $('#p-cat').onclick = async () => { const n = prompt('Nombre de la nueva categoría:'); if (n) try { await api('products.php', { method: 'POST', body: { action: 'category', name: n } }); toast('Categoría creada'); products(); } catch (x) { err(x); } };
    $('#p-comp').onclick = async () => { const n = prompt('Nombre de la nueva compañía:'); if (n) try { await api('products.php', { method: 'POST', body: { action: 'company', name: n } }); toast('Compañía creada'); products(); } catch (x) { err(x); } };
    $('#p-q').addEventListener('input', (e) => { const q = e.target.value.toLowerCase(); $$('#p-body tr').forEach((tr) => tr.hidden = q && !tr.dataset.name.includes(q)); });
    $('#p-body').addEventListener('change', async (e) => {
      const inp = e.target.closest('[data-quick]'); if (!inp) return; const id = +inp.closest('tr').dataset.id; const f = inp.dataset.quick;
      const v = inp.type === 'checkbox' ? (inp.checked ? 1 : 0) : inp.value;
      try { await api('products.php', { method: 'POST', body: { action: 'quick', id, [f]: v } }); toast('Guardado'); } catch (x) { err(x); }
    });
    $('#p-body').addEventListener('click', async (e) => {
      const id = +e.target.closest('tr')?.dataset.id; if (!id) return;
      if (e.target.closest('[data-edit]')) productForm(id);
      if (e.target.closest('[data-del]') && confirm('¿Eliminar este producto? Si tiene pedidos o códigos se desactivará en su lugar.')) {
        try { const r = await api('products.php', { method: 'POST', body: { action: 'delete', id } }); toast(r.message || 'Eliminado'); products(); } catch (x) { err(x); }
      }
    });
  }
  async function productForm(id) {
    const p = id ? (await api('products.php?id=' + id)).product : { type: 'esim', active: 1, available: 1, price: '', stock: 0, images: [] };
    const opt = (list, sel) => list.map((x) => `<option value="${x.id}" ${+sel === +x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
    const m = modal(`<h2 style="margin-top:0">${id ? 'Editar' : 'Nuevo'} producto</h2><div id="pf-msg"></div>
    <form id="pf" class="form-grid">
      <label class="full">Nombre *<input name="name" required minlength="3" maxlength="180" value="${esc(p.name || '')}"></label>
      <label>Slug (URL)<input name="slug" maxlength="200" value="${esc(p.slug || '')}" placeholder="se genera solo"></label>
      <label>Tipo *<select name="type"><option value="esim" ${p.type === 'esim' ? 'selected' : ''}>eSIM (inventario = códigos)</option><option value="fisico" ${p.type === 'fisico' ? 'selected' : ''}>Chip físico (inventario = stock)</option><option value="electronicos" ${p.type === 'electronicos' ? 'selected' : ''}>Electrónicos (inventario = stock)</option></select></label>
      <label>Categoría *<select name="category_id" required>${opt(META.categories, p.category_id)}</select></label>
      <label>Compañía *<select name="company_id" required>${opt(META.companies, p.company_id)}</select></label>
      <label>Precio MXN *<input name="price" type="number" step="0.01" min="0.01" required value="${esc(p.price)}"></label>
      <label>Precio anterior (tachado)<input name="compare_price" type="number" step="0.01" min="0" value="${esc(p.compare_price ?? '')}"></label>
      <label>Stock físico<input name="stock" type="number" min="0" value="${esc(p.stock)}"></label>
      <label class="full">Descripción corta<input name="short_description" maxlength="300" value="${esc(p.short_description || '')}"></label>
      <label class="full">Descripción<textarea name="description" rows="5">${esc(p.description || '')}</textarea></label>
      <div class="full" style="display:flex;gap:1.2rem;flex-wrap:wrap">
        <label class="inline"><input type="checkbox" name="active" ${p.active == 1 ? 'checked' : ''}> Activo (visible)</label>
        <label class="inline"><input type="checkbox" name="available" ${p.available == 1 ? 'checked' : ''}> Disponible para venta</label>
        <label class="inline"><input type="checkbox" name="featured" ${p.featured == 1 ? 'checked' : ''}> Destacado</label>
        <label class="inline"><input type="checkbox" name="is_example" ${p.is_example == 1 ? 'checked' : ''}> Producto de ejemplo</label></div>
      <div class="full"><button class="btn primary">Guardar</button></div>
    </form>
    ${id ? `<h2>Fotos</h2><p class="muted small">JPG, PNG o WEBP · máx. 3 MB. La primera es la principal.</p><div class="imgs" id="pf-imgs">${p.images.map((i, n) => `<figure data-img="${i.id}"><img src="${esc(img(i.path))}" alt=""><div class="actions" style="justify-content:center">${n ? '<button class="btn sm" data-primary>Principal</button>' : '<span class="pill pagado">Principal</span>'}<button class="btn sm red" data-imgdel>✕</button></div></figure>`).join('') || '<p class="muted">Sin fotos.</p>'}</div>
      <form id="pf-up" class="toolbar" style="margin-top:.6rem"><input type="file" name="image" accept="image/jpeg,image/png,image/webp" required aria-label="Imagen"><button class="btn">Subir foto</button></form>
      ${p.type === 'esim' ? `<p class="small">Códigos: ${Object.entries(p.esim_counts || {}).map(([k, v]) => `${k}: <b>${v}</b>`).join(' · ') || 'ninguno'} — <a href="#esim" onclick="document.getElementById('modal').hidden=true">administrar códigos</a></p>` : ''}` : '<p class="muted small">Guarda el producto para poder subir fotos.</p>'}`);
    $('#pf', m).addEventListener('submit', async (e) => {
      e.preventDefault(); const f = e.target, d = formData(f);
      // Validación básica
      if (!d.name || d.name.trim().length < 3) { $('#pf-msg').innerHTML = '<div class="msg err">El nombre debe tener al menos 3 caracteres</div>'; return; }
      if (!d.type || !['esim','fisico','electronicos'].includes(d.type)) { $('#pf-msg').innerHTML = '<div class="msg err">Selecciona un tipo válido</div>'; return; }
      if (!d.category_id || !d.company_id) { $('#pf-msg').innerHTML = '<div class="msg err">Selecciona categoría y compañía</div>'; return; }
      const price = parseFloat(d.price);
      if (isNaN(price) || price <= 0) { $('#pf-msg').innerHTML = '<div class="msg err">El precio debe ser mayor a 0</div>'; return; }
      ['active', 'available', 'featured', 'is_example'].forEach((k) => { d[k] = f.elements[k].checked ? 1 : 0; });
      try { const r = await api('products.php', { method: 'POST', body: { action: id ? 'update' : 'create', id, ...d } }); toast('Producto guardado'); products(); productForm(r.id); }
      catch (x) { $('#pf-msg').innerHTML = `<div class="msg err">${esc(x.message)}</div>`; }
    });
    if (!id) return;
    $('#pf-up', m).addEventListener('submit', async (e) => {
      e.preventDefault(); const fd = new FormData(e.target); fd.append('product_id', id); fd.append('action', 'upload');
      try { await api('images.php', { method: 'POST', form: fd }); toast('Foto subida'); productForm(id); products(); } catch (x) { err(x); }
    });
    $('#pf-imgs', m).addEventListener('click', async (e) => {
      const fig = e.target.closest('[data-img]'); if (!fig) return; const imgId = +fig.dataset.img;
      const action = e.target.closest('[data-imgdel]') ? 'delete' : e.target.closest('[data-primary]') ? 'primary' : null; if (!action) return;
      if (action === 'delete' && !confirm('¿Eliminar foto?')) return;
      try { await api('images.php', { method: 'POST', body: { action, id: imgId } }); productForm(id); products(); } catch (x) { err(x); }
    });
  }

  // ---------------- Códigos eSIM ----------------
  async function esim() {
    const d = await api('esim.php');
    view.innerHTML = `<h1>Códigos eSIM</h1><div class="toolbar"><button class="btn primary" id="e-add">+ Agregar códigos</button><input type="search" id="e-q" placeholder="Buscar ICCID o código" aria-label="Buscar"><select id="e-st" aria-label="Estado"><option value="">Todos</option><option value="disponible">Disponible</option><option value="reservado">Reservado</option><option value="entregado">Entregado</option></select></div><div id="e-list"></div>`;
    const load = async () => {
      const r = await api(`esim.php?q=${encodeURIComponent($('#e-q').value)}&status=${$('#e-st').value}`);
      $('#e-list').innerHTML = r.codes.length ? `<div class="tbl-wrap"><table><thead><tr><th>Producto</th><th>ICCID</th><th>Código</th><th>Estado</th><th>Pedido</th><th></th></tr></thead><tbody>${r.codes.map((c) => `<tr><td>${esc(c.product_name)}</td><td><code>${esc(c.iccid)}</code></td><td><code>${esc(c.activation_code)}</code></td><td>${pill(c.status)}</td><td class="small">${c.order_number ? `<a href="#orders/${c.order_id}">${esc(c.order_number)}</a>` : '—'}</td><td>${c.status === 'disponible' ? `<button class="btn sm red" data-edel="${c.id}">Eliminar</button>` : ''}</td></tr>`).join('')}</tbody></table></div><p class="muted small">${r.total} código(s)</p>` : '<p class="muted">No hay códigos.</p>';
    };
    let t; $('#e-q').addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => load().catch(err), 300); });
    $('#e-st').addEventListener('change', () => load().catch(err));
    $('#e-add').onclick = () => {
      const m = modal(`<h2 style="margin-top:0">Agregar códigos eSIM</h2><form id="ef" class="form-grid"><label class="full">Producto<select name="product_id" required>${d.products.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></label><label class="full">Códigos (uno por línea: ICCID,código_activación o solo código)<textarea name="codes" rows="10" required placeholder="89001234567890123456,LPA:1$smdp.example.com$ABC123"></textarea></label><div class="full"><button class="btn primary">Agregar</button></div></form>`);
      $('#ef', m).addEventListener('submit', async (e) => {
        e.preventDefault();
        try { const r = await api('esim.php', { method: 'POST', body: formData(e.target) }); toast(`${r.added} agregado(s)` + (r.duplicates ? `, ${r.duplicates} duplicados` : '')); closeModal(); esim(); } catch (x) { err(x); }
      });
    };
    $('#e-list').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-edel]'); if (!b || !confirm('¿Eliminar este código?')) return;
      try { await api('esim.php', { method: 'POST', body: { action: 'delete', id: +b.dataset.edel } }); toast('Eliminado'); load(); } catch (x) { err(x); }
    });
    await load();
  }

  // ---------------- Clientes ----------------
  async function customers() {
    const d = await api('customers.php');
    view.innerHTML = `<h1>Clientes</h1><div class="toolbar"><input type="search" id="c-q" placeholder="Buscar nombre o correo" aria-label="Buscar"></div><div id="c-list"></div>`;
    const render = (rows) => { $('#c-list').innerHTML = rows.length ? `<div class="tbl-wrap"><table><thead><tr><th>Nombre</th><th>Correo</th><th>Teléfono</th><th class="num">Pedidos</th><th class="num">Total gastado</th><th>Último</th></tr></thead><tbody>${rows.map((c) => `<tr><td>${esc(c.name)}</td><td>${esc(c.email)}</td><td>${esc(c.phone || '')}</td><td class="num">${c.orders}</td><td class="num">${money(c.spent)}</td><td class="small">${esc(c.last_order || '')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Sin clientes.</p>'; };
    render(d.customers);
    $('#c-q').addEventListener('input', (e) => { const q = e.target.value.toLowerCase(); render(d.customers.filter((c) => (c.name + c.email).toLowerCase().includes(q))); });
  }

  // ---------------- Mensajes ----------------
  async function messages() {
    const d = await api('messages.php');
    view.innerHTML = `<h1>Mensajes de contacto</h1><div id="m-list">${d.messages.length ? d.messages.map((m) => `<div class="card" style="margin-bottom:.8rem"><div style="display:flex;justify-content:space-between;gap:1rem"><div><b>${esc(m.name)}</b> <span class="muted small">${esc(m.email)} · ${esc(m.created_at)}</span>${m.read == 0 ? ' <span class="pill reservado">nuevo</span>' : ''}</div><button class="btn sm" data-mread="${m.id}" ${m.read == 1 ? 'disabled' : ''}>Marcar leído</button></div><p style="margin:.5rem 0 0">${esc(m.message)}</p></div>`).join('') : '<p class="muted">Sin mensajes.</p>'}</div>`;
    $('#m-list').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-mread]'); if (!b) return;
      try { await api('messages.php', { method: 'POST', body: { id: +b.dataset.mread } }); toast('Marcado'); messages(); } catch (x) { err(x); }
    });
  }

  // ---------------- Configuración ----------------
  async function settings() {
    const { settings: s } = await api('settings.php');
    const f = (k, label, type = 'text') => `<label>${label}<input name="${k}" type="${type}" value="${esc(s[k] || '')}"></label>`;
    view.innerHTML = `<h1>Configuración de la tienda</h1><form id="sf" class="card"><div class="form-grid">
      ${f('store_name', 'Nombre de la tienda')}${f('store_email', 'Correo de contacto', 'email')}${f('whatsapp', 'WhatsApp')}${f('address', 'Dirección')}
      ${f('shipping_flat', 'Envío fijo MXN', 'number')}${f('free_shipping_from', 'Envío gratis desde MXN', 'number')}
      <label class="inline full"><input type="checkbox" name="manual_enabled" ${s.manual_enabled == 1 ? 'checked' : ''}> Permitir pago por transferencia SPEI</label>
    </div><h2 style="margin-top:1.2rem">Correo (mail())</h2><div class="form-grid">${f('mail_from', 'Remitente (From)', 'email')}${f('mail_from_name', 'Nombre del remitente')}${f('notify_email', 'Notificar pedidos/mensajes a', 'email')}</div><p class="muted small">El envío usa mail() de PHP; depende de la configuración de tu hosting.</p>
    <p><button class="btn primary">Guardar configuración</button></p></form>`;
    $('#sf').addEventListener('submit', async (e) => {
      e.preventDefault(); const d = formData(e.target); d.manual_enabled = e.target.manual_enabled.checked ? '1' : '0';
      try { await api('settings.php', { method: 'POST', body: { settings: d } }); toast('Configuración guardada'); $('#store-name').textContent = d.store_name; } catch (x) { err(x); }
    });
  }
  async function paypal() {
    const { paypal: p } = await api('paypal.php');
    view.innerHTML = `<h1>PayPal</h1><div class="msg info">Usa credenciales de una app REST de <a href="https://developer.paypal.com/dashboard/applications" target="_blank" rel="noopener">developer.paypal.com</a>. Prueba primero en <b>Sandbox</b>. El Secret se guarda cifrado y nunca se envía al navegador.</div>
    <form class="card" id="ppf"><div class="form-grid">
      <label class="inline full"><input type="checkbox" name="enabled" ${p.enabled ? 'checked' : ''}> Habilitar PayPal en el checkout</label>
      <label>Modo<select name="mode"><option value="sandbox" ${p.mode === 'sandbox' ? 'selected' : ''}>Sandbox (pruebas)</option><option value="live" ${p.mode === 'live' ? 'selected' : ''}>Live (producción)</option></select></label>
      <label>Client ID<input name="client_id" value="${esc(p.client_id)}" maxlength="200" autocomplete="off"></label>
      <label>Secret ${p.secret_set ? `<span class="muted small">(guardado: ${esc(p.secret_hint)})</span>` : '<span class="muted small">(no configurado)</span>'}<input name="secret" type="password" autocomplete="new-password" placeholder="${p.secret_set ? 'Dejar vacío para conservar' : 'Pega el secret'}"></label>
      <label>Webhook ID (opcional)<input name="webhook_id" value="${esc(p.webhook_id)}" maxlength="100"></label>
      <label class="full">URL del webhook (configúrala en PayPal con el evento PAYMENT.CAPTURE.COMPLETED)<input readonly value="${esc(p.webhook_url)}" onclick="this.select()"></label>
      ${p.secret_set ? '<label class="inline full"><input type="checkbox" name="clear_secret"> Borrar secret guardado</label>' : ''}
    </div><div class="actions" style="margin-top:.8rem"><button class="btn primary">Guardar</button><button class="btn" type="button" id="pp-test">Probar conexión</button></div><div id="pp-msg"></div></form>`;
    $('#ppf').addEventListener('submit', async (e) => {
      e.preventDefault(); const f = e.target, d = formData(f); d.enabled = f.enabled.checked; d.clear_secret = f.clear_secret ? f.clear_secret.checked : false;
      try { await api('paypal.php', { method: 'POST', body: d }); toast('PayPal guardado'); paypal(); } catch (x) { $('#pp-msg').innerHTML = `<div class="msg err">${esc(x.message)}</div>`; }
    });
    $('#pp-test').onclick = async () => { try { const r = await api('paypal.php', { method: 'POST', body: { action: 'test' } }); $('#pp-msg').innerHTML = `<div class="msg ok">${esc(r.message)}</div>`; } catch (x) { $('#pp-msg').innerHTML = `<div class="msg err">${esc(x.message)}</div>`; } };
  }

  boot().catch((e) => { document.body.insertAdjacentHTML('afterbegin', `<div class="msg err">No se pudo conectar con la API: ${esc(e.message)}</div>`); });
})();
