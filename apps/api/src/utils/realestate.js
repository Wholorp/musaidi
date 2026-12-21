// العقارات: عماير ووحدات (شقة، محل…) لكل وحدة مستأجر وعقد وإيجار يتكرر (شهري، كل 3، كل 6، سنوي).
// مواعيد السداد تنحسب من بداية العقد، وكل استلام ينسجل دخل في المالية بفئة «إيجارات».
import db from '../models/db.js';
import { addTransaction, toAmount, isDate } from './finance.js';
import { localDate } from './time.js';

// الجداول في models/migrations/001_initial.sql

export const PERIODS = [1, 3, 4, 6, 12];
const DAY = 86400000;
const pad = (n) => String(n).padStart(2, '0');
const text = (v, max) => String(v ?? '').trim().slice(0, max);
const round = (n) => Math.round(n * 100) / 100;
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);

// يضيف شهور لتاريخ، ويوم 31 في شهر أقصر يصير آخر يوم فيه
export function addMonths(date, months) {
  const [y, m, d] = date.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return `${target.getUTCFullYear()}-${pad(target.getUTCMonth() + 1)}-${pad(Math.min(d, last))}`;
}

// مواعيد سداد الوحدة بين تاريخين (شاملة)
export function dueDates(unit, from, to) {
  if (!unit.contract_start || !unit.rent || !PERIODS.includes(unit.period_months)) return [];
  const out = [];
  for (let k = 0; k < 600; k += 1) {
    const date = addMonths(unit.contract_start, k * unit.period_months);
    if (date > to || (unit.contract_end && date > unit.contract_end)) break;
    if (date >= from) out.push(date);
  }
  return out;
}

const unitsOf = (userId) => db.prepare(`
  SELECT u.*, p.name AS property_name FROM re_units u JOIN re_properties p ON p.id = u.property_id
  WHERE u.user_id = ? ORDER BY p.id, u.id
`).all(userId);

const paymentsOf = (userId) => {
  const map = new Map();
  for (const p of db.prepare('SELECT * FROM re_payments WHERE user_id = ?').all(userId)) map.set(`${p.unit_id}:${p.due_date}`, p);
  return map;
};

// كل الدفعات المستحقة من بداية كل عقد (أو آخر back يوم لو انطلب) لين أيام لقدام، مع حالة كل وحدة.
// ما فيه حد افتراضي لورا: إيجار ما انستلم من سنتين لازم يطلع متأخر، مو يختفي.
export function rentDues(userId, { today = localDate(), back = null, ahead = 60 } = {}) {
  const from = back === null ? '0000-01-01' : new Date(Date.parse(`${today}T00:00:00Z`) - back * DAY).toISOString().slice(0, 10);
  const to = new Date(Date.parse(`${today}T00:00:00Z`) + ahead * DAY).toISOString().slice(0, 10);
  const paid = paymentsOf(userId);
  const dues = [];
  for (const unit of unitsOf(userId)) {
    for (const date of dueDates(unit, from, to)) {
      const payment = paid.get(`${unit.id}:${date}`) || null;
      dues.push({
        unit_id: unit.id, property: unit.property_name, unit: unit.label, tenant: unit.tenant_name, phone: unit.tenant_phone,
        due_date: date, amount: unit.rent, payment,
        late_days: !payment && date < today ? daysBetween(date, today) : 0,
        in_days: !payment && date >= today ? daysBetween(today, date) : null,
      });
    }
  }
  return dues.sort((a, b) => a.due_date.localeCompare(b.due_date));
}

export function realEstateOverview(userId, today = localDate()) {
  const month = today.slice(0, 7);
  const dues = rentDues(userId, { today });
  const properties = db.prepare('SELECT * FROM re_properties WHERE user_id = ? ORDER BY id').all(userId);
  const units = unitsOf(userId).map((u) => {
    const mine = dues.filter((d) => d.unit_id === u.id);
    const next = mine.find((d) => !d.payment && d.due_date >= today) || null;
    const late = mine.filter((d) => !d.payment && d.due_date < today);
    const daysLeft = u.contract_end ? daysBetween(today, u.contract_end) : null;
    return { ...u, next_due: next?.due_date ?? null, late_count: late.length, late_amount: round(late.reduce((t, d) => t + d.amount, 0)), contract_days_left: daysLeft };
  });
  const sum = (xs) => round(xs.reduce((t, d) => t + d.amount, 0));
  const collectedThisMonth = round(db.prepare(
    "SELECT COALESCE(SUM(amount), 0) AS s FROM re_payments WHERE user_id = ? AND substr(paid_at, 1, 7) = ?"
  ).get(userId, month).s);
  return {
    today,
    totals: {
      expected_month: sum(dues.filter((d) => d.due_date.slice(0, 7) === month)),
      collected_month: collectedThisMonth,
      overdue: sum(dues.filter((d) => d.late_days > 0)),
      overdue_count: dues.filter((d) => d.late_days > 0).length,
      yearly: round(units.reduce((t, u) => t + (u.rent && PERIODS.includes(u.period_months) ? (u.rent * 12) / u.period_months : 0), 0)),
    },
    overdue: dues.filter((d) => d.late_days > 0),
    upcoming: dues.filter((d) => !d.payment && d.due_date >= today && d.in_days <= 45),
    // عقود تخلص خلال 60 يوم: يحتاج يجدد أو يدور مستأجر
    expiring: units.filter((u) => u.contract_days_left !== null && u.contract_days_left >= 0 && u.contract_days_left <= 60),
    properties: properties.map((p) => ({ ...p, units: units.filter((u) => u.property_id === p.id) })),
  };
}

// اللي يذكّر به البوت الصبح: الدفعات اليوم وبكرة، والمتأخر أول يوم وثالث يوم وكل أسبوع
export function rentsDueOn(userId, today) {
  return rentDues(userId, { today, ahead: 2 }).filter((d) => !d.payment && (
    d.in_days === 0 || d.in_days === 1 || d.late_days === 1 || d.late_days === 3 || (d.late_days > 0 && d.late_days % 7 === 0)
  ));
}

/* ── التعديل ── */
export function saveProperty(userId, body, id = null) {
  const name = text(body?.name, 80);
  if (!name) return { error: 'اكتب اسم العقار', status: 400 };
  const city = text(body?.city, 40) || null;
  if (id) {
    const info = db.prepare('UPDATE re_properties SET name = ?, city = ? WHERE id = ? AND user_id = ?').run(name, city, id, userId);
    return info.changes ? { ok: true } : { error: 'غير موجود', status: 404 };
  }
  return { id: Number(db.prepare('INSERT INTO re_properties (user_id, name, city) VALUES (?, ?, ?)').run(userId, name, city).lastInsertRowid) };
}

// دخل الإيجار اللي انسجل من دفعات هالوحدات. الحذف هنا لتصحيح إدخال غلط، فيروح دخله معه مثل التراجع عن دفعة
function deleteRentIncome(userId, unitIds) {
  const payments = db.prepare('SELECT transaction_id FROM re_payments WHERE unit_id = ? AND user_id = ? AND transaction_id IS NOT NULL');
  const remove = db.prepare('DELETE FROM fin_transactions WHERE id = ? AND user_id = ?');
  for (const unitId of unitIds) for (const p of payments.all(unitId, userId)) remove.run(p.transaction_id, userId);
}

export function deleteProperty(userId, id) {
  if (!db.prepare('SELECT 1 FROM re_properties WHERE id = ? AND user_id = ?').get(id, userId)) return { error: 'غير موجود', status: 404 };
  db.transaction(() => {
    const units = db.prepare('SELECT id FROM re_units WHERE property_id = ? AND user_id = ?').all(id, userId).map((u) => u.id);
    deleteRentIncome(userId, units);
    db.prepare('DELETE FROM re_payments WHERE unit_id IN (SELECT id FROM re_units WHERE property_id = ? AND user_id = ?)').run(id, userId);
    db.prepare('DELETE FROM re_units WHERE property_id = ? AND user_id = ?').run(id, userId);
    db.prepare('DELETE FROM re_properties WHERE id = ? AND user_id = ?').run(id, userId);
  })();
  return { ok: true };
}

function readUnit(body) {
  const label = text(body?.label, 60);
  if (!label) return { error: 'اكتب اسم الوحدة (مثل شقة 3)' };
  const rent = body?.rent === '' || body?.rent == null ? null : toAmount(body.rent);
  if (body?.rent && rent === null) return { error: 'مبلغ الإيجار غير صالح' };
  const period = Number(body?.period_months || 12);
  if (!PERIODS.includes(period)) return { error: 'مدة الدفع غير معروفة' };
  const start = body?.contract_start || null;
  const end = body?.contract_end || null;
  if ((start && !isDate(start)) || (end && !isDate(end))) return { error: 'التاريخ غير صالح' };
  if (start && end && end <= start) return { error: 'نهاية العقد لازم بعد بدايته' };
  const phone = text(body?.tenant_phone, 20).replace(/[^\d+]/g, '') || null;
  return { label, rent, period_months: period, contract_start: start, contract_end: end, tenant_name: text(body?.tenant_name, 60) || null, tenant_phone: phone };
}

export function saveUnit(userId, body, id = null) {
  const unit = readUnit(body);
  if (unit.error) return { error: unit.error, status: 400 };
  const keys = Object.keys(unit);
  if (id) {
    const info = db.prepare(`UPDATE re_units SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ? AND user_id = ?`)
      .run(...keys.map((k) => unit[k]), id, userId);
    return info.changes ? { ok: true } : { error: 'غير موجود', status: 404 };
  }
  const property = db.prepare('SELECT id FROM re_properties WHERE id = ? AND user_id = ?').get(Number(body?.property_id), userId);
  if (!property) return { error: 'العقار غير موجود', status: 404 };
  const info = db.prepare(`INSERT INTO re_units (user_id, property_id, ${keys.join(', ')}) VALUES (?, ?, ${keys.map(() => '?').join(', ')})`)
    .run(userId, property.id, ...keys.map((k) => unit[k]));
  const newId = Number(info.lastInsertRowid);
  // عقد بادي من قبل: الدفعات اللي قبل اليوم غالباً مستلمة، فنعلّمها بدون ما نضيفها دخل هالشهر
  if (body?.past_paid !== false && unit.contract_start) markPastPaid(userId, { ...unit, id: newId });
  return { id: newId };
}

function markPastPaid(userId, unit) {
  const yesterday = new Date(Date.parse(`${localDate()}T00:00:00Z`) - DAY).toISOString().slice(0, 10);
  const insert = db.prepare('INSERT OR IGNORE INTO re_payments (user_id, unit_id, due_date, amount, paid_at) VALUES (?, ?, ?, ?, ?)');
  for (const date of dueDates(unit, unit.contract_start, yesterday)) insert.run(userId, unit.id, date, unit.rent, date);
}

export function deleteUnit(userId, id) {
  if (!db.prepare('SELECT 1 FROM re_units WHERE id = ? AND user_id = ?').get(id, userId)) return { error: 'غير موجود', status: 404 };
  db.transaction(() => {
    deleteRentIncome(userId, [id]);
    db.prepare('DELETE FROM re_payments WHERE unit_id = ? AND user_id = ?').run(id, userId);
    db.prepare('DELETE FROM re_units WHERE id = ? AND user_id = ?').run(id, userId);
  })();
  return { ok: true };
}

// استلام دفعة: تنسجل على موعدها، ومعها دخل في المالية
export function payRent(userId, unitId, { due_date: due, amount, date } = {}) {
  const unit = db.prepare(`
    SELECT u.*, p.name AS property_name FROM re_units u JOIN re_properties p ON p.id = u.property_id WHERE u.id = ? AND u.user_id = ?
  `).get(unitId, userId);
  if (!unit) return { error: 'الوحدة غير موجودة', status: 404 };
  if (!isDate(due)) return { error: 'موعد الدفعة غير صالح', status: 400 };
  const paidAt = isDate(date) ? date : localDate();
  const value = amount === undefined || amount === null || amount === '' ? unit.rent : toAmount(amount);
  if (!value) return { error: 'المبلغ غير صالح', status: 400 };
  // الدفعة تنسجل على موعد من مواعيد الوحدة، عشان المتأخر يختفي فعلاً لما ينستلم
  if (!dueDates(unit, due, due).length) {
    const near = dueDates(unit, addMonths(due, -unit.period_months), addMonths(due, unit.period_months));
    return { error: `${due} مو من مواعيد دفع هالوحدة${near.length ? `، أقرب مواعيدها: ${near.join('، ')}` : ''}`, status: 400 };
  }
  if (db.prepare('SELECT 1 FROM re_payments WHERE unit_id = ? AND due_date = ?').get(unit.id, due)) {
    return { error: 'هالدفعة مسجلة من قبل', status: 409 };
  }
  return db.transaction(() => {
    const tx = addTransaction(userId, {
      kind: 'income', amount: value, category: 'إيجارات', date: paidAt,
      title: `إيجار ${unit.label} · ${unit.property_name}${unit.tenant_name ? ` (${unit.tenant_name})` : ''}`,
    });
    if (tx.error) throw new Error(tx.error);
    db.prepare('INSERT INTO re_payments (user_id, unit_id, due_date, amount, paid_at, transaction_id) VALUES (?, ?, ?, ?, ?, ?)')
      .run(userId, unit.id, due, value, paidAt, tx.id);
    return { ok: true };
  })();
}

export function undoRentPayment(userId, paymentId) {
  const p = db.prepare('SELECT * FROM re_payments WHERE id = ? AND user_id = ?').get(paymentId, userId);
  if (!p) return { error: 'غير موجود', status: 404 };
  db.transaction(() => {
    if (p.transaction_id) db.prepare('DELETE FROM fin_transactions WHERE id = ? AND user_id = ?').run(p.transaction_id, userId);
    db.prepare('DELETE FROM re_payments WHERE id = ?').run(p.id);
  })();
  return { ok: true };
}

/* ── بوت الواتساب ── */
// يلقى العقار برقمه أو باسمه: الاسم المطابق أول، وإلا اللي يحتويه لو هو واحد بس.
// يرجع { property } أو { ambiguous: [أسماء] } لو الاسم يطابق أكثر من عقار، أو {} لو ما لقى شي.
function matchProperty(userId, ref) {
  if (ref === undefined || ref === null || ref === '') return {};
  if (/^\d+$/.test(String(ref))) return { property: db.prepare('SELECT * FROM re_properties WHERE id = ? AND user_id = ?').get(Number(ref), userId) };
  const name = text(ref, 80);
  const exact = db.prepare('SELECT * FROM re_properties WHERE user_id = ? AND lower(trim(name)) = lower(?)').get(userId, name);
  if (exact) return { property: exact, exact: true };
  const partial = db.prepare("SELECT * FROM re_properties WHERE user_id = ? AND name LIKE '%' || ? || '%'").all(userId, name);
  if (partial.length === 1) return { property: partial[0] };
  if (partial.length > 1) return { ambiguous: partial.map((p) => p.name) };
  return {};
}

const findProperty = (userId, ref) => matchProperty(userId, ref).property || null;

// حالة العقارات مختصرة وبأرقامها عشان البوت يعدّل عليها
export function botOverview(userId) {
  const r = realEstateOverview(userId);
  const short = ({ unit_id, property, unit, tenant, amount, due_date, late_days, in_days }) => ({ unit_id, property, unit, tenant, amount, due_date, late_days, in_days });
  return {
    totals: r.totals,
    overdue: r.overdue.map(short),
    upcoming: r.upcoming.slice(0, 15).map(short),
    expiring: r.expiring.map(({ id, label, tenant_name, contract_end, contract_days_left }) => ({ unit_id: id, unit: label, tenant: tenant_name, contract_end, days_left: contract_days_left })),
    properties: r.properties.map((p) => ({
      id: p.id, name: p.name, city: p.city,
      units: p.units.map((u) => ({
        id: u.id, label: u.label, tenant: u.tenant_name, phone: u.tenant_phone, rent: u.rent, period_months: u.period_months,
        contract_start: u.contract_start, contract_end: u.contract_end, next_due: u.next_due, late_count: u.late_count, late_amount: u.late_amount,
      })),
    })),
  };
}

export function botSaveProperty(userId, body) {
  if (body?.id) {
    const current = findProperty(userId, body.id);
    if (!current) return { error: 'العقار غير موجود', status: 404 };
    return saveProperty(userId, { name: body.name ?? current.name, city: body.city ?? current.city }, current.id);
  }
  // بس الاسم المطابق يعتبر مكرر: «النخيل» جنب «عمارة النخيل» عقار ثاني
  if (matchProperty(userId, body?.name).exact) return { error: 'فيه عقار بنفس الاسم', status: 409 };
  return saveProperty(userId, body);
}

const UNIT_FIELDS = ['label', 'rent', 'period_months', 'contract_start', 'contract_end', 'tenant_name', 'tenant_phone'];

// وحدة جديدة أو تعديل وحدة. التعديل يغيّر بس الحقول اللي وصلت
export function botSaveUnit(userId, body = {}) {
  if (body.id) {
    const current = db.prepare('SELECT * FROM re_units WHERE id = ? AND user_id = ?').get(Number(body.id), userId);
    if (!current) return { error: 'الوحدة غير موجودة', status: 404 };
    const merged = Object.fromEntries(UNIT_FIELDS.map((k) => [k, body[k] !== undefined ? body[k] : current[k]]));
    return saveUnit(userId, merged, current.id);
  }
  const match = matchProperty(userId, body.property);
  if (match.ambiguous) return { error: `فيه أكثر من عقار بهالاسم: ${match.ambiguous.join('، ')}. حدد أي واحد.`, status: 409 };
  let property = match.property;
  // اسم جديد (مو رقم) ينشئ العقار
  if (!property && body.property && !/^\d+$/.test(String(body.property))) {
    const made = saveProperty(userId, { name: body.property });
    property = made.error ? null : db.prepare('SELECT * FROM re_properties WHERE id = ?').get(made.id);
  }
  if (!property) return { error: 'حدد العقار باسمه', status: 400 };
  const made = saveUnit(userId, { ...body, property_id: property.id });
  return made.error ? made : { ...made, property: property.name };
}

// استلام إيجار. بدون موعد: أقدم دفعة ما انستلمت (المتأخرة أول، وإلا الجاية)
export function botPayRent(userId, body = {}) {
  const unitId = Number(body.unit_id);
  let due = body.due_date;
  if (!due) {
    const open = rentDues(userId, { ahead: 400 }).find((d) => d.unit_id === unitId && !d.payment);
    if (!open) return { error: 'ما فيه دفعة مستحقة على هالوحدة', status: 400 };
    due = open.due_date;
  }
  const result = payRent(userId, unitId, { due_date: due, amount: body.amount, date: body.date });
  return result.error ? result : { ...result, due_date: due };
}

export function botDelete(userId, { kind, id } = {}) {
  if (kind === 'property') return deleteProperty(userId, Number(id));
  if (kind === 'unit') return deleteUnit(userId, Number(id));
  if (kind === 'payment') return undoRentPayment(userId, Number(id));
  return { error: 'حدد property أو unit أو payment', status: 400 };
}
