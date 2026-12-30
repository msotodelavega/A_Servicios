// Interpreta el texto leído de un recibo o factura.
import { toISO } from './logic.js';

export const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();

// Admite 98.500 · 98,500.00 · 98.500,00 · 98500
export function parseAmount(text) {
  let t = String(text).replace(/\s/g, '');
  const dec = t.match(/[.,](\d{1,2})$/);
  if (dec) t = t.slice(0, -dec[0].length);
  const n = Number(t.replace(/[.,]/g, '') + (dec ? '.' + dec[1] : ''));
  return Number.isFinite(n) ? n : 0;
}

const MONEY = /(\$|cop\s?)?\s?(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)/gi;
const moneyIn = (line) =>
  [...line.matchAll(MONEY)]
    .map((m) => ({ sign: !!m[1], grouped: /[.,]\d{3}/.test(m[2]), value: parseAmount(m[2]), raw: m[2] }))
    // Un número largo sin símbolo ni separadores suele ser una referencia, no un valor.
    .filter((m) => (m.sign || m.grouped) && m.value >= 100);

const AMOUNT_LABELS = [/total a pagar|valor a pagar|pague este valor/, /valor (pagado|del pago|de la (transaccion|transferencia)|enviado|transferido)|total pagado/,
  /\b(valor|monto|importe|cuanto)\b/, /\btotal\b/];

function findAmount(lines) {
  for (const label of AMOUNT_LABELS) {
    for (let i = 0; i < lines.length; i++) {
      if (!label.test(lines[i])) continue;
      for (const line of lines.slice(i, i + 3)) {
        const m = moneyIn(line)[0];
        if (m) return m.value;
      }
    }
  }
  const signed = lines.flatMap(moneyIn).filter((m) => m.sign);
  return signed.length ? Math.max(...signed.map((m) => m.value)) : 0;
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MONTH = '(ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)[a-z]*';
function makeDate(y, m, d) {
  y = Number(y);
  if (y < 100) y += 2000;
  const date = new Date(y, m - 1, d, 12);
  return y > 2000 && date.getMonth() === m - 1 && date.getDate() === Number(d) ? toISO(date) : '';
}
const monthNum = (name) => MONTHS.indexOf(name === 'set' ? 'sep' : name) + 1;

function dateIn(line) {
  let m;
  if ((m = line.match(/\b(20\d\d)[-/](\d{1,2})[-/](\d{1,2})\b/))) return makeDate(m[1], +m[2], +m[3]);
  if ((m = line.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d\d|\d\d)\b/))) return makeDate(m[3], +m[2], +m[1]);
  if ((m = line.match(new RegExp(`\\b(\\d{1,2})(?: de | |[-/])${MONTH}\\.?(?: de | del | |[-/]|, ?)(20\\d\\d)`)))) return makeDate(m[3], monthNum(m[2]), +m[1]);
  if ((m = line.match(new RegExp(`\\b${MONTH}\\.? (\\d{1,2})(?:, ?| de | |/)(20\\d\\d)`)))) return makeDate(m[3], monthNum(m[1]), +m[2]);
  return '';
}

const DUE = /fecha (limite|de vencimiento|oportuna)|pague? (antes|hasta)|pago oportuno|vence|sin recargo/;
function findDate(lines, label) {
  for (let i = 0; i < lines.length; i++) {
    if (!label.test(lines[i])) continue;
    for (const line of lines.slice(i, i + 3)) {
      const d = dateIn(line);
      if (d) return d;
    }
  }
  return '';
}

const RECEIPT = /(pago|transaccion|transferencia|envio) (fue )?(exitos[oa]|realizad[oa]|aprobad[oa]|enviad[oa])|comprobante|pagaste|enviaste|transferiste|\baprobad[oa]\b|\bexitos[oa]\b|numero de (aprobacion|confirmacion)|\bcus\b/;
const BILL = /total a pagar|fecha (limite|de vencimiento|oportuna)|pague (antes|hasta)|pago oportuno|factura de venta|periodo facturado|fecha de suspension/;
const REF = /(?:comprobante|referencia|aprobacion|autorizacion|confirmacion|\bcus\b|transaccion)\s*(?:n[o°º]\.?|numero|num\.?|#)?\s*[:.#-]?\s*([a-z]?\d[\d-]{3,})/;

function findRef(lines) {
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(REF);
    if (m) return m[1].toUpperCase();
    if (/comprobante|referencia|aprobacion|\bcus\b|numero de (transaccion|confirmacion)/.test(lines[i])) {
      const next = lines[i + 1]?.match(/^[#: ]*([a-z]?\d{4,})$/);
      if (next) return next[1].toUpperCase();
    }
  }
  return '';
}

// A quién se le pagó; sirve para reconocer el mismo servicio la próxima vez.
function findPayee(lines) {
  const label = /^(?:pago en|para|destino|convenio|empresa|comercio|pagaste a|enviaste a|producto destino|nombre del (?:comercio|convenio))\b\s*:?\s*/;
  for (let i = 0; i < lines.length; i++) {
    if (!label.test(lines[i])) continue;
    const value = lines[i].replace(label, '') || lines[i + 1] || '';
    if (/[a-z]{3}/.test(value)) return value.slice(0, 40).trim();
  }
  return '';
}

export function parseDocument(text, today) {
  const lines = String(text).split('\n').map(norm).filter(Boolean);
  const all = lines.join('\n');
  // "Comprobante" pesa más que las frases de factura: algunos recibos citan el valor a pagar.
  const kind = RECEIPT.test(all) ? 'receipt' : BILL.test(all) ? 'bill' : '';
  const dueDate = findDate(lines, DUE);
  const paid = findDate(lines, /fecha( y hora)?( de)?( la)? ?(pago|transaccion|transferencia|operacion)?/) || lines.map(dateIn).find(Boolean) || '';
  const method = /\bpse\b/.test(all) ? 'PSE / en línea' : /tarjeta (de )?(credito|debito)/.test(all) ? 'Tarjeta'
    : /nequi|de donde salio la plata|daviplata|bancolombia|davivienda|bbva|transfer|enviaste|transferiste|bre-?b/.test(all) ? 'Transferencia' : 'Otro';
  return { kind, amount: findAmount(lines), date: paid && paid <= today ? paid : '', dueDate, ref: findRef(lines), payee: findPayee(lines), method, text: all };
}

const HINTS = {
  'energia|luz|electricidad': ['energia', 'enel', 'codensa', 'epm', 'celsia', 'emcali', 'afinia', 'air-e', 'essa', 'chec', 'cens', 'electrificadora'],
  'agua|acueducto': ['acueducto', 'alcantarillado', 'aguas', 'triple a', 'eaab'],
  'gas': ['gas natural', 'vanti', 'gases', 'surtigas', 'efigas'],
  'internet|television|tv|telefono|celular|plan': ['claro', 'tigo', 'movistar', 'etb', 'directv', 'wom'],
  'administracion': ['administracion', 'conjunto', 'copropiedad', 'edificio'],
};
const has = (text, word) => new RegExp(`(^|[^a-z0-9])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`).test(text);

// Número de contrato o suscriptor de una factura, para reconocerla la próxima vez.
export function findAccount(text) {
  const m = text.match(/(?:contrato|poliza|\bnic\b|numero de cuenta|cuenta contrato|suscriptor|codigo de usuario)\s*(?:n[o°º]\.?|numero|#)?\s*[:.#-]?\s*(\d{5,})/);
  return m ? m[1] : '';
}

// Nombre propuesto para un servicio nuevo: a quién se pagó o, si no se sabe, el tipo de servicio.
export function suggestName(doc) {
  if (doc.payee) {
    return doc.payee.split(' ').map((w, i) => (i && /^(de|del|la|las|los|y)$/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
  }
  const names = ['Energía', 'Agua', 'Gas', 'Internet', 'Administración'];
  const found = Object.values(HINTS).flatMap((words, i) => (words.some((w) => has(doc.text, w)) ? [names[i]] : []));
  return found.length === 1 ? found[0] : '';
}

// Devuelve el servicio solo si uno supera claramente a los demás.
export function matchService(doc, services) {
  const digits = doc.text.replace(/(\d)[ .-](?=\d)/g, '$1');
  const scored = services.map((s) => {
    let score = 0;
    const account = norm(s.account);
    const number = account.replace(/[^\d]/g, '');
    if (number.length >= 5 && digits.includes(number)) score += 10;
    if ((s.keywords || []).some((k) => doc.text.includes(k))) score += 8;
    const names = [norm(s.name), account.replace(/\d/g, '').trim()].filter((n) => n.length >= 3);
    if (names.some((n) => has(doc.text, n))) score += 5;
    for (const [keys, words] of Object.entries(HINTS)) {
      if (keys.split('|').some((k) => has(norm(s.name), k)) && words.some((w) => has(doc.text, w))) score += 3;
    }
    return { s, score };
  }).sort((a, b) => b.score - a.score);
  return scored[0]?.score > 0 && scored[0].score > (scored[1]?.score || 0) ? scored[0].s : null;
}
