import test from 'node:test';
import assert from 'node:assert/strict';
import { addMonths, status, migrate, recompute, serviceMonths, payMonth, putRecord, reminders, monthSummary, trend, yearSummary, backupDue, amountDue, monthBoard, fromISO } from '../src/logic.js';

test('el día 31 se ajusta a fin de mes y luego se recupera', () => {
  assert.equal(addMonths('2027-01-31', 1, 31), '2027-02-28');
  assert.equal(addMonths('2027-02-28', 1, 31), '2027-03-31');
  assert.equal(addMonths('2026-12-15', 1, 15), '2027-01-15');
});

test('estado de vencimiento', () => {
  const s = { nextDue: '2026-12-28', remindDays: 3 };
  assert.equal(status(s, '2026-12-26').key, 'soon');
  assert.equal(status(s, '2026-12-29').key, 'late');
  assert.equal(status(s, '2026-12-01').key, 'ok');
});

test('solo se programan avisos futuros, con identificadores únicos', () => {
  const r = reminders([{ id: 'a', name: 'Luz', nextDue: '2026-12-28', every: 1, dueDay: 28, remindDays: 3 }], fromISO('2026-12-26'));
  assert.ok(r.every((x) => x.at > fromISO('2026-12-26')));
  assert.equal(new Set(r.map((x) => x.id)).size, r.length);
  assert.equal(r[0].title, 'Luz vence HOY');
});

test('resumen mensual', () => {
  const p = [{ date: '2026-12-02', amount: 10 }, { date: '2026-12-20', amount: '5' }, { date: '2026-11-30', amount: 99 }];
  assert.equal(monthSummary(p, '2026-12').total, 15);
});

test('tablero del mes: pendiente, pagado y próximos', () => {
  const s = (id, nextDue) => ({ id, nextDue, bill: { amount: 10 }, remindDays: 3 });
  const b = monthBoard(
    [s('atrasado', '2026-11-20'), s('del mes', '2026-12-31'), s('por vencer', '2027-01-02'), s('después', '2027-01-25')],
    [{ date: '2026-12-05', amount: 7, covers: true, month: '2026-12' }, { date: '2026-11-28', amount: 3, covers: true, month: '2026-12' },
      { date: '2026-11-02', amount: 99, covers: true, month: '2026-11' }],
    '2026-12-30',
  );
  assert.deepEqual(b.pending.map((x) => x.id), ['atrasado', 'del mes', 'por vencer']);
  assert.deepEqual([b.pendingTotal, b.paid.length, b.paidTotal], [30, 2, 10]);
});

const paidIn = (month, extra = {}) => ({ id: month, serviceId: 'a', month, date: month + '-10', amount: 50, covers: true, ...extra });
const base = { id: 'a', every: 1, dueDay: 15, records: [], from: '2026-11-15', since: '2026-11' };

test('lo pendiente sale de las facturas y pagos del servicio', () => {
  assert.equal(recompute(base, []).nextDue, '2026-11-15');
  assert.equal(recompute(base, [paidIn('2026-11')]).nextDue, '2026-12-15');
  const s = { ...base, records: putRecord([], { month: '2026-12', due: '2026-12-20', amount: 80 }) };
  assert.deepEqual([recompute(s, [paidIn('2026-11')]).nextDue, recompute(s, [paidIn('2026-11')]).bill.amount], ['2026-12-20', 80]);
  assert.equal(recompute(s, [paidIn('2026-11'), paidIn('2026-12')]).nextDue, '2027-01-15');
  assert.equal(recompute({ ...base, every: 0 }, [paidIn('2026-11')]).nextDue, null);
});

test('la carpeta del servicio agrupa por mes', () => {
  const s = { ...base, records: putRecord([], { month: '2026-12', amount: 80 }) };
  const m = serviceMonths(s, [paidIn('2026-11'), paidIn('2026-12', { covers: false }), { ...paidIn('2026-10'), serviceId: 'otro' }]);
  assert.deepEqual(m.map((x) => [x.month, x.paid, x.total]), [['2026-12', false, 50], ['2026-11', true, 50]]);
});

test('un recibo antiguo va a su mes y uno reciente al pendiente', () => {
  const s = { ...base, nextDue: '2027-01-05' };
  assert.equal(payMonth(s, [], '2026-12-28'), '2027-01');
  assert.equal(payMonth(s, [], '2026-09-03'), '2026-09');
});

test('los datos anteriores se conservan al convertirlos', () => {
  const old = { id: 'a', every: 1, dueDay: 10, nextDue: '2027-01-10', bill: null };
  const { service, payments } = migrate(old, [{ serviceId: 'a', date: '2026-12-03', period: '2026-12-10', covers: true, bill: { amount: 70, files: ['f'] } }]);
  assert.equal(payments[0].month, '2026-12');
  assert.deepEqual(service.records, [{ month: '2026-12', due: '2026-12-10', amount: 70, files: ['f'] }]);
  assert.equal(recompute(service, payments).nextDue, '2027-01-10');
});

test('pagar no inventa la fecha límite ni el valor del mes siguiente', () => {
  const old = { id: 'a', every: 1, dueDay: 25, nextDue: '2027-01-25', amount: 70, keywords: ['agua'], bill: null };
  const { service, payments } = migrate(old, [{ serviceId: 'a', date: '2026-12-25', period: '2026-12-25', covers: true, amount: 70 }]);
  const s = recompute(service, payments);
  assert.deepEqual([s.nextMonth, s.nextDue, amountDue(s)], ['2027-01', null, 0]);
  assert.equal(status(s, '2027-01-02').text, 'Enero de 2027: falta la factura');
  assert.equal(monthBoard([s], payments, '2026-12-30').pending.length, 0);
  assert.equal(monthBoard([s], payments, '2027-01-02').pending.length, 1);
});

test('se puede revisar cualquier mes', () => {
  const s = { id: 'a', every: 1, dueDay: 12, nextMonth: '2027-01', nextDue: '2027-01-12', records: [{ month: '2026-10', due: '2026-10-12', amount: 40, files: [] }] };
  const paid = [{ serviceId: 'a', month: '2026-12', date: '2026-12-05', amount: 7, covers: true }];
  const view = (m) => monthBoard([s], paid, '2026-12-30', m);
  assert.deepEqual([view('2026-10').pendingTotal, view('2026-10').paid.length], [40, 0]);
  assert.deepEqual([view('2026-11').pending.length, view('2026-11').paid.length], [0, 0]);
  assert.equal(view('2027-02').pending[0].nextDue, '2027-02-12');
  assert.equal(view('2027-02').pendingTotal, 0);
});

test('pagar por adelantado no oculta meses; «sin cobro» los salta', () => {
  const paid = [paidIn('2026-11'), paidIn('2027-03')];
  assert.equal(recompute(base, paid).nextMonth, '2026-12');
  assert.equal(recompute({ ...base, skipped: ['2026-12'] }, paid).nextMonth, '2027-01');
  assert.equal(recompute({ ...base, every: 2 }, [paidIn('2026-12')]).nextMonth, '2027-02');
});

test('comparativo, resumen anual y aviso de copia', () => {
  const s = { ...base, records: [] };
  const paid = [paidIn('2026-11', { amount: 100 }), paidIn('2026-12', { amount: 130 })];
  assert.deepEqual(trend(s, paid).map((t) => [t.month, t.change]), [['2026-12', 30], ['2026-11', null]]);
  assert.equal(yearSummary(paid, '2026').total, 230);
  assert.deepEqual([backupDue(null, [], '2026-12-30'), backupDue('2026-11-01', [], '2026-12-30'), backupDue('2026-12-20', paid, '2026-12-30')], [false, true, false]);
});
