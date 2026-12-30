import * as db from './db.js';
import * as L from './logic.js';
import * as N from './native.js';
import { parseDocument, matchService, findAccount, suggestName } from './parse.js';

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const today = () => L.toISO(new Date());
const FREQ = { 1: 'Mensual', 2: 'Bimestral', 3: 'Trimestral', 6: 'Semestral', 12: 'Anual', 0: 'Una sola vez' };
const METHODS = ['Transferencia', 'PSE / en línea', 'Tarjeta', 'Efectivo', 'Débito automático', 'Otro'];

let services = [], payments = [], hour = 9, lastBackup = null;
let year = today().slice(0, 4);
let backTo = null; // pantalla a la que vuelve la ventana abierta
let scanFor = null; // servicio desde el que se pidió leer una foto
let tab = 'home', month = today().slice(0, 7);
let viewMonth = today().slice(0, 7); // mes que se está revisando en el inicio

// Carga los datos, convierte los antiguos y recalcula lo pendiente de cada servicio.
async function load() {
  [services, payments] = await Promise.all([db.all('services'), db.all('payments')]);
  for (const [i, stored] of services.entries()) {
    const { service, payments: own } = L.migrate(stored, payments);
    for (const p of own) {
      const old = payments.find((o) => o.id === p.id);
      if (!old.month || old.bill) {
        payments[payments.indexOf(old)] = p;
        await db.put('payments', p);
      }
    }
    services[i] = L.recompute(service, payments);
    if (JSON.stringify(services[i]) !== JSON.stringify(stored)) await db.put('services', services[i]);
  }
  hour = (await db.get('settings', 'hour'))?.value ?? 9;
  lastBackup = (await db.get('settings', 'lastBackup'))?.value ?? null;
}

async function changed() {
  await load();
  render();
  await N.schedule(notices()).catch(fail);
}

function notices() {
  const list = L.reminders(services, new Date(), hour);
  if (services.length) {
    let at = L.fromISO(L.addDays(lastBackup || today(), 30), hour);
    if (at <= new Date()) at = L.fromISO(L.addDays(today(), 1), hour);
    list.push({ id: 99999, at, title: 'Copia de seguridad', body: 'Guarda una copia de tus pagos en Mis Servicios › Ajustes.' });
  }
  return list;
}

function fail(e) {
  console.error(e);
  alert('No se pudo completar la acción: ' + (e?.message || e));
}

/* ---------- Pantallas ---------- */

// Sin día límite no hay recordatorios de los meses que vienen.
const noDay = (s) => !s.dueDay && s.every !== 0;
const dayNotice = (s) => `<div class="notice">⚠️ <b>${esc(s.name)}</b> no tiene día límite: no te podré avisar.<button type="button" data-act="setDay" data-id="${s.id}">Poner día</button></div>`;
const dayWarnings = () => services.filter(noDay).map(dayNotice).join('');

function dayForm(s, back) {
  sheet(`Día límite · ${s.name}`, field('¿Qué día del mes vence?', 'dueDay', '', 'type="number" min="1" max="31" inputmode="numeric" required'),
    (d) => db.put('services', { ...s, dueDay: Number(d.get('dueDay')) }), back);
}

// Con `m` la tarjeta corresponde a un mes distinto al actual y abre ese mes.
function card(s, m = null) {
  const st = m ? { key: 'soon', text: s.nextDue ? 'Pendiente · vence' : 'Pendiente · falta la factura' } : L.status(s, today());
  const open = m ? `data-act="month" data-id="${s.id}|${m}"` : `data-act="detail" data-id="${s.id}"`;
  const paying = m ? `data-act="addPayment" data-id="${s.id}|${m}"` : `data-act="pay" data-id="${s.id}"`;
  return `<article class="card ${st.key}">
    <button class="main" ${open}>
      <strong>${esc(s.name)}</strong>
      <span class="amount">${L.amountDue(s) ? L.money(L.amountDue(s)) : ''}</span>
      <small>${st.text}${s.nextDue ? (m ? ' ' : ' · ') + L.showDate(s.nextDue) : ''}${s.bill ? ' · 🧾 factura' : ''}</small>
    </button>
    ${s.nextMonth ? `<button class="pay" ${paying}>Pagar</button>` : ''}
  </article>`;
}

function paidCard(p) {
  return `<article class="card ok"><button class="main" data-act="month" data-id="${p.serviceId}|${p.month}">
    <strong>✅ ${esc(p.serviceName)}</strong><span class="amount">${L.money(p.amount)}</span>
    <small>${p.covers ? 'Pagado' : 'Abono'} el ${L.showDate(p.date)}</small>
  </button></article>`;
}

function home() {
  const current = today().slice(0, 7);
  const other = viewMonth === current ? null : viewMonth;
  const b = L.monthBoard(services, payments, today(), viewMonth);
  const group = (title, list, draw) => (list.length ? `<h2>${title}</h2>${list.map(draw).join('')}` : '');
  return `<div class="months">
      <button data-act="shiftMonth" data-id="-1" aria-label="Mes anterior">‹</button>
      <input type="month" id="view-month" value="${viewMonth}" aria-label="Mes que se está revisando">
      <button data-act="shiftMonth" data-id="1" aria-label="Mes siguiente">›</button>
    </div>
    ${other ? '<button class="wide" data-act="thisMonth">Volver al mes actual</button>' : ''}
    <section class="totals">
      <div><small>Falta por pagar (${b.pending.length})</small><b>${b.unknown && !b.pendingTotal ? 'Sin valor' : L.money(b.pendingTotal)}</b>${b.unknown ? `<small>${b.unknown} sin valor todavía</small>` : ''}</div>
      <div><small>Pagado (${b.paid.length})</small><b>${L.money(b.paidTotal)}</b></div>
    </section>
    ${services.length ? '' : '<p class="empty">Aún no hay servicios.<br>Toca <b>＋ Servicio</b> para agregar cada uno (luz, agua, gas, internet…), o <b>📷 Leer foto o factura</b>.</p>'}
    ${services.length && !b.pending.length ? `<p class="empty">${b.paid.length ? '🎉 No hay pagos pendientes en este mes.' : 'No hay registros en este mes.'}</p>` : ''}
    ${dayWarnings()}
    ${L.backupDue(lastBackup, payments, today()) ? '<div class="notice">💾 Hace tiempo que no guardas una copia de tus datos.<button data-act="backup">Guardar copia</button></div>' : ''}
    ${group('Pendiente', b.pending, (s) => card(s, other))}
    ${group('Pagado', b.paid, paidCard)}
    <label class="fab scan" for="scan">📷 Leer foto o factura</label>
    <button class="fab" data-act="new">＋ Servicio</button>`;
}

// Cada servicio aparece una sola vez; al tocarlo se abre su carpeta.
function list() {
  const sorted = [...services].sort((a, b) => a.name.localeCompare(b.name));
  return `${sorted.length ? sorted.map((s) => card(s)).join('') : '<p class="empty">Aún no hay servicios.</p>'}
    <button class="fab" data-act="new">＋ Servicio</button>`;
}

function history() {
  const { list, total } = L.monthSummary(payments, month);
  return `<label>Mes <input type="month" id="month" value="${month}"></label>
    <section class="totals"><div><small>Total del mes</small><b>${L.money(total)}</b></div></section>
    ${list.length ? '<button class="wide" data-act="shareMonth">Compartir resumen</button>' : '<p class="empty">No hay pagos en este mes.</p>'}
    ${list.map((p) => `<article class="card"><button class="main" data-act="payment" data-id="${p.id}">
      <strong>${esc(p.serviceName)}</strong><span class="amount">${L.money(p.amount)}</span>
      <small>${L.showDate(p.date)} · ${esc(p.method)}${p.files.length ? ' · 📎 ' + p.files.length : ''}</small>
    </button></article>`).join('')}
    ${yearBlock()}`;
}

function yearBlock() {
  const y = L.yearSummary(payments, year);
  return `<h2>Resumen del año</h2>
    <label>Año <input type="number" id="year" value="${year}" min="2000" max="2100" inputmode="numeric"></label>
    <section class="totals"><div><small>Pagado en ${year}</small><b>${L.money(y.total)}</b></div></section>
    ${y.rows.map((r) => `<div class="bar"><span>${esc(r.name)}</span><i><u style="width:${Math.round((r.total / y.rows[0].total) * 100)}%"></u></i><b>${L.money(r.total)}</b></div>`).join('')}`;
}

function settings() {
  return `<h2>Recordatorios</h2>
    <label>Hora de los avisos <select id="hour">${Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${h === hour ? 'selected' : ''}>${L.pad(h)}:00</option>`).join('')}</select></label>
    <button class="wide" data-act="allow">Activar y probar notificaciones</button>
    <p>Versión ${esc(__VERSION__)}</p>
    <h2>Copia de seguridad</h2>
    <p>Los datos solo están en este celular. Guarda una copia de vez en cuando (por ejemplo, envíatela por correo o súbela a Drive).</p>
    <button class="wide" data-act="backup">Crear copia de seguridad</button>
    <label class="wide file" for="restore">Restaurar una copia</label>`;
}

function render() {
  $('#view').innerHTML = { home, list, history, settings }[tab]();
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
}

/* ---------- Ventanas ---------- */

function sheet(title, html, onSubmit, back = null) {
  backTo = back;
  const el = $('#sheet');
  el.innerHTML = `<form><header><button type="button" data-act="close" aria-label="Cerrar">✕</button><h1>${esc(title)}</h1></header>${html}
    ${onSubmit ? '<button type="submit" class="wide primary">Guardar</button>' : ''}</form>`;
  el.hidden = false;
  el.scrollTop = 0;
  const form = $('form', el);
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const btn = $('[type=submit]', form);
    if (btn.disabled) return;
    btn.disabled = true;
    try { await onSubmit(new FormData(form), form); hide(); await changed(); back?.(); } catch (e) { btn.disabled = false; fail(e); }
  };
}
const hide = () => { $('#sheet').hidden = true; backTo = null; };
function close() {
  const back = backTo;
  hide();
  back?.();
}

const field = (label, name, value = '', attrs = '') =>
  `<label>${label}<input name="${name}" value="${esc(value)}" ${attrs}></label>`;
const options = (list, selected) =>
  list.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(selected) ? 'selected' : ''}>${esc(t)}</option>`).join('');
const attach = (label) => `<label>${label}<input type="file" name="files" accept="image/*,application/pdf" multiple></label>`;

// Reduce las fotos grandes para no llenar el celular.
async function shrink(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  const img = await createImageBitmap(file);
  const k = Math.min(1, 1800 / Math.max(img.width, img.height));
  if (k === 1 && file.size < 1e6) return file;
  const c = Object.assign(document.createElement('canvas'), { width: img.width * k, height: img.height * k });
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
}

async function saveFiles(list) {
  const ids = [];
  for (const f of list) {
    const source = f.blob || f;
    if (!source.size) continue;
    const blob = await shrink(source);
    const name = blob === source ? f.name : f.name.replace(/\.\w+$/, '') + '.jpg';
    const id = db.uid();
    await db.put('files', { id, name, type: blob.type, blob });
    ids.push(id);
  }
  return ids;
}
const getFiles = async (ids = []) => (await Promise.all(ids.map((id) => db.get('files', id)))).filter(Boolean);
const removeFiles = (ids = []) => Promise.all(ids.map((id) => db.del('files', id)));
const removable = (ids = []) =>
  ids.map((id, i) => `<div class="file-row"><button type="button" data-act="file" data-id="${id}">📎 Ver archivo ${i + 1}</button><label class="check"><input type="checkbox" name="drop" value="${id}">Quitar</label></div>`).join('');
const fileList = (ids = []) =>
  ids.map((id, i) => `<button type="button" class="wide" data-act="file" data-id="${id}">📎 Ver archivo ${i + 1}</button>`).join('');

function serviceForm(s = {}) {
  sheet(s.id ? 'Editar servicio' : 'Nuevo servicio', `
    ${s.id ? '' : '<label class="wide file" for="scan">📷 Crearlo desde una factura o comprobante</label>'}
    ${field('Nombre', 'name', s.name, 'required placeholder="Ej.: Energía"')}
    ${field('Día límite de pago de cada mes (si lo sabes)', 'dueDay', s.dueDay || '', 'type="number" min="1" max="31" inputmode="numeric"')}
    <details><summary>Más opciones</summary>
    ${field('Empresa o número de cuenta', 'account', s.account)}
    <label>Se paga<select name="every">${options([1, 2, 3, 6, 12, 0].map((k) => [k, FREQ[k]]), s.every ?? 1)}</select></label>
    ${field('Avisarme con anticipación (días)', 'remindDays', s.remindDays ?? 3, 'type="number" min="0" max="30" required')}
    </details>`,
  async (d) => {
    const dueDay = Number(d.get('dueDay')) || null;
    const changedDay = dueDay !== (s.dueDay || null);
    const name = d.get('name').trim();
    const id = s.id || db.uid();
    for (const p of payments.filter((p) => p.serviceId === id)) await db.put('payments', { ...p, serviceName: name });
    await db.put('services', { ...s, id, name, dueDay, records: s.records || [], from: changedDay ? null : s.from,
      since: changedDay ? s.nextMonth || s.since || today().slice(0, 7) : s.since || today().slice(0, 7),
      account: d.get('account').trim(), every: Number(d.get('every')), remindDays: Number(d.get('remindDays')) });
  }, s.id ? () => servicePage(s.id) : null);
}

/* ---------- Carpeta del servicio ---------- */

function servicePage(id) {
  const s = svc(id);
  if (!s) return;
  const months = L.serviceMonths(s, payments);
  const row = (m) => `<article class="card ${m.paid ? 'ok' : 'soon'}"><button type="button" class="main" data-act="month" data-id="${id}|${m.month}">
      <strong>${L.monthName(m.month)}</strong><span class="amount">${m.paid ? L.money(m.total) : m.record?.amount ? L.money(m.record.amount) : ''}</span>
      <small>${m.paid ? `✅ Pagado el ${L.showDate(m.payments.at(-1).date)}` : `⏳ Pendiente${m.record?.due ? ` · vence ${L.showDate(m.record.due)}` : m.record ? '' : ' · falta la factura'}${m.total ? ` · abonado ${L.money(m.total)}` : ''}`}${m.record?.files.length || m.payments.some((p) => p.files.length) ? ' · 📎' : ''}</small>
    </button></article>`;
  sheet(s.name, `
    <p>${s.account ? esc(s.account) + '<br>' : ''}${s.dueDay ? `Fecha límite: día ${s.dueDay} de cada mes<br>` : ''}<b>${L.status(s, today()).text}</b>${s.nextDue ? ` · ${L.showDate(s.nextDue)}` : ''} · ${FREQ[s.every]}</p>
    ${s.nextMonth ? `<button type="button" class="wide primary" data-act="pay" data-id="${id}">Pagar</button>` : ''}
    <label class="wide file" for="scan" data-id="${id}" data-mode="auto">📷 Cargar factura o comprobante</label>
    ${noDay(s) ? dayNotice(s) : ''}
    ${chart(s)}
    <h2>Meses</h2>
    ${months.length ? months.map(row).join('') : '<p>Aún no hay registros.</p>'}
    <button type="button" class="wide" data-act="addMonth" data-id="${id}">＋ Agregar un mes a mano</button>
    <h2>Servicio</h2>
    <button type="button" class="wide" data-act="edit" data-id="${id}">Editar datos del servicio</button>
    ${services.length > 1 ? `<button type="button" class="wide" data-act="merge" data-id="${id}">Unir con otro servicio repetido</button>` : ''}
    <button type="button" class="wide danger" data-act="removeService" data-id="${id}">Eliminar servicio</button>`);
}

// Comparativo de los últimos meses para notar cobros fuera de lo normal.
function chart(s) {
  const data = L.trend(s, payments, 6);
  if (data.length < 2) return '';
  const max = Math.max(...data.map((d) => d.value));
  const change = (c) => (c === null ? '' : c > 0 ? `▲ ${c}%` : c < 0 ? `▼ ${-c}%` : '=');
  return `<h2>Comparativo</h2>${data.map((d) => `<div class="bar"><span>${L.monthName(d.month).slice(0, 3)} ${d.month.slice(2, 4)}</span><i><u style="width:${Math.round((d.value / max) * 100)}%"></u></i><b>${L.money(d.value)}</b><em class="${d.change >= 20 ? 'up' : ''}">${change(d.change)}</em></div>`).join('')}`;
}

// Todo lo de un mes: la factura y sus pagos, editable.
function monthPage(key, back) {
  const [id, m] = key.split('|');
  const s = svc(id);
  if (!s) return;
  const data = L.serviceMonths(s, payments).find((x) => x.month === m) || { month: m, record: null, payments: [], paid: false, total: 0 };
  const r = data.record;
  sheet(`${s.name} · ${L.monthName(m)}`, `
    <p><b>${data.paid ? `✅ Pagado: ${L.money(data.total)}` : '⏳ Pendiente'}</b></p>
    <details ${data.paid && !r ? '' : 'open'}><summary>${r ? `Factura de ${L.monthName(m)}` : `Agregar la factura de ${L.monthName(m)}${data.paid ? ' (opcional)' : ''}`}</summary>
    ${field('Lo que cobraron este mes', 'amount', r?.amount || '', 'type="number" min="0" step="any" inputmode="decimal"')}
    ${field('Fecha límite de pago', 'due', r?.due || '', 'type="date"')}
    ${removable(r?.files)}
    ${attach('Agregar foto o PDF de la factura')}
    <button type="submit" class="wide primary">Guardar cambios</button>
    </details>
    <h2>Pagos</h2>
    ${data.payments.map((p) => `<button type="button" class="wide" data-act="payment" data-id="${p.id}">${L.showDate(p.date)} · ${L.money(p.amount)}${p.covers ? '' : ' (abono)'}${p.files.length ? ' · 📎' : ''}</button>`).join('')}
    <button type="button" class="wide" data-act="addPayment" data-id="${key}">＋ Agregar pago de este mes</button>
    <button type="button" class="wide danger" data-act="removeMonth" data-id="${key}">Borrar este mes (no hubo cobro)</button>`, null, back || (() => servicePage(id)));
  const form = $('#sheet form');
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    try {
      const d = new FormData(form);
      const drop = d.getAll('drop');
      const files = [...(r?.files || []).filter((f) => !drop.includes(f)), ...(await saveFiles(d.getAll('files')))];
      const record = { month: m, due: d.get('due'), amount: Number(d.get('amount')), files };
      const others = (s.records || []).filter((x) => x.month !== m);
      const records = record.due || record.amount || files.length ? [...others, record] : others;
      await removeFiles(drop);
      await db.put('services', { ...s, records });
      await changed();
      monthPage(key, back);
    } catch (e) { fail(e); }
  };
}

function billForm(s, incoming = [], values = {}) {
  sheet(`Factura · ${s.name}`, `
    ${field('Valor de la factura', 'amount', values.amount || '', 'type="number" min="0" step="any" inputmode="decimal"')}
    ${field('Fecha límite de pago', 'due', values.due || s.nextDue || '', 'type="date" required')}
    ${incoming.length ? `<p>📎 Se adjuntarán ${incoming.length} archivo(s) recibido(s).</p>` : ''}
    ${attach('Foto o PDF de la factura')}`,
  async (d) => {
    const files = await saveFiles([...incoming, ...d.getAll('files')]);
    const due = d.get('due');
    const records = L.putRecord(s.records || [], { month: due.slice(0, 7), due, amount: Number(d.get('amount')), files });
    await db.put('services', { ...s, records, dueDay: s.dueDay || L.fromISO(due).getDate() });
  }, () => servicePage(s.id));
}

function paymentForm(s, p, incoming = [], month = null) {
  const editing = !!p;
  p ||= { date: today(), amount: (month ? s.records?.find((r) => r.month === month)?.amount : L.amountDue(s)) || '', method: METHODS[0], files: [], covers: true };
  const chosenMonth = p.month || month || L.payMonth(s, payments, today());
  const back = () => (editing || month ? monthPage(`${s.id}|${chosenMonth}`) : servicePage(s.id));
  sheet(editing ? `Editar pago · ${s.name}` : `Registrar pago · ${s.name}`, `
    ${field('Valor pagado', 'amount', p.amount, 'type="number" min="0" step="any" inputmode="decimal" required')}
    ${field('Mes que corresponde', 'month', chosenMonth, 'type="month" required')}
    ${removable(editing ? p.files : [])}
    ${attach('Foto o PDF del comprobante (opcional)')}
    ${incoming.length ? `<p>📎 Se adjuntarán ${incoming.length} archivo(s) recibido(s).</p>` : ''}
    <details ${editing ? 'open' : ''}><summary>Más detalles</summary>
    ${field('Fecha de pago', 'date', p.date, 'type="date" required')}
    <label>Medio de pago<select name="method">${options(METHODS.map((m) => [m, m]), p.method)}</select></label>
    ${field('Número de comprobante', 'ref', p.ref)}
    <label>Nota<textarea name="note" rows="2">${esc(p.note)}</textarea></label>
    ${editing && services.length > 1 ? `<label>Servicio<select name="service">${options(services.map((x) => [x.id, x.name]), s.id)}</select></label>` : ''}
    <label class="check"><input type="checkbox" name="covers" ${p.covers ? 'checked' : ''}> Este pago deja el mes al día (desmarca si es un abono)</label>
    </details>`,
  async (d) => {
    const drop = d.getAll('drop');
    const files = [...p.files.filter((f) => !drop.includes(f)), ...(await saveFiles([...incoming, ...d.getAll('files')]))];
    const target = svc(d.get('service')) || s;
    await db.put('payments', { ...p, id: p.id || db.uid(), created: p.created || Date.now(), serviceId: target.id, serviceName: target.name,
      month: d.get('month'), covers: d.has('covers'), amount: Number(d.get('amount')), date: d.get('date'), method: d.get('method'),
      ref: (d.get('ref') || '').trim(), note: (d.get('note') || '').trim(), files });
    await removeFiles(drop);
  }, back);
}

function payChoice(s) {
  const amount = L.amountDue(s);
  sheet(`Pagar · ${s.name}`, `
    <label class="wide primary big" for="scan" data-id="${s.id}" data-mode="pay">📷 Elegir foto del comprobante<small>La app lee el valor y la fecha</small></label>
    ${amount ? `<button type="button" class="wide big" data-act="quickPay" data-id="${s.id}">✅ Ya pagué ${L.money(amount)}<small>Sin comprobante, con fecha de hoy</small></button>` : ''}
    <button type="button" class="wide" data-act="manualPay" data-id="${s.id}">Escribir los datos</button>`);
}

function paymentView(p, notice = '', back = null) {
  sheet(p.serviceName, `
    ${notice ? `<p><b>${esc(notice)}</b></p><p>Revisa que los datos estén bien.</p>` : ''}
    <pre>${esc(L.paymentText(p))}\nMes: ${L.monthName(p.month)}</pre>
    ${fileList(p.files)}
    <button type="button" class="wide primary" data-act="sharePayment" data-id="${p.id}">Compartir (WhatsApp, correo…)</button>
    <button type="button" class="wide" data-act="editPayment" data-id="${p.id}">Editar o adjuntar comprobante</button>
    <button type="button" class="wide danger" data-act="removePayment" data-id="${p.id}">Eliminar pago</button>`, null, back || (() => servicePage(p.serviceId)));
}

// Junta dos servicios que son el mismo.
function mergeForm(s) {
  sheet(`Unir con ${s.name}`, `
    <p>Los meses, pagos y archivos del servicio que elijas pasan a <b>${esc(s.name)}</b>, y ese otro servicio se elimina.</p>
    <label>Servicio repetido<select name="other">${options(services.filter((x) => x.id !== s.id).map((x) => [x.id, x.name]))}</select></label>`,
  async (d) => {
    const other = svc(d.get('other'));
    if (!confirm(`¿Pasar todo de «${other.name}» a «${s.name}»?`)) return;
    let records = s.records || [];
    for (const r of other.records || []) records = L.putRecord(records, r);
    for (const p of payments.filter((p) => p.serviceId === other.id)) await db.put('payments', { ...p, serviceId: s.id, serviceName: s.name });
    await db.put('services', { ...s, records, account: s.account || other.account, keywords: [...new Set([...(s.keywords || []), ...(other.keywords || [])])] });
    await db.del('services', other.id);
  }, () => servicePage(s.id));
}

async function fileView(id) {
  const f = await db.get('files', id);
  if (!f.type.startsWith('image/')) return N.share(f.name, [f]);
  const v = $('#viewer');
  v.innerHTML = `<button data-act="closeViewer">✕ Cerrar</button><button data-act="shareFile" data-id="${id}">Compartir</button><img alt="Archivo adjunto">`;
  $('img', v).src = URL.createObjectURL(f.blob);
  v.hidden = false;
}

function closeViewer() {
  const img = $('#viewer img');
  if (img) URL.revokeObjectURL(img.src);
  $('#viewer').hidden = true;
}

// Lee el archivo y, si reconoce todo, lo guarda sin preguntar.
async function received(incoming, target = null) {
  closeViewer();
  const files = incoming.map((f) => ({ name: f.name, type: f.type, blob: f.blob || f }));
  sheet('Leyendo el recibo…', '<p>Un momento.</p>');
  let text = '';
  try {
    text = await N.readText(files);
  } catch (e) {
    console.error(e);
    alert('No se pudo leer el texto del recibo: ' + (e?.message || e));
  }
  const doc = parseDocument(text, today());
  const chosen = target && svc(target.id);
  if (chosen) {
    const kind = target.mode === 'pay' ? 'receipt' : doc.kind || (doc.dueDate ? 'bill' : 'receipt');
    return resolve(await remember(chosen, doc), { ...doc, kind }, files);
  }
  const s = matchService(doc, services);
  console.log('leido', JSON.stringify({ kind: doc.kind, amount: doc.amount, date: doc.date }));
  if (s && doc.amount && doc.kind === 'receipt') return savePayment(s, doc, files);
  if (s && doc.amount && doc.kind === 'bill' && doc.dueDate) return saveBill(s, doc, files);
  if (s) return resolve(s, doc, files);
  // La primera vez, sin servicios creados, se crea solo con lo leído.
  if (!services.length && suggestName(doc) && doc.amount) return createFromDoc(suggestName(doc), doc, files);
  ask(doc, files);
}

async function savePayment(s, doc, files, confirmed = false) {
  const date = doc.date || today();
  const twin = !confirmed && payments.find((p) => p.serviceId === s.id && ((doc.ref && p.ref === doc.ref) || (!doc.ref && p.date === date && p.amount === doc.amount)));
  if (twin) {
    paymentView(twin);
    return alert('Este recibo ya estaba registrado. No se guardó otra vez.');
  }
  const month = L.payMonth(s, payments, date);
  // Un valor menor que la factura de ese mes se toma como abono.
  const billed = s.records?.find((r) => r.month === month)?.amount;
  const covers = !(billed && doc.amount < billed);
  const p = { id: db.uid(), created: Date.now(), serviceId: s.id, serviceName: s.name, month, covers,
    amount: doc.amount, date, method: doc.method, ref: doc.ref, note: '', files: await saveFiles(files) };
  await db.put('payments', p);
  await changed();
  const state = !covers ? `Quedó como abono de ${L.monthName(month)}.` : `Quedó pagado ${L.monthName(month)}.`;
  paymentView(pay(p.id), `✅ Guardado automáticamente en ${s.name}. ${state}${doc.date || confirmed ? '' : ' No encontré la fecha: puse la de hoy.'}`);
}

async function saveBill(s, doc, files) {
  const ids = await saveFiles(files);
  const records = L.putRecord(s.records || [], { month: doc.dueDate.slice(0, 7), due: doc.dueDate, amount: doc.amount, files: ids });
  await db.put('services', { ...s, records, dueDay: s.dueDay || L.fromISO(doc.dueDate).getDate() });
  await changed();
  servicePage(s.id);
  alert(`Factura guardada en ${s.name}: ${L.money(doc.amount)}, vence el ${L.showDate(doc.dueDate)}.`);
}

// Algo no quedó claro: se pide solo lo indispensable y se recuerda para la próxima.
function ask(doc, files) {
  const guess = matchService(doc, services);
  const found = [doc.amount && `Valor: ${L.money(doc.amount)}`, doc.date && `Fecha: ${L.showDate(doc.date)}`,
    doc.dueDate && `Vence: ${L.showDate(doc.dueDate)}`, doc.payee && `Para: ${doc.payee}`].filter(Boolean);
  sheet('¿De qué servicio es?', `
    <p>${found.length ? esc(found.join(' · ')) : 'No pude leer los datos del archivo.'}</p>
    ${services.map((s) => `<button type="button" class="wide ${s === guess ? 'primary' : ''}" data-service="${s.id}">${esc(s.name)}</button>`).join('')}
    <button type="button" class="wide" data-service="">＋ ${suggestName(doc) && doc.amount ? `Crear «${esc(suggestName(doc))}»` : 'Es un servicio nuevo'}</button>`);
  $('#sheet form').onclick = async (ev) => {
    const b = ev.target.closest('[data-service]');
    if (!b) return;
    try {
      b.disabled = true;
      if (!b.dataset.service) return suggestName(doc) && doc.amount ? await createFromDoc(suggestName(doc), doc, files) : newFromDoc(doc, files);
      await resolve(await remember(svc(b.dataset.service), doc), doc, files);
    } catch (e) { fail(e); }
  };
}

// Recuerda el destinatario y el número de contrato para reconocer el servicio la próxima vez.
function learn(s, doc) {
  const account = s.account || (doc.kind === 'bill' ? findAccount(doc.text || '') : '');
  return { ...s, account, keywords: doc.payee ? [...new Set([...(s.keywords || []), doc.payee])] : s.keywords };
}
async function remember(s, doc) {
  const updated = learn(s, doc);
  await db.put('services', updated);
  return updated;
}
async function createFromDoc(name, doc, files) {
  const nextDue = doc.dueDate || doc.date || today();
  const s = learn({ id: db.uid(), name, account: '', records: [], since: nextDue.slice(0, 7), from: doc.dueDate || null,
    dueDay: doc.dueDate ? L.fromISO(doc.dueDate).getDate() : null, every: 1, remindDays: 3 }, doc);
  await db.put('services', s);
  await changed();
  await resolve(svc(s.id), doc, files);
}

async function resolve(s, doc, files) {
  const isBill = doc.kind === 'bill';
  if (doc.amount && !isBill) return savePayment(s, doc, files);
  if (doc.amount && doc.dueDate) return saveBill(s, doc, files);
  hide();
  if (isBill) return billForm(s, files, { amount: doc.amount, due: doc.dueDate });
  paymentForm(s, null, files);
}

function newFromDoc(doc, files) {
  sheet('Servicio nuevo', `
    ${field('Nombre', 'name', suggestName(doc), 'required placeholder="Ej.: Energía"')}
    ${doc.amount ? '' : field('Valor de este recibo', 'amount', '', 'type="number" min="1" step="any" inputmode="decimal" required')}
    <button type="submit" class="wide primary">Guardar</button>`);
  const form = $('#sheet form');
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    $('[type=submit]', form).disabled = true;
    try {
      const d = new FormData(form);
      await createFromDoc(d.get('name').trim(), { ...doc, amount: doc.amount || Number(d.get('amount')) }, files);
    } catch (e) { fail(e); }
  };
}

/* ---------- Copia de seguridad ---------- */

async function backup() {
  const files = [];
  for (const f of await db.all('files')) files.push({ id: f.id, name: f.name, type: f.type, data: await N.toBase64(f.blob) });
  const data = { app: 'mis-servicios', version: 1, services, payments, files, settings: await db.all('settings') };
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const sent = await N.share('Copia de seguridad de Mis Servicios', [{ name: `mis-servicios-${today()}.json`, blob }]);
  if (!sent) return;
  await db.put('settings', { id: 'lastBackup', value: today() });
  await changed();
}

async function restore(file) {
  const data = JSON.parse(await file.text());
  if (data.app !== 'mis-servicios' || !Array.isArray(data.services)) throw new Error('El archivo no es una copia de Mis Servicios.');
  if (!confirm('Se reemplazarán TODOS los datos actuales por los de la copia. ¿Continuar?')) return;
  data.files = data.files.map((f) => ({ id: f.id, name: f.name, type: f.type, blob: N.fromBase64(f.data, f.type) }));
  await db.replaceAll(data);
  await changed();
  alert('Copia restaurada.');
}

/* ---------- Acciones ---------- */

const svc = (id) => services.find((s) => s.id === id);
const pay = (id) => payments.find((p) => p.id === id);

const actions = {
  new: () => serviceForm(),
  detail: (id) => servicePage(id),
  shiftMonth: (step) => { viewMonth = L.addMonths(viewMonth + '-01', Number(step), 1).slice(0, 7); render(); },
  thisMonth: () => { viewMonth = today().slice(0, 7); render(); },
  month: (key) => monthPage(key, tab === 'home' && $('#sheet').hidden ? () => {} : null),
  addMonth: (id) => billForm(svc(id)),
  addPayment: (key) => {
    const [id, m] = key.split('|');
    paymentForm(svc(id), null, [], m);
  },
  merge: (id) => mergeForm(svc(id)),
  setDay: (id) => dayForm(svc(id), $('#sheet').hidden ? null : () => servicePage(id)),
  removeMonth: async (key) => {
    const [id, m] = key.split('|');
    const s = svc(id);
    if (!confirm(`¿Borrar ${L.monthName(m)} de ${s.name}, con su factura, pagos y archivos?`)) return;
    const gone = payments.filter((p) => p.serviceId === id && p.month === m);
    for (const p of gone) await db.del('payments', p.id);
    await removeFiles([...(s.records?.find((r) => r.month === m)?.files || []), ...gone.flatMap((p) => p.files)]);
    // Si era el mes pendiente, se deja de cobrar.
    const from = s.from?.startsWith(m) ? null : s.from;
    await db.put('services', { ...s, from, skipped: [...new Set([...(s.skipped || []), m])], records: (s.records || []).filter((r) => r.month !== m) });
    hide();
    await changed();
    servicePage(id);
  },
  edit: (id) => serviceForm(svc(id)),
  pay: (id) => payChoice(svc(id)),
  manualPay: (id) => paymentForm(svc(id)),
  quickPay: (id) => {
    const s = svc(id);
    const same = payments.some((p) => p.serviceId === id && p.date === today() && p.amount === L.amountDue(s));
    if (same && !confirm(`Hoy ya registraste un pago igual de ${s.name}. ¿Registrar otro?`)) return;
    return savePayment(s, { amount: L.amountDue(s), date: today(), method: 'Otro', ref: '' }, [], true);
  },
  payment: (id) => paymentView(pay(id)),
  editPayment: (id) => {
    const p = pay(id);
    const s = svc(p.serviceId);
    if (!s) return alert('El servicio de este pago fue eliminado.');
    paymentForm(s, p);
  },
  file: fileView,
  close,
  closeViewer,
  shareFile: async (id) => N.share('', [await db.get('files', id)]),
  sharePayment: async (id) => N.share(L.paymentText(pay(id)), await getFiles(pay(id).files)),
  shareMonth: () => N.share(L.summaryText(payments, month)),
  backup,
  allow: async () => {
    if (!N.isApp) return alert('Las notificaciones funcionan en la aplicación instalada en el celular.');
    if (!(await N.notificationsAllowed(true))) return alert('Permiso denegado. Actívalo en Ajustes del celular › Aplicaciones › Mis Servicios › Notificaciones.');
    await changed();
    await N.testNotification();
    alert('En unos segundos debe llegarte una notificación de prueba.');
  },
  removeService: async (id) => {
    if (!confirm(`¿Eliminar ${svc(id).name}? Los pagos registrados se conservan en el historial.`)) return;
    await removeFiles((svc(id).records || []).flatMap((r) => r.files));
    await db.del('services', id);
    hide();
    await changed();
  },
  removePayment: async (id) => {
    const p = pay(id);
    if (!confirm('¿Eliminar este pago y sus archivos?')) return;
    await removeFiles(p.files);
    await db.del('payments', id);
    hide();
    await changed();
    servicePage(p.serviceId);
  },
};

document.addEventListener('click', (ev) => {
  const picker = ev.target.closest('label[for=scan]');
  if (picker) scanFor = picker.dataset.id ? { id: picker.dataset.id, mode: picker.dataset.mode } : null;
  const t = ev.target.closest('[data-tab]');
  if (t) { tab = t.dataset.tab; return render(); }
  const b = ev.target.closest('[data-act]');
  if (b) Promise.resolve(actions[b.dataset.act](b.dataset.id)).catch(fail);
});

document.addEventListener('change', (ev) => {
  const { id, value, files } = ev.target;
  if (id === 'month' && value) { month = value; render(); }
  if (id === 'year' && /^\d{4}$/.test(value)) { year = value; render(); }
  if (id === 'view-month' && value) { viewMonth = value; render(); }
  if (id === 'hour') db.put('settings', { id: 'hour', value: Number(value) }).then(changed).catch(fail);
  if (id === 'scan' && files[0]) received([files[0]], scanFor).catch(fail);
  if (id === 'restore' && files[0]) restore(files[0]).catch(fail);
  // Permite volver a elegir el mismo archivo.
  if (id === 'scan' || id === 'restore') ev.target.value = '';
});

changed().then(async () => {
  N.listen({
    onShared: (files) => received(files),
    onResume: () => changed().catch(fail),
    onBack: () => {
      if (!$('#viewer').hidden) { closeViewer(); return true; }
      if (!$('#sheet').hidden) { close(); return true; }
      if (tab !== 'home') { tab = 'home'; render(); return true; }
      return false;
    },
  });
  await N.notificationsAllowed(true);
  await N.schedule(notices());
}).catch(fail);
