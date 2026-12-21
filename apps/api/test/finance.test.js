// Characterization tests for src/utils/finance.js: they pin down what the money logic does TODAY.
// Every scenario uses fixed past months (2025) and its own user, so "today" never matters.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { db, newUser, addPlan, addGoal } from './helpers.js';

const fin = await import('../src/utils/finance.js');
const { addAccount } = await import('../src/utils/accounts.js');

const txs = (userId) => db.prepare('SELECT * FROM fin_transactions WHERE user_id = ? ORDER BY id').all(userId);
const lineTitles = (lines) => lines.map((l) => l.title);

describe('small helpers', () => {
  test('isMonth / isDate / toAmount', () => {
    assert.equal(fin.isMonth('2025-03'), true);
    assert.equal(fin.isMonth('2025-13'), false);
    assert.equal(fin.isMonth('2025-3'), false);
    assert.equal(fin.isDate('2025-02-28'), true);
    assert.equal(fin.isDate('2025-02-30'), false, 'a day that does not exist');
    assert.equal(fin.isDate('2024-02-29'), true);
    assert.equal(fin.isDate('2025-13-01'), false);
    assert.equal(fin.toAmount('12.345'), 12.35);
    assert.equal(fin.toAmount(0), null);
    assert.equal(fin.toAmount(-5), null);
    assert.equal(fin.toAmount('abc'), null);
  });

  test('previousMonth / addDays / daysBetween', () => {
    assert.equal(fin.previousMonth('2025-01'), '2024-12');
    assert.equal(fin.previousMonth('2025-03'), '2025-02');
    assert.equal(fin.addDays('2025-02-27', 2), '2025-03-01');
    assert.equal(fin.daysBetween('2025-03-01', '2025-03-15'), 14);
    assert.equal(fin.daysBetween('2025-03-15', '2025-03-01'), -14);
  });
});

describe('planFor', () => {
  test('items are active from start_month to end_month, once_date only in its month, sorted by due date', () => {
    const u = newUser();
    const rent = addPlan(u.id, { kind: 'expense', title: 'إيجار', amount: 3000, day: 1 });
    const salary = addPlan(u.id, { kind: 'income', title: 'راتب', amount: 10000, day: 25 });
    addPlan(u.id, { kind: 'expense', title: 'نادي', amount: 200, day: 10, start_month: '2025-01', end_month: '2025-02' });
    addPlan(u.id, { kind: 'expense', title: 'تأمين', amount: 900, once_date: '2025-03-12', start_month: '2025-01' });
    addPlan(u.id, { kind: 'expense', title: 'مستقبلي', amount: 50, day: 5, start_month: '2025-04' });
    addPlan(u.id, { kind: 'expense', title: 'بدون يوم', amount: 70 });

    const plan = fin.planFor(u.id, '2025-03');
    assert.deepEqual(plan.map((p) => [p.title, p.due]), [
      ['إيجار', '2025-03-01'], ['تأمين', '2025-03-12'], ['راتب', '2025-03-25'], ['بدون يوم', null],
    ]);
    assert.equal(plan.find((p) => p.id === rent).done, null);
    assert.equal(plan.find((p) => p.id === salary).next_month, false);
    assert.equal(plan.find((p) => p.id === salary).debt_remaining, null);
    assert.deepEqual(fin.planFor(u.id, '2025-02').map((p) => p.title), ['إيجار', 'نادي', 'راتب', 'بدون يوم']);
  });

  test('day 31 becomes the last day of a shorter month', () => {
    const u = newUser();
    addPlan(u.id, { title: 'آخر الشهر', day: 31 });
    assert.equal(fin.planFor(u.id, '2025-02')[0].due, '2025-02-28');
    assert.equal(fin.planFor(u.id, '2024-02')[0]?.due, undefined, 'item starts 2025-01, so 2024 is empty');
    assert.equal(fin.planFor(u.id, '2025-04')[0].due, '2025-04-30');
  });
});

describe('completePlanItem / undoPlanItem', () => {
  test('income/expense become a linked transaction for the month; saving becomes a goal move', () => {
    const u = newUser();
    const goal = addGoal(u.id, 'سيارة');
    const rent = addPlan(u.id, { kind: 'expense', title: 'إيجار', amount: 3000, day: 1, category: 'سكن' });
    const save = addPlan(u.id, { kind: 'saving', title: 'ادخار', amount: 1000, day: 28, goal_id: goal });

    assert.deepEqual(fin.completePlanItem(u.id, rent, { month: '2025-03', date: '2025-03-02', amount: 3100 }), { ok: true });
    const [t] = txs(u.id);
    assert.equal(t.kind, 'expense');
    assert.equal(t.amount, 3100);
    assert.equal(t.title, 'إيجار');
    assert.equal(t.category, 'سكن');
    assert.equal(t.recurring_id, rent);
    assert.equal(t.period, '2025-03');
    assert.equal(t.source, 'manual');

    assert.deepEqual(fin.completePlanItem(u.id, save, { month: '2025-03', date: '2025-03-28' }), { ok: true });
    const move = db.prepare('SELECT * FROM fin_goal_moves WHERE goal_id = ?').get(goal);
    assert.equal(move.amount, 1000, 'amount defaults to the plan amount');
    assert.equal(move.period, '2025-03');
    assert.equal(fin.goalsFor(u.id)[0].saved, 1000);

    const plan = fin.planFor(u.id, '2025-03');
    assert.deepEqual(plan.find((p) => p.id === rent).done, { amount: 3100, date: '2025-03-02', txIds: [t.id] });
    assert.deepEqual(plan.find((p) => p.id === save).done, { amount: 1000, date: '2025-03-28', txIds: [] });
    assert.equal(fin.planFor(u.id, '2025-04').find((p) => p.id === rent).done, null, 'other months stay open');
  });

  test('an item can only be completed once per month (409), and errors use status codes', () => {
    const u = newUser();
    const other = newUser();
    const rent = addPlan(u.id, { kind: 'expense', title: 'إيجار', amount: 3000, day: 1 });
    const save = addPlan(u.id, { kind: 'saving', title: 'ادخار بلا هدف', amount: 100, day: 1 });
    fin.completePlanItem(u.id, rent, { month: '2025-03', date: '2025-03-01' });
    assert.deepEqual(fin.completePlanItem(u.id, rent, { month: '2025-03', date: '2025-03-01' }), { error: 'هالبند مسجّل لهالشهر من قبل', status: 409 });
    assert.equal(fin.completePlanItem(other.id, rent, { month: '2025-04', date: '2025-04-01' }).status, 404);
    assert.equal(fin.completePlanItem(u.id, rent, { month: '2025-4', date: '2025-04-01' }).status, 400);
    assert.equal(fin.completePlanItem(u.id, rent, { month: '2025-04', date: 'nope' }).status, 400);
    assert.equal(fin.completePlanItem(u.id, rent, { month: '2025-04', date: '2025-04-01', amount: -3 }).status, 400);
    assert.deepEqual(fin.completePlanItem(u.id, save, { month: '2025-03', date: '2025-03-01' }), { error: 'اربط بند الادخار بهدف أولاً', status: 400 });
  });

  test('undo removes the linked transaction / goal move for that month only', () => {
    const u = newUser();
    const goal = addGoal(u.id);
    const rent = addPlan(u.id, { kind: 'expense', title: 'إيجار', amount: 3000, day: 1 });
    const save = addPlan(u.id, { kind: 'saving', title: 'ادخار', amount: 500, day: 1, goal_id: goal });
    fin.completePlanItem(u.id, rent, { month: '2025-03', date: '2025-03-01' });
    fin.completePlanItem(u.id, rent, { month: '2025-04', date: '2025-04-01' });
    fin.completePlanItem(u.id, save, { month: '2025-03', date: '2025-03-01' });

    assert.deepEqual(fin.undoPlanItem(u.id, rent, '2025-03'), { ok: true });
    assert.deepEqual(fin.undoPlanItem(u.id, save, '2025-03'), { ok: true });
    assert.deepEqual(txs(u.id).map((t) => t.period), ['2025-04']);
    assert.equal(fin.goalsFor(u.id)[0].saved, 0);
    assert.equal(fin.undoPlanItem(newUser().id, rent, '2025-04').status, 404);
  });
});

describe('monthSummary budget', () => {
  test('income/expenses/saving and remaining; saving is only subtracted once it is made', () => {
    const u = newUser();
    const goal = addGoal(u.id);
    const salary = addPlan(u.id, { kind: 'income', title: 'راتب', amount: 10000, day: 25 });
    const rent = addPlan(u.id, { kind: 'expense', title: 'إيجار', amount: 3000, day: 1 });
    const save = addPlan(u.id, { kind: 'saving', title: 'ادخار', amount: 1000, day: 28, goal_id: goal });

    let b = fin.monthSummary(u.id, '2025-03').budget;
    assert.deepEqual(b.income, { total: 10000, received: 0, lines: [{ title: 'راتب', amount: 10000, done: false, due: '2025-03-25', from_last_month: false }] });
    assert.deepEqual({ ...b.expenses, lines: undefined }, { total: 3000, paid: 0, pending: 3000, lines: undefined });
    assert.deepEqual({ total: b.saving.total, planned: b.saving.planned }, { total: 0, planned: 1000 });
    assert.equal(b.remaining, 7000, 'planned saving is NOT subtracted');

    fin.completePlanItem(u.id, save, { month: '2025-03', date: '2025-03-28' });
    fin.completePlanItem(u.id, rent, { month: '2025-03', date: '2025-03-01', amount: 3100 });
    fin.completePlanItem(u.id, salary, { month: '2025-03', date: '2025-03-25', amount: 10500 });
    b = fin.monthSummary(u.id, '2025-03').budget;
    assert.equal(b.income.total, 10500);
    assert.equal(b.income.received, 10500);
    assert.deepEqual({ total: b.expenses.total, paid: b.expenses.paid, pending: b.expenses.pending }, { total: 3100, paid: 3100, pending: 0 });
    assert.equal(b.expenses.lines.length, 1, 'the linked transaction is not counted a second time as an extra');
    assert.deepEqual({ total: b.saving.total, planned: b.saving.planned }, { total: 1000, planned: 1000 });
    assert.equal(b.remaining, 10500 - 3100 - 1000);
  });

  test('unplanned transactions in the month are added as extras; totals come from transactions only', () => {
    const u = newUser();
    addPlan(u.id, { kind: 'income', title: 'راتب', amount: 10000, day: 25 });
    fin.addTransaction(u.id, { kind: 'expense', title: 'مطعم', amount: 80, category: 'أكل', date: '2025-03-05' });
    fin.addTransaction(u.id, { kind: 'expense', title: 'بنزين', amount: 60, date: '2025-03-06' });
    fin.addTransaction(u.id, { kind: 'income', title: 'بيع جوال', amount: 900, date: '2025-03-07' });
    fin.addTransaction(u.id, { kind: 'expense', title: 'شهر ثاني', amount: 999, date: '2025-04-01' });
    db.prepare('INSERT INTO fin_budgets (user_id, category, amount) VALUES (?, ?, ?)').run(u.id, 'أكل', 500);
    db.prepare('INSERT INTO fin_budgets (user_id, category, amount) VALUES (?, ?, ?)').run(u.id, 'ترفيه', 300);

    const s = fin.monthSummary(u.id, '2025-03');
    assert.deepEqual(lineTitles(s.budget.income.lines), ['راتب', 'بيع جوال']);
    assert.equal(s.budget.income.total, 10900);
    assert.equal(s.budget.income.received, 900);
    assert.deepEqual(lineTitles(s.budget.expenses.lines), ['مطعم', 'بنزين']);
    assert.equal(s.budget.remaining, 10900 - 140);
    assert.deepEqual(s.totals, {
      income: 900, expense: 140, saved: 0, net: 760, expectedIncome: 10000, plannedExpense: 0, plannedSaving: 0, budget: 800,
    });
    assert.deepEqual(s.categories, [
      { category: 'أكل', spent: 80, budget: 500 },
      { category: 'أخرى', spent: 60, budget: null },
      { category: 'ترفيه', spent: 0, budget: 300 },
    ]);
    assert.equal(s.transactions[0].title, 'بيع جوال', 'newest first');
    assert.deepEqual(s.accounts, { list: [], available: null });
    assert.deepEqual(s.debts, { lent: 0, borrowed: 0, open: 0 });
  });

  test('next_month income is counted in the following month, and planView shows it there with its own period', () => {
    const u = newUser();
    const bonus = addPlan(u.id, { kind: 'income', title: 'مكافأة', amount: 1000, day: 27, next_month: 1 });
    addPlan(u.id, { kind: 'income', title: 'راتب', amount: 10000, day: 25 });

    const march = fin.monthSummary(u.id, '2025-03');
    assert.deepEqual(march.budget.income.lines, [
      { title: 'راتب', amount: 10000, done: false, due: '2025-03-25', from_last_month: false },
      { title: 'مكافأة', amount: 1000, done: false, due: '2025-02-27', from_last_month: true },
    ]);
    assert.deepEqual(march.planView.map((p) => [p.title, p.period, p.due]), [['مكافأة', '2025-02', '2025-02-27'], ['راتب', '2025-03', '2025-03-25']]);
    assert.equal(march.plan.find((p) => p.id === bonus).next_month, true, 'plan still lists the March bonus (it counts for April)');
    assert.equal(march.totals.expectedIncome, 11000, 'totals.expectedIncome uses the raw plan, including the March next_month item');

    // The bonus paid at the end of February belongs to March.
    fin.completePlanItem(u.id, bonus, { month: '2025-02', date: '2025-02-27', amount: 1200 });
    const feb = fin.monthSummary(u.id, '2025-02').budget;
    assert.deepEqual(feb.income.lines.map((l) => [l.title, l.amount, l.done, l.due]), [
      ['راتب', 10000, false, '2025-02-25'], ['مكافأة', 1000, false, '2025-01-27'],
    ], 'February counts January\'s (unpaid) bonus, and not its own transaction');
    const marchAfter = fin.monthSummary(u.id, '2025-03');
    assert.deepEqual(marchAfter.budget.income.lines[1], { title: 'مكافأة', amount: 1200, done: true, due: '2025-02-27', from_last_month: true });
    assert.equal(marchAfter.budget.income.received, 1200);
    assert.equal(fin.monthSummary(u.id, '2025-02').totals.income, 1200, 'totals still count the transaction by its date');
  });

  test('a next_month bonus paid late (dated in March, linked to February) is counted once in March', () => {
    const u = newUser();
    const bonus = addPlan(u.id, { kind: 'income', title: 'مكافأة', amount: 1000, day: 27, next_month: 1 });
    fin.completePlanItem(u.id, bonus, { month: '2025-02', date: '2025-03-02' });
    const b = fin.monthSummary(u.id, '2025-03').budget;
    assert.equal(b.income.total, 1000);
    assert.deepEqual(lineTitles(b.income.lines), ['مكافأة']);
  });

  test('a transaction linked to another month\'s item is counted in that month, not by its date', () => {
    const u = newUser();
    const salary = addPlan(u.id, { kind: 'income', title: 'راتب', amount: 10000, day: 1 });
    // December salary paid on 28 November
    fin.completePlanItem(u.id, salary, { month: '2025-12', date: '2025-11-28' });
    const nov = fin.monthSummary(u.id, '2025-11').budget;
    assert.deepEqual(nov.income.lines.map((l) => [l.amount, l.done]), [[10000, false]], 'November keeps its own pending salary and ignores the early December one');
    const dec = fin.monthSummary(u.id, '2025-12').budget;
    assert.deepEqual(dec.income.lines.map((l) => [l.amount, l.done]), [[10000, true]]);
  });
});

describe('unlinked transactions covering plan items', () => {
  test('matches by name (even with another amount) when not more than 7 days before the due date', () => {
    const u = newUser();
    const bill = addPlan(u.id, { kind: 'expense', title: 'فاتورة الكهرباء', amount: 300, day: 15 });
    const salary = addPlan(u.id, { kind: 'income', title: 'راتب', amount: 10000, day: 25 });
    const e = fin.addTransaction(u.id, { kind: 'expense', title: 'الكهرباء', amount: 320, date: '2025-03-08' });
    const i = fin.addTransaction(u.id, { kind: 'income', title: 'راتب شهر مارس', amount: 10500, date: '2025-03-24' });

    const plan = fin.planFor(u.id, '2025-03');
    assert.deepEqual(plan.find((p) => p.id === bill).done, { amount: 320, date: '2025-03-08', txIds: [e.id], matched: true });
    assert.deepEqual(plan.find((p) => p.id === salary).done, { amount: 10500, date: '2025-03-24', txIds: [i.id], matched: true });
    const b = fin.monthSummary(u.id, '2025-03').budget;
    assert.equal(b.expenses.total, 320, 'covered, not counted twice');
    assert.equal(b.income.total, 10500);
  });

  test('normalises Arabic spelling (hamza, taa marbuta, alif maqsura, tashkeel) when comparing names', () => {
    const u = newUser();
    const item = addPlan(u.id, { kind: 'expense', title: 'أقساط المدرسة', amount: 2000, day: 10 });
    fin.addTransaction(u.id, { kind: 'expense', title: 'اقساط المدرسه', amount: 1999, date: '2025-03-10' });
    assert.equal(fin.planFor(u.id, '2025-03').find((p) => p.id === item).done?.matched, true);
  });

  test('a transaction more than 7 days before the due date does not cover it (last month\'s bonus on the 1st)', () => {
    const u = newUser();
    const bonus = addPlan(u.id, { kind: 'income', title: 'مكافأة', amount: 1000, day: 27 });
    fin.addTransaction(u.id, { kind: 'income', title: 'مكافأة', amount: 1000, date: '2025-03-02' });
    assert.equal(fin.planFor(u.id, '2025-03').find((p) => p.id === bonus).done, null);
    const b = fin.monthSummary(u.id, '2025-03').budget;
    assert.equal(b.income.total, 2000, 'the plan item stays pending AND the early transaction counts as extra income');
  });

  test('matches by exact amount when the names differ; wrong kind or other amount does not match', () => {
    const u = newUser();
    const net = addPlan(u.id, { kind: 'expense', title: 'نت', amount: 230, day: 20 });
    const gym = addPlan(u.id, { kind: 'expense', title: 'نادي رياضي', amount: 150, day: 20 });
    fin.addTransaction(u.id, { kind: 'expense', title: 'STC', amount: 230, date: '2025-03-19' });
    fin.addTransaction(u.id, { kind: 'income', title: 'تحويل', amount: 150, date: '2025-03-19' });
    fin.addTransaction(u.id, { kind: 'expense', title: 'شي ثاني', amount: 151, date: '2025-03-19' });
    const plan = fin.planFor(u.id, '2025-03');
    assert.equal(plan.find((p) => p.id === net).done.matched, true);
    assert.equal(plan.find((p) => p.id === gym).done, null);
  });

  test('a name match is preferred over an amount match; each transaction covers one item', () => {
    const u = newUser();
    const water = addPlan(u.id, { kind: 'expense', title: 'فاتورة الماء', amount: 100, day: 10 });
    const phone = addPlan(u.id, { kind: 'expense', title: 'فاتورة الجوال', amount: 100, day: 11 });
    const byAmount = fin.addTransaction(u.id, { kind: 'expense', title: 'سداد', amount: 100, date: '2025-03-09' });
    const byName = fin.addTransaction(u.id, { kind: 'expense', title: 'الماء', amount: 95, date: '2025-03-10' });
    const plan = fin.planFor(u.id, '2025-03');
    assert.deepEqual(plan.find((p) => p.id === water).done.txIds, [byName.id]);
    assert.deepEqual(plan.find((p) => p.id === phone).done.txIds, [byAmount.id]);
  });

  test('saving items and installments are never covered by unlinked transactions; names under 3 letters never match', () => {
    const u = newUser();
    const goal = addGoal(u.id);
    const save = addPlan(u.id, { kind: 'saving', title: 'ادخار', amount: 500, day: 5, goal_id: goal });
    const short = addPlan(u.id, { kind: 'expense', title: 'ماء', amount: 77, day: 5 });
    const tiny = addPlan(u.id, { kind: 'expense', title: 'نت', amount: 88, day: 5 });
    const debt = fin.addDebt(u.id, { person: 'سعد', direction: 'borrowed', amount: 1000, date: '2025-01-01', installment_amount: 400, installment_day: 5, installment_start: '2025-01' });
    fin.addTransaction(u.id, { kind: 'expense', title: 'ادخار', amount: 500, date: '2025-03-05' });
    fin.addTransaction(u.id, { kind: 'expense', title: 'قسط سعد', amount: 400, date: '2025-03-05' });
    fin.addTransaction(u.id, { kind: 'expense', title: 'ماء الشرب', amount: 10, date: '2025-03-05' });
    fin.addTransaction(u.id, { kind: 'expense', title: 'نت الجوال', amount: 11, date: '2025-03-05' });
    const plan = fin.planFor(u.id, '2025-03');
    assert.equal(plan.find((p) => p.id === save).done, null);
    assert.equal(plan.find((p) => p.debt_id === debt.id).done, null);
    // "ماء" is exactly 3 letters, so it does match "ماء الشرب" by name
    assert.equal(plan.find((p) => p.id === short).done?.matched, true);
    assert.equal(plan.find((p) => p.id === tiny).done, null);
  });

  test('undo on an item covered by the user\'s own transaction says which one, and keeps it', () => {
    const u = newUser();
    const bill = addPlan(u.id, { kind: 'expense', title: 'فاتورة الكهرباء', amount: 300, day: 15 });
    fin.addTransaction(u.id, { kind: 'expense', title: 'الكهرباء', amount: 300, date: '2025-03-14' });
    const res = fin.undoPlanItem(u.id, bill, '2025-03');
    assert.equal(res.status, 409);
    assert.match(res.error, /الكهرباء.*2025-03-14/);
    assert.equal(txs(u.id).length, 1, 'the transaction is kept');
  });

  test('completing an item already covered by the user\'s transaction links that transaction instead of adding another', () => {
    const u = newUser();
    const bill = addPlan(u.id, { kind: 'expense', title: 'فاتورة الكهرباء', amount: 300, day: 15 });
    const tx = fin.addTransaction(u.id, { kind: 'expense', title: 'الكهرباء', amount: 300, date: '2025-03-14' });
    assert.deepEqual(fin.completePlanItem(u.id, bill, { month: '2025-03', date: '2025-03-15' }), { ok: true, linked: tx.id });
    assert.equal(txs(u.id).length, 1);
    assert.equal(fin.monthSummary(u.id, '2025-03').budget.expenses.total, 300);
    const done = fin.planFor(u.id, '2025-03').find((p) => p.id === bill).done;
    assert.deepEqual(done.txIds, [tx.id]);
    assert.equal(done.matched, undefined, 'now linked, not just matched');
    // once linked, undo removes it like any recorded plan item
    assert.deepEqual(fin.undoPlanItem(u.id, bill, '2025-03'), { ok: true });
    assert.equal(txs(u.id).length, 0);
  });
});

describe('debts, payments and installments', () => {
  test('addDebt validates input', () => {
    const u = newUser();
    assert.equal(fin.addDebt(u.id, { direction: 'lent', amount: 10, date: '2025-01-01' }).status, 400);
    assert.equal(fin.addDebt(u.id, { person: 'x', direction: 'gift', amount: 10, date: '2025-01-01' }).status, 400);
    assert.equal(fin.addDebt(u.id, { person: 'x', direction: 'lent', amount: 0, date: '2025-01-01' }).status, 400);
    assert.equal(fin.addDebt(u.id, { person: 'x', direction: 'lent', amount: 10, date: '2025-01-01', due_date: 'bad' }).status, 400);
    assert.deepEqual(fin.addDebt(u.id, { person: 'x', direction: 'lent', amount: 10, date: '2025-01-01', installment_amount: 5, installment_day: 40 }), { error: 'يوم القسط بين 1 و31', status: 400 });
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM fin_debts WHERE user_id = ?').get(u.id).n, 0);
  });

  test('addDebtPayment: partial, full (closes the debt), over-payment rejected, default pays the rest', () => {
    const u = newUser();
    const { id } = fin.addDebt(u.id, { person: 'فهد', direction: 'lent', amount: 1000, date: '2025-01-10', due_date: '2025-03-01' });
    assert.deepEqual(fin.addDebtPayment(u.id, id, { amount: 300, date: '2025-02-01' }), { ok: true, remaining: 700 });
    assert.deepEqual(fin.addDebtPayment(u.id, id, { amount: 800, date: '2025-02-02' }), { error: 'المتبقي 700 فقط', status: 400 });
    assert.deepEqual(fin.addDebtPayment(u.id, id, { date: '2025-02-03' }), { ok: true, remaining: 0 });
    const [d] = fin.debtsFor(u.id);
    assert.equal(d.closed_at, '2025-02-03');
    assert.equal(d.paid, 1000);
    assert.equal(d.remaining, 0);
    assert.equal(d.payments.length, 2);
    assert.deepEqual(fin.debtsFor(u.id, { open: true }), []);
    assert.equal(fin.addDebtPayment(u.id, id, { date: '2025-02-04' }).status, 400, 'nothing left: amount 0 is invalid');
    assert.equal(fin.addDebtPayment(newUser().id, id, { amount: 1, date: '2025-02-04' }).status, 404);
  });

  test('the installment starts with the loan, is hidden before it, capped at the remaining amount, and gone after payoff', () => {
    const u = newUser();
    const { id } = fin.addDebt(u.id, {
      person: 'خالد', direction: 'borrowed', amount: 3000, date: '2025-04-01',
      installment_amount: 1200, installment_day: 5, installment_start: '2025-03',
    });
    const [debt] = fin.debtsFor(u.id);
    assert.deepEqual(debt.installment, { id: debt.installment.id, amount: 1200, day: 5, start_month: '2025-04' }, 'start moved to the loan month');
    const item = db.prepare('SELECT * FROM fin_recurring WHERE debt_id = ?').get(id);
    assert.equal(item.kind, 'expense');
    assert.equal(item.title, 'قسط خالد');
    assert.equal(item.category, 'أقساط');

    assert.deepEqual(fin.planFor(u.id, '2025-03'), []);
    const april = fin.planFor(u.id, '2025-04');
    assert.deepEqual(april.map((p) => [p.title, p.amount, p.due, p.debt_remaining]), [['قسط خالد', 1200, '2025-04-05', 3000]]);

    assert.deepEqual(fin.completePlanItem(u.id, item.id, { month: '2025-04', date: '2025-04-05' }), { ok: true, remaining: 1800 });
    // a borrowed installment also records an expense with the same link
    const [t] = txs(u.id);
    assert.deepEqual([t.kind, t.amount, t.title, t.category, t.recurring_id, t.period], ['expense', 1200, 'قسط خالد', 'أقساط', item.id, '2025-04']);
    const aprilDone = fin.planFor(u.id, '2025-04')[0];
    assert.deepEqual(aprilDone.done, { amount: 1200, date: '2025-04-05', txIds: [t.id] });
    const aprilBudget = fin.monthSummary(u.id, '2025-04').budget;
    assert.equal(aprilBudget.expenses.total, 1200, 'the installment expense is not counted twice');
    assert.equal(aprilBudget.expenses.lines.length, 1);

    fin.completePlanItem(u.id, item.id, { month: '2025-05', date: '2025-05-05' });
    const june = fin.planFor(u.id, '2025-06')[0];
    assert.equal(june.amount, 600, 'last installment is only what is left');
    assert.deepEqual(fin.completePlanItem(u.id, item.id, { month: '2025-06', date: '2025-06-05', amount: 700 }), { error: 'المتبقي 600 فقط', status: 400 });
    assert.deepEqual(fin.completePlanItem(u.id, item.id, { month: '2025-06', date: '2025-06-05' }), { ok: true, remaining: 0 });
    assert.equal(fin.debtsFor(u.id)[0].closed_at, '2025-06-05');
    assert.equal(fin.planFor(u.id, '2025-06').length, 1, 'still shown in the month it was paid');
    assert.deepEqual(fin.planFor(u.id, '2025-07'), [], 'hidden once paid off');

    // undo the last installment: payment and expense go away, the debt reopens
    assert.deepEqual(fin.undoPlanItem(u.id, item.id, '2025-06'), { ok: true });
    const reopened = fin.debtsFor(u.id)[0];
    assert.equal(reopened.closed_at, null);
    assert.equal(reopened.remaining, 600);
    assert.equal(txs(u.id).length, 2);
    assert.equal(fin.planFor(u.id, '2025-07')[0].amount, 600);
  });

  test('a plan row linked to a debt is filtered out in months before the loan date', () => {
    const u = newUser();
    const { id } = fin.addDebt(u.id, { person: 'ماجد', direction: 'borrowed', amount: 500, date: '2025-04-20' });
    addPlan(u.id, { kind: 'expense', title: 'قسط ماجد', amount: 100, day: 1, start_month: '2025-01', debt_id: id });
    assert.deepEqual(fin.planFor(u.id, '2025-03'), []);
    assert.equal(fin.planFor(u.id, '2025-04').length, 1);
  });

  test('a lent installment is income-kind but never counted as income, and records no transaction', () => {
    const u = newUser();
    const { id } = fin.addDebt(u.id, { person: 'نواف', direction: 'lent', amount: 900, date: '2025-01-01', installment_amount: 300, installment_day: 10, installment_start: '2025-01' });
    const item = db.prepare('SELECT * FROM fin_recurring WHERE debt_id = ?').get(id);
    assert.equal(item.kind, 'income');
    assert.equal(item.title, 'سداد نواف');
    assert.equal(item.category, null);
    const s = fin.monthSummary(u.id, '2025-03');
    assert.equal(s.totals.expectedIncome, 0);
    assert.equal(s.budget.income.total, 0);
    assert.equal(s.debts.lent, 900);
    assert.deepEqual(fin.completePlanItem(u.id, item.id, { month: '2025-03', date: '2025-03-10' }), { ok: true, remaining: 600 });
    assert.equal(txs(u.id).length, 0);
  });

  test('a borrowed debt with a due date and no installment is a one-time expense of its due month', () => {
    const u = newUser();
    const { id } = fin.addDebt(u.id, { person: 'عمي', direction: 'borrowed', amount: 2000, date: '2025-01-01', due_date: '2025-03-20' });
    fin.addDebtPayment(u.id, id, { amount: 500, date: '2025-02-10' });
    let b = fin.monthSummary(u.id, '2025-03').budget;
    assert.deepEqual(b.expenses.lines, [{ title: 'سلفة عمي', amount: 1500, done: false, due: '2025-03-20', from_last_month: false }]);
    fin.addDebtPayment(u.id, id, { amount: 1500, date: '2025-03-19' });
    b = fin.monthSummary(u.id, '2025-03').budget;
    assert.deepEqual(b.expenses.lines, [{ title: 'سلفة عمي', amount: 1500, done: true, due: '2025-03-20', from_last_month: false }], 'still shown (closed debts are included)');
    assert.equal(fin.monthSummary(u.id, '2025-02').budget.expenses.lines.length, 0);
  });

  test('setInstallment: validation, change from a later month, stop with a blank amount', () => {
    const u = newUser();
    const { id } = fin.addDebt(u.id, { person: 'سامي', direction: 'borrowed', amount: 5000, date: '2025-01-01' });
    assert.deepEqual(fin.setInstallment(newUser().id, id, { amount: 100 }), { error: 'السلفة غير موجودة', status: 404 });
    assert.deepEqual(fin.setInstallment(u.id, id, { amount: 'x' }), { error: 'مبلغ القسط غير صالح', status: 400 });
    assert.deepEqual(fin.setInstallment(u.id, id, { amount: 100, day: 0 }), { error: 'يوم القسط بين 1 و31', status: 400 });

    assert.deepEqual(fin.setInstallment(u.id, id, { amount: 1000, day: 1, start_month: '2025-02' }), { ok: true });
    assert.deepEqual(fin.setInstallment(u.id, id, { amount: 800, day: 3, start_month: '2025-05' }), { ok: true });
    const rows = db.prepare('SELECT amount, day, start_month, end_month FROM fin_recurring WHERE debt_id = ? ORDER BY id').all(id);
    assert.deepEqual(rows.map((r) => ({ ...r })), [
      { amount: 1000, day: 1, start_month: '2025-02', end_month: '2025-04' },
      { amount: 800, day: 3, start_month: '2025-05', end_month: null },
    ]);
    assert.equal(fin.planFor(u.id, '2025-04')[0].amount, 1000);
    assert.equal(fin.planFor(u.id, '2025-05')[0].amount, 800);

    // a change that starts in the same month as the current one replaces it entirely
    fin.setInstallment(u.id, id, { amount: 700, start_month: '2025-05' });
    assert.deepEqual(db.prepare('SELECT amount FROM fin_recurring WHERE debt_id = ? AND end_month IS NULL').all(id).map((r) => r.amount), [700]);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM fin_recurring WHERE debt_id = ?').get(id).n, 2);

    assert.deepEqual(fin.setInstallment(u.id, id, { amount: '', start_month: '2025-08' }), { ok: true });
    assert.equal(fin.debtsFor(u.id)[0].installment, null);
    assert.equal(fin.planFor(u.id, '2025-07').length, 1);
    assert.equal(fin.planFor(u.id, '2025-08').length, 0);
  });

  test('re-setting the installment in a month already paid keeps that month and changes from the next one', () => {
    const u = newUser();
    const { id } = fin.addDebt(u.id, { person: 'بدر', direction: 'borrowed', amount: 3000, date: '2025-04-01', installment_amount: 1000, installment_day: 5, installment_start: '2025-04' });
    const first = db.prepare('SELECT id FROM fin_recurring WHERE debt_id = ?').get(id).id;
    fin.completePlanItem(u.id, first, { month: '2025-04', date: '2025-04-05' });
    fin.setInstallment(u.id, id, { amount: 800, day: 5, start_month: '2025-04' });

    assert.equal(db.prepare('SELECT end_month FROM fin_recurring WHERE id = ?').get(first).end_month, '2025-04', 'the paid item ends in April');
    const april = fin.planFor(u.id, '2025-04');
    assert.deepEqual(april.map((p) => [p.id, p.amount, Boolean(p.done)]), [[first, 1000, true]], 'April keeps its paid installment');
    assert.equal(fin.monthSummary(u.id, '2025-04').budget.expenses.total, 1000);
    assert.deepEqual(fin.planFor(u.id, '2025-05').map((p) => [p.amount, p.done]), [[800, null]], 'the new amount starts in May');
    assert.equal(fin.debtsFor(u.id)[0].remaining, 2000);
  });
});

describe('stopPlanItem', () => {
  test('ends a running item at the previous month, deletes one that has not started or a one-off', () => {
    const u = newUser();
    const running = addPlan(u.id, { title: 'running', start_month: '2025-01' });
    const future = addPlan(u.id, { title: 'future', start_month: '2025-06' });
    const once = addPlan(u.id, { title: 'once', once_date: '2025-09-01', start_month: '2025-01' });
    const get = (id) => db.prepare('SELECT * FROM fin_recurring WHERE id = ?').get(id);
    fin.stopPlanItem(get(running), '2025-04');
    fin.stopPlanItem(get(future), '2025-04');
    fin.stopPlanItem(get(once), '2025-04');
    assert.equal(get(running).end_month, '2025-03');
    assert.equal(get(future), undefined);
    assert.equal(get(once), undefined);
  });
});

describe('dueOn (morning reminders)', () => {
  test('income due today, bills due today or tomorrow (also across the month end), done items skipped', () => {
    const u = newUser();
    addPlan(u.id, { kind: 'income', title: 'راتب', amount: 10000, day: 15 });
    const water = addPlan(u.id, { kind: 'expense', title: 'ماء', amount: 50, day: 15 });
    addPlan(u.id, { kind: 'expense', title: 'جوال', amount: 90, day: 16 });
    addPlan(u.id, { kind: 'expense', title: 'إيجار', amount: 3000, day: 1 });
    addPlan(u.id, { kind: 'income', title: 'دخل بكرة', amount: 5, day: 16 });

    let d = fin.dueOn(u.id, '2025-03-15');
    assert.deepEqual(d.income.map((p) => p.title), ['راتب']);
    assert.deepEqual(d.bills.map((p) => p.title), ['ماء', 'جوال']);
    assert.deepEqual(d.debts, []);
    assert.deepEqual(d.rents, []);

    fin.completePlanItem(u.id, water, { month: '2025-03', date: '2025-03-14' });
    d = fin.dueOn(u.id, '2025-03-15');
    assert.deepEqual(d.bills.map((p) => p.title), ['جوال']);

    d = fin.dueOn(u.id, '2025-03-31');
    assert.deepEqual(d.bills.map((p) => [p.title, p.due]), [['إيجار', '2025-04-01']]);
  });

  test('debt reminders: the day before and the due day, then every 7 days late; without due date every 30 days; never with an installment', () => {
    const u = newUser();
    fin.addDebt(u.id, { person: 'بموعد', direction: 'borrowed', amount: 100, date: '2025-01-01', due_date: '2025-03-20' });
    fin.addDebt(u.id, { person: 'بدون موعد', direction: 'lent', amount: 100, date: '2025-01-01' });
    fin.addDebt(u.id, { person: 'بقسط', direction: 'borrowed', amount: 100, date: '2025-01-01', due_date: '2025-03-20', installment_amount: 50, installment_start: '2025-01' });
    const people = (today) => fin.dueOn(u.id, today).debts.map((d) => d.person);
    assert.deepEqual(people('2025-03-19'), ['بموعد']);
    assert.deepEqual(people('2025-03-20'), ['بموعد']);
    assert.deepEqual(people('2025-03-21'), []);
    assert.deepEqual(people('2025-03-27'), ['بموعد']);
    assert.deepEqual(people('2025-01-31'), ['بدون موعد']);
    assert.deepEqual(people('2025-03-02'), ['بدون موعد']);
    const late = fin.dueOn(u.id, '2025-03-27').debts[0];
    assert.equal(late.late, 7);
    assert.equal(late.age, 85);
  });
});

describe('forecast and debtPayoff', () => {
  test('without accounts: monthly net only, balance null', () => {
    const u = newUser();
    addPlan(u.id, { kind: 'income', title: 'راتب', amount: 10000, day: 25 });
    addPlan(u.id, { kind: 'expense', title: 'إيجار', amount: 3000, day: 1 });
    addPlan(u.id, { kind: 'saving', title: 'ادخار', amount: 1000, day: 1, goal_id: addGoal(u.id) });
    const f = fin.forecast(u.id, 2, new Date('2025-03-10T09:00:00Z'));
    assert.equal(f.start_balance, null);
    assert.deepEqual(f.months, [
      { month: '2025-03', income: 10000, expenses: 3000, saving: 1000, net: 6000, end_balance: null },
      { month: '2025-04', income: 10000, expenses: 3000, saving: 1000, net: 6000, end_balance: null },
    ]);
    assert.deepEqual(f.debts, []);
  });

  test('with an account: the current month adds only what is still to come, later months the full net', () => {
    const u = newUser();
    addAccount(u.id, { name: 'الراجحي', balance: 5000 });
    addPlan(u.id, { kind: 'income', title: 'راتب', amount: 10000, day: 25 });
    const rent = addPlan(u.id, { kind: 'expense', title: 'إيجار', amount: 3000, day: 1 });
    fin.completePlanItem(u.id, rent, { month: '2025-03', date: '2025-03-01' });
    const f = fin.forecast(u.id, 3, new Date('2025-03-10T09:00:00Z'));
    assert.equal(f.start_balance, 2000, 'the paid rent (no account given) is taken from the default account');
    assert.deepEqual(f.months.map((m) => [m.month, m.net, m.end_balance]), [
      ['2025-03', 7000, 12000], ['2025-04', 7000, 19000], ['2025-05', 7000, 26000],
    ]);
  });

  test('debtPayoff: months left with the installment, skipping the current month once paid; due date otherwise', () => {
    const u = newUser();
    const a = fin.addDebt(u.id, { person: 'أ', direction: 'borrowed', amount: 3000, date: '2025-01-01', installment_amount: 1200, installment_day: 5, installment_start: '2025-04' });
    const b = fin.addDebt(u.id, { person: 'ب', direction: 'borrowed', amount: 2000, date: '2025-01-01', installment_amount: 1000, installment_day: 5, installment_start: '2025-01' });
    fin.addDebt(u.id, { person: 'ج', direction: 'lent', amount: 50, date: '2025-01-01', due_date: '2025-09-09' });
    fin.addDebt(u.id, { person: 'د', direction: 'lent', amount: 60, date: '2025-01-01' });
    const itemB = db.prepare('SELECT id FROM fin_recurring WHERE debt_id = ?').get(b.id).id;
    fin.completePlanItem(u.id, itemB, { month: '2025-03', date: '2025-03-05' });

    const byPerson = Object.fromEntries(fin.debtPayoff(u.id, new Date('2025-03-10T09:00:00Z')).map((d) => [d.person, d]));
    assert.deepEqual([byPerson['أ'].months_left, byPerson['أ'].ends, byPerson['أ'].starts], [3, '2025-06', '2025-04']);
    assert.equal(a.id > 0, true);
    assert.deepEqual([byPerson['ب'].remaining, byPerson['ب'].months_left, byPerson['ب'].ends], [1000, 1, '2025-04']);
    assert.deepEqual([byPerson['ج'].ends, byPerson['ج'].due_date, byPerson['ج'].months_left], ['2025-09', '2025-09-09', null]);
    assert.deepEqual([byPerson['د'].ends, byPerson['د'].installment], [null, null]);
  });
});

describe('addTransaction', () => {
  test('validates and defaults the title; account by name, unknown account rejected', () => {
    const u = newUser();
    addAccount(u.id, { name: 'كاش', type: 'cash', balance: 100 });
    assert.deepEqual(fin.addTransaction(u.id, { kind: 'saving', amount: 1, date: '2025-03-01' }), { error: 'بيانات غير صالحة', status: 400 });
    assert.deepEqual(fin.addTransaction(u.id, { kind: 'expense', amount: 0, date: '2025-03-01' }), { error: 'المبلغ غير صالح', status: 400 });
    assert.deepEqual(fin.addTransaction(u.id, { kind: 'expense', amount: 5, date: '2025-03-01', account: 'البنك' }), { error: 'ما لقيت حساب "البنك"', status: 400 });
    const r = fin.addTransaction(u.id, { kind: 'expense', amount: 5, date: '2025-03-01', category: 'أكل', account: 'كاش' }, 'whatsapp');
    assert.equal(r.account, 'كاش');
    const t = txs(u.id)[0];
    assert.deepEqual([t.title, t.category, t.source], ['أكل', 'أكل', 'whatsapp']);
    fin.addTransaction(u.id, { kind: 'income', amount: 5, date: '2025-03-01' });
    assert.equal(txs(u.id)[1].title, 'دخل');
  });
});
