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

export function status(service, today) {
  if (!service.nextDue) return { key: 'done', days: null, text: 'Pagado' };
  const days = daysBetween(today, service.nextDue);
  if (days < 0) return { key: 'late', days, text: days === -1 ? 'Venció ayer' : `Vencido hace ${-days} días` };
  if (days === 0) return { key: 'soon', days, text: 'Vence hoy' };
  if (days <= (service.remindDays ?? 3)) return { key: 'soon', days, text: days === 1 ? 'Vence mañana' : `Vence en ${days} días` };
  return { key: 'ok', days, text: `Vence en ${days} días` };
}

export const amountDue = (s) => Number(s.bill?.amount || s.amount || 0);

// Estado del servicio después de un pago que cubre el período pendiente.
export function afterPayment(service) {
  const nextDue = service.every ? addMonths(service.nextDue, service.every, service.dueDay) : null;
  return { ...service, nextDue, bill: null };
}

// Avisos futuros: el período pendiente (incluida la mora) y los dos siguientes,
// para que sigan llegando aunque no se abra la aplicación.
export function reminders(services, now, hour = 9, limit = 400) {
  const out = [];
  for (const s of services) {
    if (!s.nextDue) continue;
    let due = s.nextDue;
    const periods = s.every ? 3 : 1;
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
      if (s.every) due = addMonths(due, s.every, s.dueDay);
    }
  }
  return out.sort((a, b) => a.at - b.at).slice(0, limit).map((r, i) => ({ ...r, id: i + 1 }));
}

// Lo del mes: qué falta (incluye atrasados y lo que ya está por vencer), qué se pagó y qué viene después.
export function monthBoard(services, payments, today) {
  const month = today.slice(0, 7);
  const active = services.filter((s) => s.nextDue).sort((a, b) => a.nextDue.localeCompare(b.nextDue));
  const isPending = (s) => s.nextDue.slice(0, 7) <= month || status(s, today).key !== 'ok';
  const paid = payments
    .filter((p) => p.date.startsWith(month) || (p.covers && p.period?.startsWith(month)))
    .sort((a, b) => b.date.localeCompare(a.date));
  const pending = active.filter(isPending);
  return {
    pending,
    paid,
    later: active.filter((s) => !isPending(s)),
    pendingTotal: pending.reduce((t, s) => t + amountDue(s), 0),
    paidTotal: paid.reduce((t, p) => t + Number(p.amount || 0), 0),
  };
}

export const showDate = (iso) => (iso ? iso.split('-').reverse().join('/') : '');
export const money = (n) => '$ ' + Number(n || 0).toLocaleString('es-CO', { maximumFractionDigits: 2 });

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
