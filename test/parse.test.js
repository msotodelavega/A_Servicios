import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAmount, parseDocument, matchService, findAccount, suggestName } from '../src/parse.js';

test('formatos de valor', () => {
  for (const [t, n] of [['98.500', 98500], ['98,500.00', 98500], ['1.234.567,89', 1234567.89], ['98500', 98500]]) assert.equal(parseAmount(t), n);
});

test('comprobante de transferencia', () => {
  const d = parseDocument(`¡Transferencia exitosa!
Comprobante No. 0000012345
26 dic 2026 - 10:30 a.m.
Para
Acueducto Municipal
¿Cuánto?
$ 54.200,00`, '2026-12-26');
  assert.deepEqual([d.kind, d.amount, d.date, d.ref, d.payee], ['receipt', 54200, '2026-12-26', '0000012345', 'acueducto municipal']);
});

test('pago PSE con el valor en la línea siguiente', () => {
  const d = parseDocument(`Transacción APROBADA
Empresa: ENEL Colombia
Referencia de pago
123456789
Valor pagado
$98.500
Fecha: 24/12/2026
PSE CUS: 55501234`, '2026-12-26');
  assert.deepEqual([d.kind, d.amount, d.date, d.method], ['receipt', 98500, '2026-12-24', 'PSE / en línea']);
});

test('factura con fecha límite', () => {
  const d = parseDocument(`Factura de venta
Periodo facturado: noviembre
Fecha límite de pago 15 de enero de 2027
Total a pagar $ 89.900`, '2026-12-26');
  assert.deepEqual([d.kind, d.amount, d.dueDate], ['bill', 89900, '2027-01-15']);
});

test('reconoce el servicio por número de cuenta, nombre o empresa; si hay empate, no adivina', () => {
  const services = [{ name: 'Luz', account: '' }, { name: 'Agua', account: 'Contrato 778899' }];
  const match = (text, list = services) => matchService(parseDocument(text, '2026-12-26'), list)?.name;
  assert.equal(match('pago exitoso ENEL'), 'Luz');
  assert.equal(match('pago exitoso referencia 778 899'), 'Agua');
  assert.equal(match('pago exitoso'), undefined);
  assert.equal(match('pago exitoso claro', [{ name: 'Internet' }, { name: 'Celular' }]), undefined);
});

test('comprobante de billetera con "Pago en" y fecha larga', () => {
  const d = parseDocument(`Pago realizado
Pago en
Aguas De Ejemplo
¿Cuánto?
$ 123.456,00
Fecha
25 de diciembre de 2026 a las 12:00 p. m.
Referencia
M01234567
¿De dónde salió la plata?
Disponible`, '2026-12-29');
  assert.deepEqual([d.kind, d.amount, d.date, d.ref, d.payee, d.method], ['receipt', 123456, '2026-12-25', 'M01234567', 'aguas de ejemplo', 'Transferencia']);
  assert.equal(matchService(d, [{ name: 'Agua' }, { name: 'Luz' }])?.name, 'Agua');
});

test('nombre propuesto y número de contrato', () => {
  const d = parseDocument('Factura de venta\nAcueducto\nContrato: 7788991\nTotal a pagar $ 80.000', '2026-12-30');
  assert.deepEqual([suggestName(d), findAccount(d.text)], ['Agua', '7788991']);
  assert.equal(suggestName({ payee: 'aguas de cartagena', text: '' }), 'Aguas de Cartagena');
});
