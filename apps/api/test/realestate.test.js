// Characterization tests for src/utils/realestate.js (rent due dates, payments, bot helpers).
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { db, newUser } from './helpers.js';

const re = await import('../src/utils/realestate.js');
const { localDate, shiftDate } = await import('../src/utils/time.js');

const unitRow = (id) => db.prepare('SELECT * FROM re_units WHERE id = ?').get(id);
const paymentsOf = (unitId) => db.prepare('SELECT * FROM re_payments WHERE unit_id = ? ORDER BY due_date').all(unitId);

function property(userId, name = 'عمارة النخيل') {
  return re.saveProperty(userId, { name, city: 'جدة' }).id;
}
function unit(userId, propertyId, fields = {}) {
  const r = re.saveUnit(userId, { property_id: propertyId, label: 'شقة 1', rent: 12000, period_months: 12, past_paid: false, ...fields });
  assert.ok(r.id, JSON.stringify(r));
  return r.id;
}

describe('addMonths / dueDates', () => {
  test('addMonths keeps the day, clamped to the month end', () => {
    assert.equal(re.addMonths('2025-01-31', 1), '2025-02-28');
    assert.equal(re.addMonths('2024-01-31', 1), '2024-02-29');
    assert.equal(re.addMonths('2025-01-31', 4), '2025-05-31');
    assert.equal(re.addMonths('2025-01-31', 8), '2025-09-30');
    assert.equal(re.addMonths('2025-11-15', 3), '2026-02-15');
  });

  test('PERIODS and the number of dues in one year for each', () => {
    assert.deepEqual(re.PERIODS, [1, 3, 4, 6, 12]);
    const counts = re.PERIODS.map((p) => re.dueDates({ contract_start: '2025-01-15', rent: 100, period_months: p }, '2025-01-01', '2025-12-31').length);
    assert.deepEqual(counts, [12, 4, 3, 2, 1]);
  });

  test('every 4 months from Jan 31: each date is computed from the start, so May 31 then Sep 30 then Jan 31', () => {
    const u = { contract_start: '2025-01-31', rent: 5000, period_months: 4 };
    assert.deepEqual(re.dueDates(u, '2025-01-01', '2026-01-31'), ['2025-01-31', '2025-05-31', '2025-09-30', '2026-01-31']);
    assert.deepEqual(re.dueDates(u, '2025-02-01', '2025-12-31'), ['2025-05-31', '2025-09-30'], 'from/to are inclusive filters');
  });

  test('monthly from the 31st, quarterly and half-yearly', () => {
    assert.deepEqual(re.dueDates({ contract_start: '2025-01-31', rent: 1, period_months: 1 }, '2025-01-01', '2025-04-30'),
      ['2025-01-31', '2025-02-28', '2025-03-31', '2025-04-30']);
    assert.deepEqual(re.dueDates({ contract_start: '2025-11-30', rent: 1, period_months: 3 }, '2025-01-01', '2026-06-30'),
      ['2025-11-30', '2026-02-28', '2026-05-30']);
    assert.deepEqual(re.dueDates({ contract_start: '2025-08-31', rent: 1, period_months: 6 }, '2025-01-01', '2026-12-31'),
      ['2025-08-31', '2026-02-28', '2026-08-31']);
  });

  test('stops after contract_end; no dues without start, rent or a known period', () => {
    assert.deepEqual(re.dueDates({ contract_start: '2025-01-01', contract_end: '2025-03-15', rent: 1, period_months: 1 }, '2024-01-01', '2026-01-01'),
      ['2025-01-01', '2025-02-01', '2025-03-01']);
    assert.deepEqual(re.dueDates({ contract_start: null, rent: 1, period_months: 1 }, '2024-01-01', '2026-01-01'), []);
    assert.deepEqual(re.dueDates({ contract_start: '2025-01-01', rent: null, period_months: 1 }, '2024-01-01', '2026-01-01'), []);
    assert.deepEqual(re.dueDates({ contract_start: '2025-01-01', rent: 1, period_months: 2 }, '2024-01-01', '2026-01-01'), []);
  });
});

describe('saveProperty / saveUnit validation', () => {
  test('property needs a name; update/delete of a missing one is 404', () => {
    const u = newUser();
    assert.deepEqual(re.saveProperty(u.id, { name: '  ' }), { error: 'اكتب اسم العقار', status: 400 });
    const id = property(u.id);
    assert.deepEqual(re.saveProperty(u.id, { name: 'جديد' }, id), { ok: true });
    assert.equal(re.saveProperty(u.id, { name: 'x' }, 99999).status, 404);
    assert.equal(re.deleteProperty(u.id, 99999).status, 404);
  });

  test('unit validation messages', () => {
    const u = newUser();
    const p = property(u.id);
    const err = (body) => re.saveUnit(u.id, { property_id: p, label: 'شقة', ...body }).error;
    assert.equal(err({ label: '' }), 'اكتب اسم الوحدة (مثل شقة 3)');
    assert.equal(err({ rent: 'abc' }), 'مبلغ الإيجار غير صالح');
    assert.equal(err({ period_months: 2 }), 'مدة الدفع غير معروفة');
    assert.equal(err({ contract_start: '2025-13-01' }), 'التاريخ غير صالح');
    assert.equal(err({ contract_start: '2025-05-01', contract_end: '2025-05-01' }), 'نهاية العقد لازم بعد بدايته');
    assert.deepEqual(re.saveUnit(u.id, { property_id: 99999, label: 'شقة' }), { error: 'العقار غير موجود', status: 404 });
    const id = re.saveUnit(u.id, { property_id: p, label: 'محل', tenant_phone: '+966 55-123 4567' }).id;
    const row = unitRow(id);
    assert.equal(row.tenant_phone, '+966551234567');
    assert.equal(row.period_months, 12, 'defaults to yearly');
    assert.equal(row.rent, null);
  });

  test('a unit whose contract started in the past gets its past dues marked paid, without income transactions', () => {
    const u = newUser();
    const p = property(u.id);
    const id = re.saveUnit(u.id, { property_id: p, label: 'شقة قديمة', rent: 1000, period_months: 1, contract_start: '2020-01-15', contract_end: '2020-04-30' }).id;
    assert.deepEqual(paymentsOf(id).map((x) => [x.due_date, x.paid_at, x.amount, x.transaction_id]), [
      ['2020-01-15', '2020-01-15', 1000, null], ['2020-02-15', '2020-02-15', 1000, null],
      ['2020-03-15', '2020-03-15', 1000, null], ['2020-04-15', '2020-04-15', 1000, null],
    ]);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM fin_transactions WHERE user_id = ?').get(u.id).n, 0);
    const skip = re.saveUnit(u.id, { property_id: p, label: 'بدون', rent: 1000, period_months: 1, contract_start: '2020-01-15', past_paid: false }).id;
    assert.deepEqual(paymentsOf(skip), []);
  });
});

describe('rentDues / rentsDueOn / realEstateOverview with a fixed today', () => {
  test('late_days and in_days are relative to today; paid dues have neither', () => {
    const u = newUser();
    const p = property(u.id, 'برج');
    const a = unit(u.id, p, { label: 'A', rent: 1000, period_months: 1, contract_start: '2025-01-10' });
    re.payRent(u.id, a, { due_date: '2025-02-10', date: '2025-02-11' });
    const dues = re.rentDues(u.id, { today: '2025-03-12', back: 60, ahead: 30 });
    assert.deepEqual(dues.map((d) => [d.due_date, d.late_days, d.in_days, Boolean(d.payment)]), [
      ['2025-02-10', 0, null, true],
      ['2025-03-10', 2, null, false],
      ['2025-04-10', 0, 29, false],
    ]);
    assert.deepEqual(Object.keys(dues[0]).sort(), ['amount', 'due_date', 'in_days', 'late_days', 'payment', 'phone', 'property', 'tenant', 'unit', 'unit_id']);
    assert.equal(dues[1].property, 'برج');
  });

  test('dues are reported from the contract start, however old (back limits only when asked)', () => {
    const u = newUser();
    const p = property(u.id);
    unit(u.id, p, { rent: 1000, period_months: 12, contract_start: '2023-01-01' });
    const dues = re.rentDues(u.id, { today: '2025-03-01' });
    assert.deepEqual(dues.map((d) => [d.due_date, d.late_days]), [['2023-01-01', 790], ['2024-01-01', 425], ['2025-01-01', 59]]);
    assert.deepEqual(re.rentDues(u.id, { today: '2025-03-01', back: 365 }).map((d) => d.due_date), ['2025-01-01']);
  });

  test('rentsDueOn reminds today, tomorrow, and when late 1 day, 3 days and every 7 days', () => {
    const u = newUser();
    const p = property(u.id);
    unit(u.id, p, { rent: 500, period_months: 1, contract_start: '2025-01-10', contract_end: '2025-01-31' });
    const on = (today) => re.rentsDueOn(u.id, today).map((d) => [d.due_date, d.late_days, d.in_days]);
    assert.deepEqual(on('2025-01-09'), [['2025-01-10', 0, 1]]);
    assert.deepEqual(on('2025-01-10'), [['2025-01-10', 0, 0]]);
    assert.deepEqual(on('2025-01-11'), [['2025-01-10', 1, null]]);
    assert.deepEqual(on('2025-01-12'), []);
    assert.deepEqual(on('2025-01-13'), [['2025-01-10', 3, null]]);
    assert.deepEqual(on('2025-01-17'), [['2025-01-10', 7, null]]);
    assert.deepEqual(on('2025-01-24'), [['2025-01-10', 14, null]]);
    assert.deepEqual(on('2025-01-08'), []);
  });

  test('overview totals: expected this month, collected by paid_at month, overdue, yearly, expiring contracts', () => {
    const u = newUser();
    const p = property(u.id, 'مجمع');
    const a = unit(u.id, p, { label: 'A', rent: 1000, period_months: 1, contract_start: '2025-01-05', contract_end: '2025-04-20' });
    unit(u.id, p, { label: 'B', rent: 6000, period_months: 6, contract_start: '2025-03-25' });
    unit(u.id, p, { label: 'C', rent: 20000, period_months: 4 });
    re.payRent(u.id, a, { due_date: '2025-03-05', date: '2025-03-06' });
    re.payRent(u.id, a, { due_date: '2025-01-05', date: '2025-01-05' });

    const o = re.realEstateOverview(u.id, '2025-03-10');
    assert.deepEqual(o.totals, {
      expected_month: 7000, collected_month: 1000, overdue: 1000, overdue_count: 1,
      yearly: 12000 + 12000 + 60000,
    });
    assert.deepEqual(o.overdue.map((d) => d.due_date), ['2025-02-05']);
    assert.deepEqual(o.upcoming.map((d) => [d.unit, d.due_date, d.in_days]), [['B', '2025-03-25', 15], ['A', '2025-04-05', 26]]);
    assert.deepEqual(o.expiring.map((x) => [x.label, x.contract_days_left]), [['A', 41]]);
    const units = o.properties[0].units;
    assert.deepEqual(units.map((x) => [x.label, x.next_due, x.late_count, x.late_amount]), [
      ['A', '2025-04-05', 1, 1000], ['B', '2025-03-25', 0, 0], ['C', null, 0, 0],
    ]);
  });
});

describe('payRent / undoRentPayment', () => {
  test('records an income transaction in «إيجارات» and the payment; duplicates are 409', () => {
    const u = newUser();
    const p = property(u.id, 'عمارة الياسمين');
    const id = unit(u.id, p, { label: 'شقة 2', tenant_name: 'أبو محمد', rent: 2500, period_months: 3, contract_start: '2025-01-01' });
    assert.deepEqual(re.payRent(u.id, id, { due_date: '2025-04-01', date: '2025-04-03' }), { ok: true });
    const t = db.prepare('SELECT * FROM fin_transactions WHERE user_id = ?').get(u.id);
    assert.deepEqual([t.kind, t.amount, t.category, t.date, t.title, t.recurring_id], ['income', 2500, 'إيجارات', '2025-04-03', 'إيجار شقة 2 · عمارة الياسمين (أبو محمد)', null]);
    const [pay] = paymentsOf(id);
    assert.deepEqual([pay.due_date, pay.paid_at, pay.amount, pay.transaction_id], ['2025-04-01', '2025-04-03', 2500, t.id]);
    assert.deepEqual(re.payRent(u.id, id, { due_date: '2025-04-01' }), { error: 'هالدفعة مسجلة من قبل', status: 409 });
    assert.deepEqual(re.payRent(u.id, id, { due_date: '2025-07-01', amount: 2000, date: '2025-07-01' }), { ok: true }, 'partial amount allowed');
    assert.equal(paymentsOf(id)[1].amount, 2000);
  });

  test('errors: other user\'s unit 404, bad due date 400, bad amount 400', () => {
    const u = newUser();
    const id = unit(u.id, property(u.id), { contract_start: '2025-01-01' });
    assert.deepEqual(re.payRent(newUser().id, id, { due_date: '2025-01-01' }), { error: 'الوحدة غير موجودة', status: 404 });
    assert.deepEqual(re.payRent(u.id, id, { due_date: 'soon' }), { error: 'موعد الدفعة غير صالح', status: 400 });
    assert.deepEqual(re.payRent(u.id, id, { due_date: '2025-01-01', amount: -1 }), { error: 'المبلغ غير صالح', status: 400 });
    const noRent = re.saveUnit(u.id, { property_id: property(u.id, 'x'), label: 'بلا إيجار' }).id;
    assert.deepEqual(re.payRent(u.id, noRent, { due_date: '2025-01-01' }), { error: 'المبلغ غير صالح', status: 400 });
  });

  test('the due date must be one of the unit\'s due dates; the error names the nearest ones', () => {
    const u = newUser();
    const id = unit(u.id, property(u.id), { rent: 1000, period_months: 12, contract_start: '2025-01-01' });
    const res = re.payRent(u.id, id, { due_date: '2025-06-17', date: '2025-06-17' });
    assert.equal(res.status, 400);
    assert.match(res.error, /2026-01-01/);
    assert.deepEqual(re.payRent(u.id, id, { due_date: '2026-01-01', date: '2025-12-20' }), { ok: true });
  });

  test('undo deletes the payment and its income transaction', () => {
    const u = newUser();
    const id = unit(u.id, property(u.id), { contract_start: '2025-01-01' });
    re.payRent(u.id, id, { due_date: '2025-01-01', date: '2025-01-01' });
    const [pay] = paymentsOf(id);
    assert.equal(re.undoRentPayment(newUser().id, pay.id).status, 404);
    assert.deepEqual(re.undoRentPayment(u.id, pay.id), { ok: true });
    assert.deepEqual(paymentsOf(id), []);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM fin_transactions WHERE user_id = ?').get(u.id).n, 0);
  });
});

describe('delete paths', () => {
  test('deleting a property removes its units, payments and the rent income they recorded', () => {
    const u = newUser();
    const p = property(u.id);
    const id = unit(u.id, p, { contract_start: '2025-01-01' });
    re.payRent(u.id, id, { due_date: '2025-01-01', date: '2025-01-01' });
    assert.deepEqual(re.deleteProperty(u.id, p), { ok: true });
    assert.equal(unitRow(id), undefined);
    assert.deepEqual(paymentsOf(id), []);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM fin_transactions WHERE user_id = ?').get(u.id).n, 0);
  });

  test('deleting a unit removes its rent income too, and leaves other income alone', () => {
    const u = newUser();
    const p = property(u.id);
    const a = unit(u.id, p, { contract_start: '2025-01-01' });
    const b = unit(u.id, p, { label: 'ب', contract_start: '2025-01-01' });
    re.payRent(u.id, a, { due_date: '2025-01-01', date: '2025-01-01' });
    re.payRent(u.id, b, { due_date: '2025-01-01', date: '2025-01-01' });
    assert.deepEqual(re.deleteUnit(u.id, a), { ok: true });
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM fin_transactions WHERE user_id = ?').get(u.id).n, 1);
    assert.equal(re.deleteUnit(u.id, a).status, 404);
  });

  test('another user cannot delete a property, unit or payment', () => {
    const u = newUser();
    const intruder = newUser();
    const p = property(u.id);
    const id = unit(u.id, p, { contract_start: '2025-01-01' });
    re.payRent(u.id, id, { due_date: '2025-01-01', date: '2025-01-01' });
    assert.equal(re.deleteProperty(intruder.id, p).status, 404);
    assert.equal(re.deleteUnit(intruder.id, id).status, 404);
    assert.equal(re.botDelete(intruder.id, { kind: 'payment', id: paymentsOf(id)[0].id }).status, 404);
    assert.ok(unitRow(id));
    assert.equal(paymentsOf(id).length, 1);
  });

  test('botDelete dispatches on kind', () => {
    const u = newUser();
    const p = property(u.id);
    const id = unit(u.id, p, { contract_start: '2025-01-01' });
    re.payRent(u.id, id, { due_date: '2025-01-01', date: '2025-01-01' });
    assert.deepEqual(re.botDelete(u.id, { kind: 'payment', id: String(paymentsOf(id)[0].id) }), { ok: true });
    assert.deepEqual(re.botDelete(u.id, { kind: 'unit', id }), { ok: true });
    assert.deepEqual(re.botDelete(u.id, { kind: 'property', id: p }), { ok: true });
    assert.deepEqual(re.botDelete(u.id, { kind: 'tenant', id: 1 }), { error: 'حدد property أو unit أو payment', status: 400 });
    assert.equal(re.botDelete(u.id).status, 400);
  });
});

describe('bot helpers', () => {
  test('botSaveUnit creates the property by name, then reuses it (case-insensitive, or a unique partial match)', () => {
    const u = newUser();
    const first = re.botSaveUnit(u.id, { property: 'Palm Tower', label: 'Flat 1', rent: 1000, period_months: 1, past_paid: false });
    assert.equal(first.property, 'Palm Tower');
    const second = re.botSaveUnit(u.id, { property: 'palm tower', label: 'Flat 2' });
    const third = re.botSaveUnit(u.id, { property: 'Palm', label: 'Flat 3' });
    assert.equal(second.property, 'Palm Tower');
    assert.equal(third.property, 'Palm Tower');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM re_properties WHERE user_id = ?').get(u.id).n, 1);
  });

  test('a name that matches more than one property is refused with the choices, nothing is created', () => {
    const u = newUser();
    property(u.id, 'عمارة النخيل');
    property(u.id, 'عمارة الورود');
    const r = re.botSaveUnit(u.id, { property: 'عمارة', label: 'شقة' });
    assert.equal(r.status, 409);
    assert.match(r.error, /عمارة النخيل/);
    assert.match(r.error, /عمارة الورود/);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM re_properties WHERE user_id = ?').get(u.id).n, 2);
  });

  test('botSaveUnit by property id does not create; missing property ref is 400; errors pass through', () => {
    const u = newUser();
    const p = property(u.id, 'برج');
    assert.deepEqual(Object.keys(re.botSaveUnit(u.id, { property: String(p), label: 'x' })).sort(), ['id', 'property']);
    assert.deepEqual(re.botSaveUnit(u.id, { property: '99999', label: 'x' }), { error: 'حدد العقار باسمه', status: 400 });
    assert.deepEqual(re.botSaveUnit(u.id, { label: 'x' }), { error: 'حدد العقار باسمه', status: 400 });
    assert.deepEqual(re.botSaveUnit(u.id, { property: 'برج', label: '' }), { error: 'اكتب اسم الوحدة (مثل شقة 3)', status: 400 });
  });

  test('botSaveUnit update changes only the fields sent', () => {
    const u = newUser();
    const id = unit(u.id, property(u.id), { label: 'شقة 5', tenant_name: 'سالم', rent: 9000, period_months: 6, contract_start: '2025-01-01' });
    assert.deepEqual(re.botSaveUnit(u.id, { id, rent: 9500 }), { ok: true });
    const row = unitRow(id);
    assert.deepEqual([row.label, row.tenant_name, row.rent, row.period_months, row.contract_start], ['شقة 5', 'سالم', 9500, 6, '2025-01-01']);
    assert.deepEqual(re.botSaveUnit(newUser().id, { id, rent: 1 }), { error: 'الوحدة غير موجودة', status: 404 });
  });

  test('botSaveProperty: only the same name is a duplicate (409), update keeps unsent fields', () => {
    const u = newUser();
    const created = re.botSaveProperty(u.id, { name: 'عمارة النخيل', city: 'الرياض' });
    assert.ok(created.id);
    assert.deepEqual(re.botSaveProperty(u.id, { name: 'عمارة النخيل' }), { error: 'فيه عقار بنفس الاسم', status: 409 });
    assert.ok(re.botSaveProperty(u.id, { name: 'النخيل' }).id, 'a shorter, different name is another property');
    assert.deepEqual(re.botSaveProperty(u.id, { id: created.id, name: 'النخيل 2' }), { ok: true });
    const row = db.prepare('SELECT * FROM re_properties WHERE id = ?').get(created.id);
    assert.deepEqual([row.name, row.city], ['النخيل 2', 'الرياض']);
    assert.deepEqual(re.botSaveProperty(u.id, { id: 99999, name: 'x' }), { error: 'العقار غير موجود', status: 404 });
  });

  test('botPayRent with no due_date pays the oldest unpaid due, then the next one', () => {
    const u = newUser();
    const start = shiftDate(localDate(), -75);
    const id = unit(u.id, property(u.id), { rent: 800, period_months: 1, contract_start: start });
    const r1 = re.botPayRent(u.id, { unit_id: id });
    assert.deepEqual(r1, { ok: true, due_date: start });
    const r2 = re.botPayRent(u.id, { unit_id: String(id), amount: 500 });
    assert.equal(r2.due_date, re.addMonths(start, 1));
    assert.equal(paymentsOf(id)[1].amount, 500);
    assert.deepEqual(re.botPayRent(u.id, { unit_id: id, due_date: start }), { error: 'هالدفعة مسجلة من قبل', status: 409 });
  });

  test('botPayRent errors when nothing is due or the unit is unknown', () => {
    const u = newUser();
    const id = re.saveUnit(u.id, { property_id: property(u.id), label: 'بلا عقد', rent: 100 }).id;
    assert.deepEqual(re.botPayRent(u.id, { unit_id: id }), { error: 'ما فيه دفعة مستحقة على هالوحدة', status: 400 });
    assert.deepEqual(re.botPayRent(u.id, { unit_id: 99999, due_date: '2025-01-01' }), { error: 'الوحدة غير موجودة', status: 404 });
  });

  test('botOverview shape', () => {
    const u = newUser();
    const p = property(u.id, 'برج');
    unit(u.id, p, { label: 'A', rent: 100, period_months: 1, contract_start: shiftDate(localDate(), -40) });
    const o = re.botOverview(u.id);
    assert.deepEqual(Object.keys(o).sort(), ['expiring', 'overdue', 'properties', 'totals', 'upcoming']);
    assert.deepEqual(Object.keys(o.properties[0]).sort(), ['city', 'id', 'name', 'units']);
    assert.deepEqual(Object.keys(o.properties[0].units[0]).sort(),
      ['contract_end', 'contract_start', 'id', 'label', 'late_amount', 'late_count', 'next_due', 'period_months', 'phone', 'rent', 'tenant']);
    assert.ok(o.overdue.length >= 1);
    assert.deepEqual(Object.keys(o.overdue[0]).sort(), ['amount', 'due_date', 'in_days', 'late_days', 'property', 'tenant', 'unit', 'unit_id']);
  });
});

describe('finance integration', () => {
  test('rent dues show up in dueOn().rents', async () => {
    const { dueOn } = await import('../src/utils/finance.js');
    const u = newUser();
    unit(u.id, property(u.id, 'برج'), { label: 'A', tenant_name: 'علي', rent: 700, period_months: 1, contract_start: '2025-01-10' });
    assert.deepEqual(dueOn(u.id, '2025-03-09').rents, [
      { property: 'برج', unit: 'A', tenant: 'علي', amount: 700, due_date: '2025-03-10', late_days: 0, in_days: 1 },
    ]);
  });
});
