import test from 'node:test';
import assert from 'node:assert/strict';
import { addMonths, status, afterPayment, reminders, monthSummary, monthBoard, fromISO } from '../src/logic.js';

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

test('pagar avanza el período; un pago único queda cerrado', () => {
  assert.equal(afterPayment({ nextDue: '2026-12-10', every: 2, dueDay: 10, bill: {} }).nextDue, '2027-02-10');
  assert.equal(afterPayment({ nextDue: '2026-12-10', every: 0 }).nextDue, null);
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
  const s = (id, nextDue) => ({ id, nextDue, amount: 10, remindDays: 3 });
  const b = monthBoard(
    [s('atrasado', '2026-11-20'), s('del mes', '2026-12-31'), s('por vencer', '2027-01-02'), s('después', '2027-01-25')],
    [{ date: '2026-12-05', amount: 7, covers: true, period: '2026-12-05' }, { date: '2026-11-28', amount: 3, covers: true, period: '2026-12-01' },
      { date: '2026-11-02', amount: 99, covers: true, period: '2026-11-02' }],
    '2026-12-30',
  );
  assert.deepEqual(b.pending.map((x) => x.id), ['atrasado', 'del mes', 'por vencer']);
  assert.deepEqual(b.later.map((x) => x.id), ['después']);
  assert.deepEqual([b.pendingTotal, b.paid.length, b.paidTotal], [30, 2, 10]);
});
