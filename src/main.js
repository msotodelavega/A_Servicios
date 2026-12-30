import * as db from './db.js';
import * as L from './logic.js';
import * as N from './native.js';
import { parseDocument, matchService, findAccount, suggestName } from './parse.js';

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const today = () => L.toISO(new Date());
const FREQ = { 1: 'Mensual', 2: 'Bimestral', 3: 'Trimestral', 6: 'Semestral', 12: 'Anual', 0: 'Una sola vez' };
const METHODS = ['Transferencia', 'PSE / en línea', 'Tarjeta', 'Efectivo', 'Débito automático', 'Otro'];

let services = [], payments = [], hour = 9;
let scanFor = null; // servicio desde el que se pidió leer una foto
let tab = 'home', month = today().slice(0, 7);

async function load() {
  [services, payments] = await Promise.all([db.all('services'), db.all('payments')]);
  hour = (await db.get('settings', 'hour'))?.value ?? 9;
}

async function changed() {
  await load();
  render();
  await N.schedule(L.reminders(services, new Date(), hour)).catch(fail);
}

function fail(e) {
  console.error(e);
  alert('No se pudo completar la acción: ' + (e?.message || e));
}

/* ---------- Pantallas ---------- */

function card(s) {
  const st = L.status(s, today());
  return `<article class="card ${st.key}">
    <button class="main" data-act="detail" data-id="${s.id}">
      <strong>${esc(s.name)}</strong>
      <span class="amount">${L.amountDue(s) ? L.money(L.amountDue(s)) : ''}</span>
      <small>${st.text}${s.nextDue ? ' · ' + L.showDate(s.nextDue) : ''}${s.bill ? ' · 🧾 factura' : ''}</small>
    </button>
    ${s.nextDue ? `<button class="pay" data-act="pay" data-id="${s.id}">Pagar</button>` : ''}
  </article>`;
}

function paidCard(p) {
  return `<article class="card ok"><button class="main" data-act="payment" data-id="${p.id}">
    <strong>✅ ${esc(p.serviceName)}</strong><span class="amount">${L.money(p.amount)}</span>
    <small>${p.covers ? 'Pagado' : 'Abono'} el ${L.showDate(p.date)}</small>
  </button></article>`;
}

function home() {
  const b = L.monthBoard(services, payments, today());
  const name = L.fromISO(today()).toLocaleDateString('es-CO', { month: 'long', year: 'numeric' });
  const done = services.filter((s) => !s.nextDue);
  const group = (title, list, draw) => (list.length ? `<h2>${title}</h2>${list.map(draw).join('')}` : '');
  return `<h1 class="month">${name}</h1>
    <section class="totals">
      <div><small>Falta por pagar (${b.pending.length})</small><b>${L.money(b.pendingTotal)}</b></div>
      <div><small>Ya pagué (${b.paid.length})</small><b>${L.money(b.paidTotal)}</b></div>
    </section>
    ${services.length ? '' : '<p class="empty">Aún no hay servicios.<br>Toca <b>＋ Servicio</b> para agregar cada uno (luz, agua, gas, internet…), o <b>📷 Leer foto o factura</b>.</p>'}
    ${services.length && !b.pending.length ? '<p class="empty">🎉 No tienes pagos pendientes este mes.</p>' : ''}
    ${group('Pendiente', b.pending, card)}
    ${group('Pagado', b.paid, paidCard)}
    ${group('Próximos meses', b.later, card)}
    ${group('Terminados', done, card)}
    <label class="fab scan" for="scan">📷 Leer foto o factura</label>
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
    </button></article>`).join('')}`;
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
  $('#view').innerHTML = { home, history, settings }[tab]();
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
}

/* ---------- Ventanas ---------- */

function sheet(title, html, onSubmit) {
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
    try { await onSubmit(new FormData(form), form); close(); await changed(); } catch (e) { btn.disabled = false; fail(e); }
  };
}
const close = () => { $('#sheet').hidden = true; };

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
const fileList = (ids = []) =>
  ids.map((id, i) => `<button type="button" class="wide" data-act="file" data-id="${id}">📎 Ver archivo ${i + 1}</button>`).join('');

function serviceForm(s = {}) {
  sheet(s.id ? 'Editar servicio' : 'Nuevo servicio', `
    ${s.id ? '' : '<label class="wide file" for="scan">📷 Crearlo desde una factura o comprobante</label>'}
    ${field('Nombre', 'name', s.name, 'required placeholder="Ej.: Energía"')}
    ${field(s.id && !s.nextDue ? 'Nueva fecha límite' : 'Próxima fecha límite', 'nextDue', s.id ? s.nextDue : today(), `type="date" ${s.id && !s.nextDue ? '' : 'required'}`)}
    <details><summary>Más opciones</summary>
    ${field('Empresa o número de cuenta', 'account', s.account)}
    ${field('Valor aproximado', 'amount', s.amount || '', 'type="number" min="0" step="any" inputmode="decimal"')}
    <label>Se paga<select name="every">${options([1, 2, 3, 6, 12, 0].map((k) => [k, FREQ[k]]), s.every ?? 1)}</select></label>
    ${field('Avisarme con anticipación (días)', 'remindDays', s.remindDays ?? 3, 'type="number" min="0" max="30" required')}
    </details>`,
  async (d) => {
    const nextDue = d.get('nextDue') || null;
    const dueDay = !nextDue ? s.dueDay : nextDue === s.nextDue ? s.dueDay : L.fromISO(nextDue).getDate();
    await db.put('services', { ...s, id: s.id || db.uid(), name: d.get('name').trim(), account: d.get('account').trim(),
      amount: Number(d.get('amount')), nextDue, dueDay, every: Number(d.get('every')), remindDays: Number(d.get('remindDays')) });
  });
}

function billForm(s, incoming = []) {
  sheet(`Factura · ${s.name}`, `
    ${field('Valor de la factura', 'amount', s.bill?.amount ?? '', 'type="number" min="0" step="any" inputmode="decimal"')}
    ${field('Fecha límite', 'nextDue', s.nextDue || today(), 'type="date" required')}
    ${incoming.length ? `<p>📎 Se adjuntarán ${incoming.length} archivo(s) recibido(s).</p>` : ''}
    ${attach('Foto o PDF de la factura')}`,
  async (d) => {
    const files = [...(s.bill?.files || []), ...(await saveFiles([...incoming, ...d.getAll('files')]))];
    const nextDue = d.get('nextDue');
    await db.put('services', { ...s, nextDue, dueDay: s.dueDay || L.fromISO(nextDue).getDate(), bill: { amount: Number(d.get('amount')), files } });
  });
}

function paymentForm(s, p, incoming = []) {
  const editing = !!p;
  p ||= { date: today(), amount: L.amountDue(s) || '', method: METHODS[0], files: [] };
  sheet(editing ? `Editar pago · ${p.serviceName}` : `Registrar pago · ${s.name}`, `
    ${field('Valor pagado', 'amount', p.amount, 'type="number" min="0" step="any" inputmode="decimal" required')}
    ${attach('Foto o PDF del comprobante (opcional)')}
    <details><summary>Más detalles</summary>
    ${field('Fecha de pago', 'date', p.date, 'type="date" required')}
    <label>Medio de pago<select name="method">${options(METHODS.map((m) => [m, m]), p.method)}</select></label>
    ${field('Número de comprobante', 'ref', p.ref)}
    <label>Nota<textarea name="note" rows="2">${esc(p.note)}</textarea></label>
    ${incoming.length ? `<p>📎 Se adjuntarán ${incoming.length} archivo(s) recibido(s).</p>` : ''}
    ${!editing && s.nextDue ? `<label class="check"><input type="checkbox" name="covers" checked> Queda pagado el período que vence el ${L.showDate(s.nextDue)} (desmarca si es un abono)</label>` : ''}
    </details>`,
  async (d) => {
    const files = [...p.files, ...(await saveFiles([...incoming, ...d.getAll('files')]))];
    const data = { amount: Number(d.get('amount')), date: d.get('date'), method: d.get('method'), ref: d.get('ref').trim(), note: d.get('note').trim(), files };
    if (editing) return db.put('payments', { ...p, ...data });
    const covers = d.has('covers');
    await db.put('payments', { ...data, id: db.uid(), created: Date.now(), serviceId: s.id, serviceName: s.name,
      period: s.nextDue, covers, bill: covers ? s.bill : null });
    if (covers) await db.put('services', L.afterPayment(s));
  });
}

function payChoice(s) {
  const amount = L.amountDue(s);
  sheet(`Pagar · ${s.name}`, `
    <label class="wide primary big" for="scan" data-id="${s.id}" data-mode="pay">📷 Elegir foto del comprobante<small>La app lee el valor y la fecha</small></label>
    ${amount ? `<button type="button" class="wide big" data-act="quickPay" data-id="${s.id}">✅ Ya pagué ${L.money(amount)}<small>Sin comprobante, con fecha de hoy</small></button>` : ''}
    <button type="button" class="wide" data-act="manualPay" data-id="${s.id}">Escribir los datos</button>`);
}

function detail(s) {
  const past = payments.filter((p) => p.serviceId === s.id).sort((a, b) => b.date.localeCompare(a.date));
  sheet(s.name, `
    <p>${esc(s.account)}</p>
    <p><b>${L.status(s, today()).text}</b>${s.nextDue ? ` · ${L.showDate(s.nextDue)}` : ''} · ${FREQ[s.every]}</p>
    ${s.nextDue ? `<button type="button" class="wide primary" data-act="pay" data-id="${s.id}">Registrar pago</button>` : ''}
    <label class="wide file" for="scan" data-id="${s.id}" data-mode="bill">📷 ${s.bill ? 'Actualizar' : 'Agregar'} factura (lee los datos)</label>
    ${fileList(s.bill?.files)}
    <button type="button" class="wide" data-act="edit" data-id="${s.id}">Editar servicio</button>
    <button type="button" class="wide danger" data-act="removeService" data-id="${s.id}">Eliminar servicio</button>
    ${past.length ? '<h2>Pagos anteriores</h2>' : ''}
    ${past.map((p) => `<button type="button" class="wide" data-act="payment" data-id="${p.id}">${L.showDate(p.date)} · ${L.money(p.amount)}</button>`).join('')}`);
}

function paymentView(p, notice = '') {
  sheet(p.serviceName, `
    ${notice ? `<p><b>${esc(notice)}</b></p><p>Revisa que los datos estén bien.</p>` : ''}
    <pre>${esc(L.paymentText(p))}</pre>
    ${fileList(p.files)}
    <button type="button" class="wide primary" data-act="sharePayment" data-id="${p.id}">Compartir (WhatsApp, correo…)</button>
    <button type="button" class="wide" data-act="editPayment" data-id="${p.id}">Editar o adjuntar comprobante</button>
    <button type="button" class="wide danger" data-act="removePayment" data-id="${p.id}">Eliminar pago</button>`);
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
  if (chosen) return resolve(await remember(chosen, doc), { ...doc, kind: target.mode === 'bill' ? 'bill' : 'receipt' }, files);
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
  // Un valor menor que la factura registrada se toma como abono.
  const covers = !!s.nextDue && !(s.bill?.amount && doc.amount < s.bill.amount);
  const p = { id: db.uid(), created: Date.now(), serviceId: s.id, serviceName: s.name, period: s.nextDue, covers, bill: covers ? s.bill : null,
    amount: doc.amount, date, method: doc.method, ref: doc.ref, note: '', files: await saveFiles(files) };
  await db.put('payments', p);
  if (covers) await db.put('services', L.afterPayment(s));
  await changed();
  const state = !covers ? 'Quedó como abono.' : svc(s.id).nextDue ? `Próximo vencimiento: ${L.showDate(svc(s.id).nextDue)}.` : 'Servicio pagado.';
  paymentView(pay(p.id), `✅ Guardado automáticamente en ${s.name}. ${state}${doc.date || confirmed ? '' : ' No encontré la fecha: puse la de hoy.'}`);
}

async function saveBill(s, doc, files) {
  const ids = await saveFiles(files);
  await db.put('services', { ...s, nextDue: doc.dueDate, dueDay: s.dueDay || L.fromISO(doc.dueDate).getDate(), bill: { amount: doc.amount, files: [...(s.bill?.files || []), ...ids] } });
  await changed();
  detail(svc(s.id));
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
  const s = learn({ id: db.uid(), name, account: '', amount: doc.amount, nextDue, dueDay: L.fromISO(nextDue).getDate(), every: 1, remindDays: 3 }, doc);
  await db.put('services', s);
  await changed();
  await resolve(svc(s.id), doc, files);
}

async function resolve(s, doc, files) {
  const isBill = doc.kind === 'bill';
  if (doc.amount && !isBill) return savePayment(s, doc, files);
  if (doc.amount && doc.dueDate) return saveBill(s, doc, files);
  close();
  if (isBill) return billForm({ ...s, nextDue: doc.dueDate || s.nextDue, bill: { ...s.bill, amount: doc.amount || '' } }, files);
  paymentForm(s, null, files);
}

function newFromDoc(doc, files) {
  sheet('Servicio nuevo', `
    ${field('Nombre', 'name', suggestName(doc), 'required placeholder="Ej.: Energía"')}
    ${doc.amount ? '' : field('Valor', 'amount', '', 'type="number" min="1" step="any" inputmode="decimal" required')}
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
  await N.share('Copia de seguridad de Mis Servicios', [{ name: `mis-servicios-${today()}.json`, blob }]);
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
  detail: (id) => detail(svc(id)),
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
  editPayment: (id) => paymentForm(svc(pay(id).serviceId), pay(id)),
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
    await removeFiles(svc(id).bill?.files);
    await db.del('services', id);
    close();
    await changed();
  },
  removePayment: async (id) => {
    const p = pay(id);
    if (!confirm('¿Eliminar este pago y sus archivos?')) return;
    const s = svc(p.serviceId);
    // Si fue el último período pagado, el servicio vuelve a quedar pendiente.
    const reopen = p.covers && s && !payments.some((o) => o.serviceId === s.id && o.covers && o.created > p.created);
    if (reopen) await db.put('services', { ...s, nextDue: p.period, bill: p.bill });
    await removeFiles([...p.files, ...(reopen ? [] : p.bill?.files || [])]);
    await db.del('payments', id);
    close();
    await changed();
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
  await N.schedule(L.reminders(services, new Date(), hour));
}).catch(fail);
