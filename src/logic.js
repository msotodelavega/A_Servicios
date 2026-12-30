// Reglas puras (sin interfaz): fechas, vencimientos, recordatorios y resúmenes.
// Las fechas se manejan como texto 'AAAA-MM-DD' en hora local.

export const pad = (n) => String(n).padStart(2, '0');
export const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fromISO = (s, hour = 12) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d, hour, 0, 0, 0);
};

export function addDays(iso, n) {
  const d = fromISO(iso);
  d.setDate(d.getDate() + n);
  return toISO(d);
}

// Conserva el día de pago original: 31 ene -> 28 feb -> 31 mar.
export function addMonths(iso, months, dueDay) {
  const d = fromISO(iso);
  const first = new Date(d.getFullYear(), d.getMonth() + months, 1, 12);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  first.setDate(Math.min(dueDay || d.getDate(), last));
  return toISO(first);
}

export const daysBetween = (from, to) => Math.round((fromISO(to) - fromISO(from)) / 86400000);

// `nextMonth` es el mes que falta por pagar; `nextDue`, su fecha límite (puede no conocerse aún).
export function status(service, today) {
  const month = service.nextMonth || service.nextDue?.slice(0, 7);
  if (!month) return { key: 'done', days: null, text: 'Pagado' };
  if (!service.nextDue) {
    const due = month <= today.slice(0, 7);
    return { key: due ? 'soon' : 'ok', days: null, text: `${monthName(month)}: falta la factura` };
  }
  const days = daysBetween(today, service.nextDue);
  if (days < 0) return { key: 'late', days, text: days === -1 ? 'Venció ayer' : `Vencido hace ${-days} días` };
  if (days === 0) return { key: 'soon', days, text: 'Vence hoy' };
  if (days <= (service.remindDays ?? 3)) return { key: 'soon', days, text: days === 1 ? 'Vence mañana' : `Vence en ${days} días` };
  return { key: 'ok', days, text: `Vence en ${days} días` };
}

// El valor solo sale de la factura de ese mes: nunca de lo que se pagó antes.
export const amountDue = (s) => Number(s.bill?.amount || 0);

const monthOf = (iso) => (iso ? iso.slice(0, 7) : '');
export const monthName = (month) => {
  const text = fromISO(month + '-01').toLocaleDateString('es-CO', { month: 'long', year: 'numeric' });
  return text.charAt(0).toUpperCase() + text.slice(1);
};

// Cada servicio guarda sus facturas por mes en `records`; cada pago indica su mes.
// Convierte los datos de versiones anteriores sin perder nada.
export function migrate(service, payments) {
  const own = payments.filter((p) => p.serviceId === service.id).map((p) => ({ ...p, month: p.month || monthOf(p.period || p.date) }));
  if (service.records) return { service, payments: own };
  let records = [];
  for (const p of own) {
    if (p.bill) records = putRecord(records, { month: p.month, due: p.period, amount: p.bill.amount, files: p.bill.files });
  }
  if (service.bill && service.nextDue) {
    records = putRecord(records, { month: monthOf(service.nextDue), due: service.nextDue, amount: service.bill.amount, files: service.bill.files });
  }
  // Versiones anteriores tomaban la fecha del comprobante como fecha límite: se descarta.
  const fromReceipt = !records.length && service.keywords?.length && own.some((p) => p.period === p.date);
  const dates = fromReceipt ? { from: null, dueDay: null } : { from: service.nextDue };
  const since = monthOf(own.map((p) => p.month).sort()[0] || service.nextDue);
  return { service: { ...service, records, since, ...dates }, payments: own.map(({ bill, ...p }) => p) };
}

// Agrega o completa la factura de un mes.
export function putRecord(records, data) {
  const old = records.find((r) => r.month === data.month);
  const record = {
    month: data.month,
    due: data.due || old?.due || '',
    amount: Number(data.amount || old?.amount || 0),
    files: [...new Set([...(old?.files || []), ...(data.files || [])])],
  };
  return [...records.filter((r) => r.month !== data.month), record].sort((a, b) => a.month.localeCompare(b.month));
}

const paidMonths = (service, payments) => new Set(payments.filter((p) => p.serviceId === service.id && p.covers).map((p) => p.month));

// Calcula lo que sigue pendiente a partir de las facturas y los pagos.
// La fecha límite viene de la factura o del día límite del servicio, nunca de cuándo se pagó.
export function recompute(service, payments) {
  const paid = paidMonths(service, payments);
  const usual = (month) => (month && service.dueDay ? addMonths(month + '-01', 0, service.dueDay) : null);
  const sortKey = (r) => r.due || r.month + '-99';
  const open = (service.records || []).filter((r) => !paid.has(r.month)).sort((a, b) => sortKey(a).localeCompare(sortKey(b)))[0];
  if (open) {
    const bill = open.amount || open.files.length ? { amount: open.amount, files: open.files } : null;
    return { ...service, nextMonth: open.month, nextDue: open.due || usual(open.month), bill };
  }
  const from = service.from && !paid.has(monthOf(service.from)) ? service.from : null;
  const nextMonth = firstUnpaid(service, paid, monthOf(from));
  const nextDue = nextMonth && monthOf(from) === nextMonth ? from : usual(nextMonth);
  return { ...service, nextMonth, nextDue, bill: null };
}

// Primer mes sin pagar desde que se sigue el servicio. Pagar un mes adelantado no oculta los anteriores;
// los meses marcados como «sin cobro» se saltan.
function firstUnpaid(service, paid, fromMonth) {
  const closed = [...paid, ...(service.skipped || [])].sort();
  let month = service.since || fromMonth || closed[0] || null;
  if (!month) return null;
  if (!service.every) return closed.length ? null : month;
  const step = (m, n) => addMonths(m + '-01', n, 1).slice(0, 7);
  for (;;) {
    const end = step(month, service.every);
    const hit = closed.filter((m) => m >= month && m < end).at(-1);
    if (!hit) return month;
    month = step(hit, service.every);
  }
}

// La carpeta del servicio: un renglón por mes, del más reciente al más antiguo.
export function serviceMonths(service, payments) {
  const own = payments.filter((p) => p.serviceId === service.id);
  const months = new Set([...(service.records || []).map((r) => r.month), ...own.map((p) => p.month), ...(service.nextMonth ? [service.nextMonth] : [])]);
  return [...months].sort().reverse().map((month) => {
    const list = own.filter((p) => p.month === month).sort((a, b) => a.date.localeCompare(b.date));
    return {
      month,
      record: (service.records || []).find((r) => r.month === month) || null,
      payments: list,
      paid: list.some((p) => p.covers),
      total: list.reduce((t, p) => t + Number(p.amount || 0), 0),
    };
  });
}

// A qué mes corresponde un pago hecho en `date`: primero las facturas sin pagar.
export function payMonth(service, payments, date) {
  const paid = paidMonths(service, payments);
  const month = monthOf(date);
  const open = (service.records || []).filter((r) => !paid.has(r.month) && r.month <= month);
  if (open.length) return (open.find((r) => r.month === month) || open[0]).month;
  const next = service.nextDue;
  // Pago anticipado del mes que está por vencer.
  if (next && monthOf(next) >= month && date >= addDays(next, -40)) return service.nextMonth || monthOf(next);
  if (paid.has(month) && service.nextMonth > month) return service.nextMonth;
  return month;
}

// Avisos futuros: el período pendiente (incluida la mora) y los dos siguientes,
// para que sigan llegando aunque no se abra la aplicación.
export function reminders(services, now, hour = 9, limit = 400) {
  const out = [];
  for (const s of services) {
    if (!s.nextDue) continue;
    let due = s.nextDue;
    const periods = s.every && s.dueDay ? 3 : 1;
    for (let p = 0; p < periods; p++) {
      const before = s.remindDays ?? 3;
      const list = [];
      if (before > 0) list.push([-before, `vence en ${before} día${before === 1 ? '' : 's'}`]);
      list.push([0, 'vence HOY']);
      if (p === 0) list.push([1, 'está vencido'], [3, 'sigue sin pago'], [7, 'sigue sin pago']);
      for (const [offset, phrase] of list) {
        const at = fromISO(addDays(due, offset), hour);
        if (at > now) out.push({ at, title: `${s.name} ${phrase}`, body: `Fecha límite: ${showDate(due)}`, serviceId: s.id });
      }
      if (periods > 1) due = addMonths(due, s.every, s.dueDay);
    }
  }
  return out.sort((a, b) => a.at - b.at).slice(0, limit).map((r, i) => ({ ...r, id: i + 1 }));
}

const monthsBetween = (from, to) => (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5)) - Number(from.slice(5));

// Cómo se ve un servicio en un mes distinto al actual: null si ese mes no queda nada por pagar.
function inMonth(service, payments, month) {
  if (paidMonths(service, payments).has(month) || service.skipped?.includes(month)) return null;
  const record = (service.records || []).find((r) => r.month === month) || null;
  const next = service.nextMonth;
  const expected = next && month >= next && (service.every ? monthsBetween(next, month) % service.every === 0 : month === next);
  if (!record && !expected) return null;
  const nextDue = record?.due || (service.dueDay ? addMonths(month + '-01', 0, service.dueDay) : null);
  return { ...service, nextMonth: month, nextDue, bill: record };
}

// Un mes: qué falta por pagar y qué se pagó. En el mes actual también entran los atrasados
// y lo que está por vencer.
export function monthBoard(services, payments, today, month = today.slice(0, 7)) {
  const monthFor = (s) => s.nextMonth || s.nextDue.slice(0, 7);
  const order = (s) => s.nextDue || monthFor(s) + '-99';
  const list =
    month === today.slice(0, 7)
      ? services.filter((s) => (s.nextMonth || s.nextDue) && (monthFor(s) <= month || status(s, today).key !== 'ok'))
      : services.map((s) => inMonth(s, payments, month)).filter(Boolean);
  const pending = list.sort((a, b) => order(a).localeCompare(order(b)));
  const paid = payments.filter((p) => p.month === month).sort((a, b) => b.date.localeCompare(a.date));
  return {
    pending,
    paid,
    pendingTotal: pending.reduce((t, s) => t + amountDue(s), 0),
    unknown: pending.filter((s) => !amountDue(s)).length,
    paidTotal: paid.reduce((t, p) => t + Number(p.amount || 0), 0),
  };
}

export const showDate = (iso) => (iso ? iso.split('-').reverse().join('/') : '');
export const money = (n) => '$ ' + Number(n || 0).toLocaleString('es-CO', { maximumFractionDigits: 2 });

// Valor de cada mes de un servicio (lo pagado o, si falta, lo facturado) y su cambio frente al anterior.
export function trend(service, payments, count = 12) {
  const values = serviceMonths(service, payments)
    .map((m) => ({ month: m.month, value: m.paid ? m.total : Number(m.record?.amount || 0) }))
    .filter((m) => m.value)
    .slice(0, count);
  return values.map((m, i) => ({ ...m, change: values[i + 1] ? Math.round((m.value / values[i + 1].value - 1) * 100) : null }));
}

// Total pagado en el año por servicio y en general, según el mes al que corresponde cada pago.
export function yearSummary(payments, year) {
  const by = new Map();
  let total = 0;
  for (const p of payments.filter((p) => p.month?.startsWith(year))) {
    const row = by.get(p.serviceId) || { name: p.serviceName, total: 0 };
    row.total += Number(p.amount || 0);
    total += Number(p.amount || 0);
    by.set(p.serviceId, row);
  }
  return { rows: [...by.values()].sort((a, b) => b.total - a.total), total };
}

// Toca hacer copia si nunca se ha hecho (y ya hay datos) o si la última tiene más de 30 días.
export const backupDue = (last, payments, today) => (last ? daysBetween(last, today) >= 30 : payments.length >= 3);

export function monthSummary(payments, month) {
  const list = payments.filter((p) => p.date.startsWith(month)).sort((a, b) => a.date.localeCompare(b.date));
  return { list, total: list.reduce((t, p) => t + Number(p.amount || 0), 0) };
}

export function paymentText(p) {
  return [
    `✅ Pago de ${p.serviceName}`,
    `Valor: ${money(p.amount)}`,
    `Fecha de pago: ${showDate(p.date)}`,
    p.method && `Medio: ${p.method}`,
    p.ref && `Comprobante n.º: ${p.ref}`,
    p.note && `Nota: ${p.note}`,
  ].filter(Boolean).join('\n');
}

export function summaryText(payments, month) {
  const { list, total } = monthSummary(payments, month);
  const [y, m] = month.split('-');
  return [
    `Pagos de servicios ${m}/${y}`,
    ...list.map((p) => `• ${showDate(p.date)} ${p.serviceName}: ${money(p.amount)}`),
    `Total: ${money(total)}`,
  ].join('\n');
}
