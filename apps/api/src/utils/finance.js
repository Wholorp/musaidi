// حسابات النظام المالي، يستخدمها الموقع وبوت الواتساب
import db from '../models/db.js';
import { availableBalance, findAccount, listAccounts } from './accounts.js';
import { localDate, localMonth } from './time.js';
import { rentsDueOn } from './realestate.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const pad = (n) => String(n).padStart(2, '0');
const round = (n) => Math.round(n * 100) / 100;

export const isMonth = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m || ''));
// يوم موجود فعلاً: 2025-02-30 مرفوض (Date.parse كان يقلبه لمارس)
export const isDate = (d) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d || ''))) return false;
  const t = Date.parse(`${d}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === d;
};
export const toAmount = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? round(n) : null;
};

const daysIn = (month) => new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();
export const addDays = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
export const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

// موعد بند الخطة في شهر معين. يوم 31 في شهر من 30 يوماً يصير آخر يوم فيه.
function dueIn(item, month) {
  if (item.once_date) return item.once_date;
  return item.day ? `${month}-${pad(Math.min(item.day, daysIn(month)))}` : null;
}

// مجموع ما سُجّل لكل بند في شهره، وآخر تاريخ تسجيل، وأرقام العمليات التي غطّته
function doneBy(records) {
  const done = new Map();
  for (const r of records) {
    const prev = done.get(r.recurring_id);
    done.set(r.recurring_id, {
      amount: round((prev?.amount || 0) + r.amount),
      date: prev && prev.date > r.date ? prev.date : r.date,
      txIds: [...(prev?.txIds || []), ...(r.id ? [r.id] : [])],
    });
  }
  return done;
}

// للمقارنة بين العناوين: بدون تشكيل، والألف والتاء المربوطة والياء بصورة وحدة
const plain = (v) => String(v || '').toLowerCase().replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim();
const sameName = (a, b) => {
  const [x, y] = [plain(a), plain(b)];
  return x.length >= 3 && y.length >= 3 && (x.includes(y) || y.includes(x));
};

// عملية سُجّلت بدون ربط بالخطة (من البوت أو يدوياً) تغطي بنداً لم يُسجَّل إذا كانت بنفس النوع وفي شهره، وليست قبل
// موعده بأكثر من أسبوع، وتحمل اسمه (حتى لو اختلف المبلغ، مثل راتب زاد) أو مبلغه بالضبط.
// فمكافأة الشهر الماضي المسجلة في أوله لا تُحسب مكافأة هذا الشهر.
function matchUnlinked(items, unlinked) {
  const used = new Set();
  for (const item of items) {
    if (item.done || item.debt_id || item.kind === 'saving') continue;
    const earliest = item.due ? addDays(item.due, -7) : null;
    const fits = (x) => !used.has(x.id) && x.kind === item.kind && (!earliest || x.date >= earliest);
    const t = unlinked.find((x) => fits(x) && sameName(x.title, item.title)) || unlinked.find((x) => fits(x) && Math.abs(x.amount - item.amount) < 0.01);
    if (!t) continue;
    used.add(t.id);
    item.done = { amount: t.amount, date: t.date, txIds: [t.id], matched: true };
  }
}

// بنود الخطة التي تخص شهراً، مع ما سُجّل منها لهذا الشهر.
// القسط يُعرف من دفعات سلفته، ويختفي بعد سدادها إلا في الشهر الذي دُفع فيه.
export function planFor(userId, month) {
  const items = db.prepare(`
    SELECT r.*, g.title AS goal_title, d.person AS debt_person, d.direction AS debt_direction, d.closed_at AS debt_closed, d.date AS debt_start,
      d.amount - COALESCE((SELECT SUM(amount) FROM fin_debt_payments WHERE debt_id = d.id), 0) AS debt_remaining
    FROM fin_recurring r
      LEFT JOIN fin_goals g ON g.id = r.goal_id
      LEFT JOIN fin_debts d ON d.id = r.debt_id
    WHERE r.user_id = ?
      AND (r.once_date IS NOT NULL AND substr(r.once_date, 1, 7) = ?
        OR r.once_date IS NULL AND r.start_month <= ? AND (r.end_month IS NULL OR r.end_month >= ?))
  `).all(userId, month, month, month);

  const byTransaction = doneBy(db.prepare(
    'SELECT id, recurring_id, amount, date FROM fin_transactions WHERE user_id = ? AND period = ? AND recurring_id IS NOT NULL'
  ).all(userId, month));
  const byMove = doneBy(db.prepare(`
    SELECT m.recurring_id, m.amount, m.date FROM fin_goal_moves m JOIN fin_goals g ON g.id = m.goal_id
    WHERE g.user_id = ? AND m.period = ? AND m.recurring_id IS NOT NULL
  `).all(userId, month));
  const byPayment = doneBy(db.prepare(`
    SELECT p.recurring_id, p.amount, p.date FROM fin_debt_payments p JOIN fin_debts d ON d.id = p.debt_id
    WHERE d.user_id = ? AND p.period = ? AND p.recurring_id IS NOT NULL
  `).all(userId, month));

  const plan = items
    // قسط السلفة لا يظهر في شهر قبل بداية السلفة
    .filter((item) => !item.debt_id || !item.debt_start || item.debt_start.slice(0, 7) <= month)
    .map((item) => {
      let done = (item.debt_id ? byPayment : item.kind === 'saving' ? byMove : byTransaction).get(item.id) || null;
      // القسط المدفوع يُسجَّل معه مصروف بنفس الربط، فعمليته محسوبة ضمن القسط
      if (done && item.debt_id) done = { ...done, txIds: byTransaction.get(item.id)?.txIds || [] };
      const amount = item.debt_id && !done ? round(Math.min(item.amount, item.debt_remaining)) : item.amount;
      return { ...item, amount, next_month: Boolean(item.next_month), debt_remaining: item.debt_id ? round(item.debt_remaining) : null, due: dueIn(item, month), done };
    })
    .filter((item) => !item.debt_id || item.done || (!item.debt_closed && item.amount > 0))
    .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || a.id - b.id);

  matchUnlinked(plan, db.prepare(
    "SELECT id, kind, amount, title, date FROM fin_transactions WHERE user_id = ? AND recurring_id IS NULL AND substr(date, 1, 7) = ? ORDER BY date, id"
  ).all(userId, month));
  return plan;
}

export function debtsFor(userId, { open } = {}) {
  const rows = db.prepare(`
    SELECT d.*, COALESCE((SELECT SUM(amount) FROM fin_debt_payments WHERE debt_id = d.id), 0) AS paid
    FROM fin_debts d WHERE d.user_id = ? ${open ? 'AND d.closed_at IS NULL' : ''}
    ORDER BY d.closed_at IS NOT NULL, d.due_date IS NULL, d.due_date, d.date DESC
  `).all(userId);
  const payments = db.prepare('SELECT * FROM fin_debt_payments WHERE debt_id = ? ORDER BY date, id');
  const installment = db.prepare('SELECT id, amount, day, start_month FROM fin_recurring WHERE debt_id = ? AND end_month IS NULL');
  return rows.map((d) => ({
    ...d,
    paid: round(d.paid),
    remaining: round(d.amount - d.paid),
    payments: payments.all(d.id),
    installment: installment.get(d.id) || null,
  }));
}

export function nextMonth(month) {
  const d = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 1));
  return d.toISOString().slice(0, 7);
}

export function previousMonth(month) {
  const d = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7) - 2, 1));
  return d.toISOString().slice(0, 7);
}

// يوقف بند الخطة من شهر معين، فتبقى الشهور السابقة كما هي. البند الذي لم يبدأ بعد يُحذف.
export function stopPlanItem(item, month) {
  const end = previousMonth(month);
  if (item.once_date || end < item.start_month) db.prepare('DELETE FROM fin_recurring WHERE id = ?').run(item.id);
  else db.prepare('UPDATE fin_recurring SET end_month = ? WHERE id = ?').run(end, item.id);
}

// يضع قسطاً شهرياً لسلفة أو يغيّره، وبدون مبلغ يوقفه. القسط عليك مصروف، والقسط لك يرجع مالك.
const blank = (v) => v === null || v === undefined || v === '';

function installmentProblem({ amount, day }) {
  if (!blank(amount) && toAmount(amount) === null) return 'مبلغ القسط غير صالح';
  if (!blank(day) && !(Number.isInteger(Number(day)) && Number(day) >= 1 && Number(day) <= 31)) return 'يوم القسط بين 1 و31';
  return null;
}

export function setInstallment(userId, debtId, { amount, day, start_month: start }) {
  const debt = db.prepare('SELECT * FROM fin_debts WHERE id = ? AND user_id = ?').get(debtId, userId);
  if (!debt) return { error: 'السلفة غير موجودة', status: 404 };
  const problem = installmentProblem({ amount, day });
  if (problem) return { error: problem, status: 400 };
  const chosen = isMonth(start) ? start : localMonth();
  // القسط يبدأ مع السلفة: سلفة تبدأ 1 ديسمبر قسطها من ديسمبر حتى لو انضافت في نوفمبر
  const month = debt.date && debt.date.slice(0, 7) > chosen ? debt.date.slice(0, 7) : chosen;
  const value = blank(amount) ? null : toAmount(amount);
  const dayNum = blank(day) ? null : Number(day);

  // الشهر اللي انسدد قسطه يبقى على القسط القديم، والتغيير يبدأ من الشهر اللي بعده.
  // (لو انحذف البند المدفوع، الدفعة تصير مصروف زايد وينضاف قسط جديد غير مدفوع لنفس الشهر)
  const paidIn = db.prepare('SELECT 1 FROM fin_debt_payments WHERE debt_id = ? AND recurring_id = ? AND period = ?');
  const current = db.prepare('SELECT * FROM fin_recurring WHERE debt_id = ? AND end_month IS NULL').all(debt.id);
  const from = current.some((item) => paidIn.get(debt.id, item.id, month)) ? nextMonth(month) : month;
  return db.transaction(() => {
    for (const item of current) stopPlanItem(item, from);
    if (value === null) return { ok: true };
    insertInstallment(userId, debt, value, dayNum, from);
    return { ok: true };
  })();
}

function insertInstallment(userId, debt, value, dayNum, month) {
  const borrowed = debt.direction === 'borrowed';
  db.prepare(`
    INSERT INTO fin_recurring (user_id, kind, title, amount, category, day, start_month, debt_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(userId, borrowed ? 'expense' : 'income', borrowed ? `قسط ${debt.person}` : `سداد ${debt.person}`, value,
    borrowed ? 'أقساط' : null, dayNum, month, debt.id);
}

export function goalsFor(userId) {
  return db.prepare(`
    SELECT g.*, COALESCE((SELECT SUM(amount) FROM fin_goal_moves WHERE goal_id = g.id), 0) AS saved
    FROM fin_goals g WHERE g.user_id = ? ORDER BY g.id
  `).all(userId).map((g) => ({ ...g, saved: round(g.saved) }));
}

// ميزانية الشهر:
// الدخل = بنود دخل الشهر (المستلم بمبلغه والباقي بالمخطط) + دخل آخر الشهر الماضي المؤجل لهذا الشهر + دخل غير مخطط وصل فيه.
// المصاريف = المدفوع فعلاً + بنود الخطة التي لم تُدفع + السلف ذات الموعد في الشهر بدون قسط.
// الادخار = بنود الادخار فقط (رصيد الهدف القديم ليس ادخار هذا الشهر). والمتبقي = الدخل − المصاريف − الادخار.
function monthBudget(userId, month, plan) {
  const previous = planFor(userId, previousMonth(month));
  const consumed = new Set([...plan, ...previous.filter((p) => p.next_month)].flatMap((p) => p.done?.txIds || []));
  const attributed = [...plan.filter((p) => !p.next_month), ...previous.filter((p) => p.next_month)];
  const line = (p) => ({ title: p.title, amount: p.done ? p.done.amount : p.amount, done: Boolean(p.done), due: p.due, from_last_month: p.due ? p.due.slice(0, 7) < month : false });

  // عملية مربوطة ببند شهر آخر (مثل راتب ديسمبر المصروف آخر نوفمبر) تُحسب في شهر بندها، لا في تاريخها
  const transactions = db.prepare(
    "SELECT id, kind, amount, title, date, period FROM fin_transactions WHERE user_id = ? AND substr(date, 1, 7) = ? ORDER BY date, id"
  ).all(userId, month).filter((t) => !consumed.has(t.id) && (!t.period || t.period === month));
  const extra = (kind) => transactions.filter((t) => t.kind === kind).map((t) => ({ title: t.title, amount: t.amount, done: true, due: t.date, from_last_month: false }));

  // سلفة عليك موعدها في هذا الشهر وليس لها قسط: تُدفع مرة وحدة فتدخل مصاريفه
  const installmentDebts = new Set(db.prepare('SELECT debt_id FROM fin_recurring WHERE user_id = ? AND debt_id IS NOT NULL AND end_month IS NULL').all(userId).map((r) => r.debt_id));
  const oneTime = debtsFor(userId)
    .filter((d) => d.direction === 'borrowed' && d.due_date && d.due_date.slice(0, 7) === month && !installmentDebts.has(d.id))
    .map((d) => {
      const paidHere = round(d.payments.filter((x) => x.date.slice(0, 7) === month).reduce((t, x) => t + x.amount, 0));
      const before = round(d.payments.filter((x) => x.date.slice(0, 7) < month).reduce((t, x) => t + x.amount, 0));
      return { title: `سلفة ${d.person}`, amount: round(d.amount - before), done: d.amount - before - paidHere < 0.01, due: d.due_date, from_last_month: false };
    })
    .filter((x) => x.amount > 0.009);

  const income = [...attributed.filter((p) => p.kind === 'income' && !p.debt_id).map(line), ...extra('income')];
  const expenses = [...attributed.filter((p) => p.kind === 'expense').map(line), ...extra('expense'), ...oneTime];
  const saving = attributed.filter((p) => p.kind === 'saving').map(line);
  const total = (xs) => round(xs.reduce((t, x) => t + x.amount, 0));
  const paid = (xs) => round(xs.filter((x) => x.done).reduce((t, x) => t + x.amount, 0));
  // الادخار يُخصم فقط لما ينحط فعلاً (تسجيل بند الادخار)، والمخطط يُعرض بدون خصم
  return {
    income: { total: total(income), received: paid(income), lines: income },
    expenses: { total: total(expenses), paid: paid(expenses), pending: round(total(expenses) - paid(expenses)), lines: expenses },
    saving: { total: paid(saving), planned: total(saving), lines: saving },
    remaining: round(total(income) - total(expenses) - paid(saving)),
  };
}

export function monthSummary(userId, month) {
  const plan = planFor(userId, month);
  const transactions = db.prepare(`
    SELECT t.*, a.name AS account_name FROM fin_transactions t LEFT JOIN fin_accounts a ON a.id = t.account_id
    WHERE t.user_id = ? AND substr(t.date, 1, 7) = ? ORDER BY t.date DESC, t.id DESC
  `).all(userId, month);
  const saved = db.prepare(`
    SELECT COALESCE(SUM(m.amount), 0) AS s FROM fin_goal_moves m JOIN fin_goals g ON g.id = m.goal_id
    WHERE g.user_id = ? AND substr(m.date, 1, 7) = ?
  `).get(userId, month).s;

  const sum = (xs) => round(xs.reduce((t, x) => t + x.amount, 0));
  const income = sum(transactions.filter((t) => t.kind === 'income'));
  const expense = sum(transactions.filter((t) => t.kind === 'expense'));
  const planned = (kind) => sum(plan.filter((p) => p.kind === kind));

  const budgets = db.prepare('SELECT category, amount FROM fin_budgets WHERE user_id = ?').all(userId);
  const spent = new Map();
  for (const t of transactions) {
    if (t.kind === 'expense') spent.set(t.category || 'أخرى', round((spent.get(t.category || 'أخرى') || 0) + t.amount));
  }
  const names = new Set([...budgets.map((b) => b.category), ...spent.keys()]);
  const categories = [...names]
    .map((category) => ({ category, spent: spent.get(category) || 0, budget: budgets.find((b) => b.category === category)?.amount ?? null }))
    .sort((a, b) => b.spent - a.spent || (b.budget || 0) - (a.budget || 0));

  const debts = debtsFor(userId, { open: true });
  const owed = (direction) => round(debts.filter((d) => d.direction === direction).reduce((t, d) => t + d.remaining, 0));

  return {
    month,
    plan,
    transactions,
    categories,
    totals: {
      income,
      expense,
      saved: round(saved),
      net: round(income - expense - saved),
      // سداد سلفة لك يرجع مالك، فلا يُحسب دخلاً متوقعاً
      expectedIncome: sum(plan.filter((p) => p.kind === 'income' && !p.debt_id)),
      plannedExpense: planned('expense'),
      plannedSaving: planned('saving'),
      budget: round(budgets.reduce((t, b) => t + b.amount, 0)),
    },
    debts: { lent: owed('lent'), borrowed: owed('borrowed'), open: debts.length },
    budget: monthBudget(userId, month, plan),
    accounts: (() => {
      const list = listAccounts(userId);
      return { list, available: availableBalance(list) };
    })(),
    // خطة الشهر كما تُعرض: الدخل المؤجل يظهر في الشهر الذي يُحسب له، ومعه شهره الأصلي للتسجيل
    planView: [
      ...planFor(userId, previousMonth(month)).filter((p) => p.next_month).map((p) => ({ ...p, period: previousMonth(month) })),
      ...plan.filter((p) => !p.next_month).map((p) => ({ ...p, period: month })),
    ],
  };
}

// السلفة التي تحتاج تذكيراً اليوم: يوم موعدها وقبله بيوم، ثم كل أسبوع بعد التأخر.
// بدون موعد: كل 30 يوماً من تاريخها. السلفة بالأقساط يذكّر بها موعد قسطها.
function debtNeedsReminder(debt, today) {
  if (debt.installment) return false;
  if (debt.due_date) {
    const late = daysBetween(debt.due_date, today);
    if (late === -1 || late === 0) return true;
    return late > 0 && late % 7 === 0;
  }
  const age = daysBetween(debt.date, today);
  return age > 0 && age % 30 === 0;
}

// ما يذكّر به البوت صباح يوم معين
export function dueOn(userId, today) {
  const tomorrow = addDays(today, 1);
  const months = [...new Set([today.slice(0, 7), tomorrow.slice(0, 7)])];
  const pending = months.flatMap((m) => planFor(userId, m)).filter((p) => !p.done && p.due);
  return {
    income: pending.filter((p) => p.kind === 'income' && p.due === today),
    bills: pending.filter((p) => p.kind === 'expense' && (p.due === today || p.due === tomorrow)),
    debts: debtsFor(userId, { open: true })
      .filter((d) => debtNeedsReminder(d, today))
      .map((d) => ({ ...d, late: d.due_date ? daysBetween(d.due_date, today) : null, age: daysBetween(d.date, today) })),
    // إيجارات العقارات: اليوم وبكرة، والمتأخر
    rents: rentsDueOn(userId, today).map(({ property, unit, tenant, amount, due_date, late_days, in_days }) =>
      ({ property, unit, tenant, amount, due_date, late_days, in_days })),
  };
}

// قسط سلفة: دفعة على السلفة لشهرها، والقسط الذي عليك يُسجَّل مصروفاً أيضاً
function completeInstallment(userId, item, { month, amount, date }) {
  const debt = debtsFor(userId).find((d) => d.id === item.debt_id);
  if (!debt || debt.closed_at) return { error: 'السلفة مسددة بالكامل', status: 400 };
  const value = amount === undefined || amount === null ? round(Math.min(item.amount, debt.remaining)) : toAmount(amount);
  if (value === null) return { error: 'المبلغ غير صالح', status: 400 };
  if (value > debt.remaining + 0.001) return { error: `المتبقي ${debt.remaining} فقط`, status: 400 };
  db.prepare('INSERT INTO fin_debt_payments (debt_id, amount, date, recurring_id, period) VALUES (?, ?, ?, ?, ?)')
    .run(debt.id, value, date, item.id, month);
  if (debt.direction === 'borrowed') {
    db.prepare(`
      INSERT INTO fin_transactions (user_id, kind, amount, title, category, date, recurring_id, period)
      VALUES (?, 'expense', ?, ?, ?, ?, ?, ?)
    `).run(userId, value, item.title, item.category || 'أقساط', date, item.id, month);
  }
  syncDebtClosed(debt.id, date);
  return { ok: true, remaining: round(debt.remaining - value) };
}

// العملية غير المربوطة اللي planFor يحسبها مغطّية للبند في هالشهر، أو null
function coveringTransaction(userId, item, month) {
  const done = planFor(userId, month).find((p) => p.id === item.id)?.done;
  if (!done?.matched) return null;
  return db.prepare('SELECT id, title, date FROM fin_transactions WHERE id = ? AND user_id = ?').get(done.txIds[0], userId) || null;
}

// يلغي تسجيل بند لشهر: عملياته وحركات ادخاره ودفعات سلفته
export function undoPlanItem(userId, itemId, month) {
  const item = db.prepare('SELECT * FROM fin_recurring WHERE id = ? AND user_id = ?').get(itemId, userId);
  if (!item) return { error: 'غير موجود', status: 404 };
  const removed = db.prepare('DELETE FROM fin_transactions WHERE user_id = ? AND recurring_id = ? AND period = ?').run(userId, item.id, month).changes;
  // البند مغطّى بعملية سجلها المستخدم بنفسه: ما نحذف عمليته، نقول له وش اللي مغطّيه
  const covered = !removed && !item.debt_id && item.kind !== 'saving' && coveringTransaction(userId, item, month);
  if (covered) return { error: `هالبند محسوب من عملية «${covered.title}» بتاريخ ${covered.date}. احذفها أو عدّلها من العمليات.`, status: 409 };
  db.prepare(`
    DELETE FROM fin_goal_moves WHERE recurring_id = ? AND period = ?
      AND goal_id IN (SELECT id FROM fin_goals WHERE user_id = ?)
  `).run(item.id, month, userId);
  if (item.debt_id) {
    db.prepare('DELETE FROM fin_debt_payments WHERE debt_id = ? AND recurring_id = ? AND period = ?').run(item.debt_id, item.id, month);
    syncDebtClosed(item.debt_id, localDate());
  }
  return { ok: true };
}

// تسجيل بند من الخطة: دخل أو مصروف يصير عملية، والادخار يصير حركة في هدفه
export function completePlanItem(userId, itemId, { month, amount, date }) {
  const item = db.prepare('SELECT * FROM fin_recurring WHERE id = ? AND user_id = ?').get(itemId, userId);
  if (!item) return { error: 'البند غير موجود', status: 404 };
  if (!isMonth(month) || !isDate(date)) return { error: 'التاريخ غير صالح', status: 400 };
  // البند ينسجل مرة وحدة بالشهر، عشان الضغط مرتين ما يكرر العملية
  const table = item.debt_id ? 'fin_debt_payments' : item.kind === 'saving' ? 'fin_goal_moves' : 'fin_transactions';
  if (db.prepare(`SELECT 1 FROM ${table} WHERE recurring_id = ? AND period = ?`).get(item.id, month)) {
    return { error: 'هالبند مسجّل لهالشهر من قبل', status: 409 };
  }
  if (item.debt_id) return db.transaction(() => completeInstallment(userId, item, { month, amount, date }))();
  const value = amount === undefined || amount === null ? item.amount : toAmount(amount);
  if (value === null) return { error: 'المبلغ غير صالح', status: 400 };
  // عملية سجلها المستخدم تغطي البند: نربطها بالبند بدل ما نضيف عملية ثانية بنفس المبلغ
  const covered = item.kind !== 'saving' && coveringTransaction(userId, item, month);
  if (covered) {
    db.prepare('UPDATE fin_transactions SET recurring_id = ?, period = ? WHERE id = ?').run(item.id, month, covered.id);
    return { ok: true, linked: covered.id };
  }
  if (item.kind === 'saving') {
    if (!item.goal_id) return { error: 'اربط بند الادخار بهدف أولاً', status: 400 };
    db.prepare('INSERT INTO fin_goal_moves (goal_id, amount, date, recurring_id, period) VALUES (?, ?, ?, ?, ?)')
      .run(item.goal_id, value, date, item.id, month);
  } else {
    db.prepare(`
      INSERT INTO fin_transactions (user_id, kind, amount, title, category, date, recurring_id, period)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(userId, item.kind, value, item.title, item.category, date, item.id, month);
  }
  return { ok: true };
}

export function addTransaction(userId, body, source = 'manual') {
  const { kind, title, category, date } = body || {};
  const amount = toAmount(body?.amount);
  if (!['income', 'expense'].includes(kind) || !isDate(date)) return { error: 'بيانات غير صالحة', status: 400 };
  if (amount === null) return { error: 'المبلغ غير صالح', status: 400 };
  // الحساب برقمه أو اسمه أو آخر 4 أرقام؛ بدونه تنحسب على الحساب الافتراضي
  const ref = body.account_id ?? body.account;
  const account = ref === undefined || ref === null || ref === '' ? null : findAccount(userId, ref);
  if (ref !== undefined && ref !== null && ref !== '' && !account) return { error: `ما لقيت حساب "${ref}"`, status: 400 };
  const name = String(title || '').trim() || category || (kind === 'income' ? 'دخل' : 'مصروف');
  const info = db.prepare(`
    INSERT INTO fin_transactions (user_id, kind, amount, title, category, date, source, account_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(userId, kind, amount, name.slice(0, 120), category ? String(category).slice(0, 40) : null, date, source, account?.id ?? null);
  return { id: Number(info.lastInsertRowid), account: account?.name ?? null };
}

export function addDebt(userId, body, source = 'manual') {
  const { person, direction, date, due_date: due, note } = body || {};
  const amount = toAmount(body?.amount);
  if (!String(person || '').trim()) return { error: 'اسم الشخص مطلوب', status: 400 };
  if (!['lent', 'borrowed'].includes(direction) || !isDate(date) || (due && !isDate(due))) return { error: 'بيانات غير صالحة', status: 400 };
  if (amount === null) return { error: 'المبلغ غير صالح', status: 400 };
  const installment = body.installment_amount
    ? { amount: body.installment_amount, day: body.installment_day, start_month: body.installment_start }
    : null;
  if (installment) {
    const problem = installmentProblem(installment);
    if (problem) return { error: problem, status: 400 };
  }
  return db.transaction(() => {
    const info = db.prepare(`
      INSERT INTO fin_debts (user_id, person, direction, amount, date, due_date, note, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(userId, String(person).trim().slice(0, 80), direction, amount, date, due || null, note ? String(note).slice(0, 500) : null, source);
    const id = Number(info.lastInsertRowid);
    if (installment) setInstallment(userId, id, installment);
    return { id };
  })();
}

// دفعة من سلفة. تقفل السلفة تلقائياً عند سدادها كاملة.
export function addDebtPayment(userId, debtId, body) {
  const debt = debtsFor(userId).find((d) => d.id === debtId);
  if (!debt) return { error: 'السلفة غير موجودة', status: 404 };
  const amount = toAmount(body?.amount ?? debt.remaining);
  if (amount === null || !isDate(body?.date)) return { error: 'بيانات غير صالحة', status: 400 };
  if (amount > debt.remaining + 0.001) return { error: `المتبقي ${debt.remaining} فقط`, status: 400 };
  db.prepare('INSERT INTO fin_debt_payments (debt_id, amount, date) VALUES (?, ?, ?)').run(debt.id, amount, body.date);
  syncDebtClosed(debt.id, body.date);
  return { ok: true, remaining: round(debt.remaining - amount) };
}

export function syncDebtClosed(debtId, date) {
  const d = db.prepare(`
    SELECT d.amount, d.closed_at, COALESCE((SELECT SUM(amount) FROM fin_debt_payments WHERE debt_id = d.id), 0) AS paid
    FROM fin_debts d WHERE d.id = ?
  `).get(debtId);
  const settled = d.paid >= d.amount - 0.001;
  if (settled && !d.closed_at) db.prepare('UPDATE fin_debts SET closed_at = ? WHERE id = ?').run(date, debtId);
  if (!settled && d.closed_at) db.prepare('UPDATE fin_debts SET closed_at = NULL WHERE id = ?').run(debtId);
}


// متى تخلص كل سلفة: بالقسط الشهري من أول شهر ما انسدد قسطه، أو بموعدها إذا ما لها قسط.
export function debtPayoff(userId, now = new Date()) {
  const current = localMonth(now);
  return debtsFor(userId, { open: true }).map((d) => {
    const base = { id: d.id, person: d.person, direction: d.direction, amount: d.amount, paid: d.paid, remaining: d.remaining };
    if (d.installment) {
      let month = d.installment.start_month > current ? d.installment.start_month : current;
      if (month === current && d.payments.some((p) => p.period === current)) month = nextMonth(current);
      let left = d.remaining;
      let last = null;
      let count = 0;
      while (left > 0.009 && count < 240) {
        left = round(left - Math.min(d.installment.amount, left));
        last = month;
        month = nextMonth(month);
        count += 1;
      }
      return { ...base, installment: d.installment.amount, starts: d.installment.start_month, months_left: count, ends: last };
    }
    if (d.due_date) return { ...base, installment: null, months_left: null, ends: d.due_date.slice(0, 7), due_date: d.due_date };
    return { ...base, installment: null, months_left: null, ends: null };
  });
}

// الرصيد المتوقع آخر كل شهر: من الرصيد المتاح الحين، ثم يضيف ما بقي من دخل الشهر ويطرح ما بقي من مصاريفه وادخاره،
// وللشهور الجاية خطتها كاملة. بدون حسابات يعرض صافي كل شهر فقط.
export function forecast(userId, months = 6, now = new Date()) {
  const accounts = listAccounts(userId);
  let balance = availableBalance(accounts);
  const rows = [];
  let month = localMonth(now);
  for (let i = 0; i < months; i += 1) {
    const b = monthSummary(userId, month).budget;
    const net = round(b.income.total - b.expenses.total - b.saving.planned);
    const rest = i === 0
      ? round((b.income.total - b.income.received) - b.expenses.pending - (b.saving.planned - b.saving.total))
      : net;
    if (balance !== null) balance = round(balance + rest);
    rows.push({ month, income: b.income.total, expenses: b.expenses.total, saving: b.saving.planned, net, end_balance: balance });
    month = nextMonth(month);
  }
  return { start_balance: availableBalance(accounts), months: rows, debts: debtPayoff(userId, now) };
}


/* ── تعديلات يستخدمها الموقع (routes/finance.js) وبوت الواتساب (routes/control.js) بنفس القواعد ── */
// كل دالة ترجع { error, status } أو النتيجة، والمسار يحوّلها لرد.
const PLAN_KINDS = ['income', 'expense', 'saving'];
const text = (v, max) => String(v ?? '').trim().slice(0, max);
const ownsGoal = (userId, goalId) => !goalId || db.prepare('SELECT 1 FROM fin_goals WHERE id = ? AND user_id = ?').get(goalId, userId);

// تعديل عملية. نوعها (دخل/مصروف) ينعدل بس لو ما هي مربوطة ببند في الخطة.
export function updateTransaction(tx, changes = {}) {
  const has = (k) => Object.hasOwn(changes, k);
  const amount = has('amount') ? toAmount(changes.amount) : tx.amount;
  const date = has('date') ? changes.date : tx.date;
  const title = has('title') ? text(changes.title, 120) : tx.title;
  if (amount === null || !isDate(date) || !title) return { error: 'بيانات غير صالحة', status: 400 };
  const category = has('category') ? (text(changes.category, 40) || null) : tx.category;
  const kind = has('kind') && !tx.recurring_id && ['income', 'expense'].includes(changes.kind) ? changes.kind : tx.kind;
  db.prepare('UPDATE fin_transactions SET kind = ?, amount = ?, date = ?, title = ?, category = ? WHERE id = ?')
    .run(kind, amount, date, title, category, tx.id);
  return { id: tx.id, title, amount };
}

// يقرأ بند خطة من الطلب، فوق البند الموجود لو هو تعديل
export function readPlanItem(body = {}, existing = {}) {
  const b = { ...existing, ...body };
  const kind = b.kind;
  const amount = toAmount(b.amount);
  const title = text(b.title, 120);
  const day = blank(b.day) ? null : Number(b.day);
  const once = b.once_date || null;
  if (!PLAN_KINDS.includes(kind) || !title || amount === null) return { error: 'بيانات غير صالحة: يلزم النوع والعنوان والمبلغ', status: 400 };
  if (day !== null && !(Number.isInteger(day) && day >= 1 && day <= 31)) return { error: 'اليوم بين 1 و31', status: 400 };
  if (once && !isDate(once)) return { error: 'التاريخ غير صالح', status: 400 };
  return {
    kind, amount, title, once_date: once, day: once ? null : day,
    category: kind === 'saving' ? null : (text(b.category, 40) || null),
    goal_id: kind === 'saving' && b.goal_id ? Number(b.goal_id) : null,
    // دخل آخر الشهر الذي يُحسب في ميزانية الشهر الجاي
    // (البند لمرة وحدة له تاريخه، فما ينطبق عليه)
    next_month: kind === 'income' && !once && b.next_month ? 1 : 0,
  };
}

export function addPlanItem(userId, body = {}) {
  const item = readPlanItem(body);
  if (item.error) return item;
  if (!ownsGoal(userId, item.goal_id)) return { error: 'الهدف غير موجود', status: 400 };
  const chosen = isMonth(body.start_month) ? body.start_month : localMonth();
  // دخل آخر الشهر يُصرف على الشهر اللي بعده، فاللي نزل الشهر الماضي هو دخل هالشهر.
  // نبدأه من الشهر الماضي عشان أول شهر ما يطلع بدون دخل.
  const start = item.next_month && !item.once_date ? previousMonth(chosen) : chosen;
  const info = db.prepare(`
    INSERT INTO fin_recurring (user_id, kind, title, amount, category, day, once_date, goal_id, start_month, next_month)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(userId, item.kind, item.title, item.amount, item.category, item.day, item.once_date, item.goal_id, start, item.next_month);
  return { id: Number(info.lastInsertRowid), title: item.title, amount: item.amount };
}

export function updatePlanItem(userId, existing, changes = {}) {
  const item = readPlanItem(changes, existing);
  if (item.error) return item;
  if (!ownsGoal(userId, item.goal_id)) return { error: 'الهدف غير موجود', status: 400 };
  db.prepare(`
    UPDATE fin_recurring SET kind = ?, title = ?, amount = ?, category = ?, day = ?, once_date = ?, goal_id = ?, next_month = ? WHERE id = ?
  `).run(item.kind, item.title, item.amount, item.category, item.day, item.once_date, item.goal_id, item.next_month, existing.id);
  return { id: existing.id, title: item.title, amount: item.amount };
}

// ميزانية فئة. مبلغ فاضي أو صفر يشيلها.
export function setBudget(userId, categoryInput, amountInput) {
  const category = text(categoryInput, 40);
  if (!category) return { error: 'الفئة مطلوبة', status: 400 };
  const clear = blank(amountInput) || Number(amountInput) === 0;
  const amount = clear ? null : toAmount(amountInput);
  if (!clear && amount === null) return { error: 'المبلغ غير صالح', status: 400 };
  if (amount === null) db.prepare('DELETE FROM fin_budgets WHERE user_id = ? AND category = ?').run(userId, category);
  else db.prepare(`
    INSERT INTO fin_budgets (user_id, category, amount) VALUES (?, ?, ?)
    ON CONFLICT(user_id, category) DO UPDATE SET amount = excluded.amount
  `).run(userId, category, amount);
  return { category, amount };
}

export function addGoal(userId, body = {}) {
  const title = text(body.title, 120);
  const target = body.target ? toAmount(body.target) : null;
  const targetDate = body.target_date || null;
  if (!title || (body.target && target === null) || (targetDate && !isDate(targetDate))) return { error: 'بيانات غير صالحة', status: 400 };
  const info = db.prepare('INSERT INTO fin_goals (user_id, title, target, target_date) VALUES (?, ?, ?, ?)').run(userId, title, target, targetDate);
  return { id: Number(info.lastInsertRowid), title };
}

// إيداع بمبلغ موجب، وسحب بمبلغ سالب لا يتجاوز الرصيد. goal من goalsFor (فيه saved).
export function moveGoal(goal, amountInput, date) {
  const raw = Number(amountInput);
  if (!Number.isFinite(raw) || raw === 0 || !isDate(date)) return { error: 'بيانات غير صالحة', status: 400 };
  if (raw < 0 && -raw > goal.saved + 0.001) return { error: `الرصيد ${goal.saved} فقط`, status: 400 };
  db.prepare('INSERT INTO fin_goal_moves (goal_id, amount, date) VALUES (?, ?, ?)').run(goal.id, round(raw), date);
  return { id: goal.id, title: goal.title, saved: round(goal.saved + raw) };
}
