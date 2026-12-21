// النظام المالي: الخطة الشهرية، العمليات، الميزانيات، السلف، أهداف الادخار
import { Router } from 'express';
import db from '../models/db.js';
import { requireAuth } from '../middleware/auth.js';
import { aiLimit } from '../middleware/rateLimits.js';
import {
  isMonth, isDate, toAmount, monthSummary, debtsFor, goalsFor, dueOn,
  completePlanItem, undoPlanItem, stopPlanItem, setInstallment, addTransaction, addDebt, addDebtPayment, syncDebtClosed, forecast, previousMonth
} from '../utils/finance.js';
import { listAccounts, availableBalance, addAccount, updateAccount, setBalance, findAccount, addTransfer, transfersFor, deleteTransfer } from '../utils/accounts.js';
import { parseBankMessage } from '../utils/claude.js';
import { localDate, localMonth } from '../utils/time.js';
import {
  realEstateOverview, saveProperty, deleteProperty, saveUnit, deleteUnit, payRent, undoRentPayment,
  botOverview, botSaveProperty, botSaveUnit, botPayRent, botDelete,
} from '../utils/realestate.js';

const router = Router();
const KINDS = ['income', 'expense', 'saving'];
const text = (v, max) => String(v ?? '').trim().slice(0, max);
const send = (res, result, okStatus = 200) =>
  result.error ? res.status(result.status).json({ error: result.error }) : res.status(okStatus).json(result);

// بوت الواتساب، بنفس توكن المهام. الحالة والتذكير تُحسب هنا حتى يبقى منطق المال في مكان واحد.
router.post('/webhook', (req, res) => {
  const { token, action } = req.body || {};
  if (!token) return res.status(400).json({ error: 'token required' });
  const user = db.prepare('SELECT id FROM users WHERE webhook_token = ?').get(token);
  if (!user) return res.status(401).json({ error: 'invalid token' });
  const b = req.body;

  switch (action) {
    case 'transaction': return send(res, addTransaction(user.id, b, 'whatsapp'), 201);
    case 'accounts': {
      const list = listAccounts(user.id);
      return res.json({ available: availableBalance(list), accounts: list.map(({ id, name, type, last4, balance, is_default }) => ({ id, name, type, last4, balance, is_default })) });
    }
    case 'account_balance': {
      const account = findAccount(user.id, b.account);
      if (!account) return res.status(400).json({ error: `ما لقيت حساب "${b.account}"` });
      return send(res, setBalance(user.id, account.id, b.balance));
    }
    case 'account_add': return send(res, addAccount(user.id, b), 201);
    case 'transfer': return send(res, addTransfer(user.id, b), 201);
    case 'forecast': return res.json(forecast(user.id, Math.min(12, Math.max(1, Number(b.months) || 6))));
    case 'debt': return send(res, addDebt(user.id, b, 'whatsapp'), 201);
    case 'debt_payment': return send(res, addDebtPayment(user.id, Number(b.id), b));
    case 'plan_done': return send(res, completePlanItem(user.id, Number(b.id), b));
    case 'status': {
      if (!isMonth(b.month)) return res.status(400).json({ error: 'الشهر غير صالح' });
      const s = monthSummary(user.id, b.month);
      return res.json({
        month: s.month,
        // budget هي أرقام الشهر الصحيحة (الدخل والمصاريف والادخار والمتبقي)، وtotals هي العمليات المسجلة فقط
        budget: s.budget,
        accounts: { available: s.accounts.available, list: s.accounts.list.map(({ name, type, last4, balance, is_default }) => ({ name, type, last4, balance, is_default })) },
        totals: s.totals,
        plan: s.plan.map(({ id, kind, title, amount, due, done, goal_title, debt_id, debt_remaining, next_month }) =>
          ({ id, kind, title, amount, due, done: Boolean(done), goal: goal_title, debt_id, debt_remaining, counts_next_month: next_month })),
        categories: s.categories,
        recent: s.transactions.slice(0, 15).map(({ id, kind, title, amount, category, date }) => ({ id, kind, title, amount, category, date })),
        debts: debtsFor(user.id, { open: true }).map(({ id, person, direction, amount, remaining, date, due_date, installment }) =>
          ({ id, person, direction, amount, remaining, date, due_date, installment: installment && { amount: installment.amount, day: installment.day } })),
        goals: goalsFor(user.id).map(({ id, title, target, saved }) => ({ id, title, target, saved })),
        realestate: (() => {
          const r = realEstateOverview(user.id);
          if (!r.properties.length) return null;
          const short = ({ property, unit, tenant, amount, due_date, late_days }) => ({ property, unit, tenant, amount, due_date, late_days });
          return { totals: r.totals, overdue: r.overdue.map(short), upcoming: r.upcoming.slice(0, 10).map(short) };
        })(),
      });
    }
    case 'realestate': return res.json(botOverview(user.id));
    case 're_property': return send(res, botSaveProperty(user.id, b), b.id ? 200 : 201);
    case 're_unit': return send(res, botSaveUnit(user.id, b), b.id ? 200 : 201);
    case 're_pay': return send(res, botPayRent(user.id, b), 201);
    case 're_delete': return send(res, botDelete(user.id, b));
    case 'due':
      if (!isDate(b.today)) return res.status(400).json({ error: 'التاريخ غير صالح' });
      return res.json(dueOn(user.id, b.today));
    default:
      return res.status(400).json({ error: 'action غير معروف' });
  }
});

router.use(requireAuth);

/* ── الحسابات والتحويلات ── */
router.get('/accounts', (req, res) => {
  const list = listAccounts(req.user.id, { archived: req.query.archived === '1' });
  res.json({ accounts: list, available: availableBalance(list.filter((a) => !a.archived)) });
});
router.post('/accounts', (req, res) => send(res, addAccount(req.user.id, req.body), 201));
router.put('/accounts/:id', (req, res) => send(res, updateAccount(req.user.id, Number(req.params.id), req.body || {})));
router.put('/accounts/:id/balance', (req, res) => send(res, setBalance(req.user.id, Number(req.params.id), req.body?.balance)));
router.get('/transfers', (req, res) => {
  if (!isMonth(req.query.month)) return res.status(400).json({ error: 'الشهر غير صالح' });
  res.json(transfersFor(req.user.id, req.query.month));
});
router.post('/transfers', (req, res) => send(res, addTransfer(req.user.id, req.body || {}), 201));
router.delete('/transfers/:id', (req, res) => send(res, deleteTransfer(req.user.id, Number(req.params.id))));

/* ── التوقعات ── */
router.get('/forecast', (req, res) => res.json(forecast(req.user.id, Math.min(12, Math.max(1, Number(req.query.months) || 6)))));

/* ── قراءة رسالة بنك ── */
router.post('/parse-sms', aiLimit, async (req, res) => {
  const message = String(req.body?.text || '').trim();
  if (!message) return res.status(400).json({ error: 'الرسالة فاضية' });
  const parsed = await parseBankMessage(message);
  if (!parsed.amount) return res.status(422).json({ error: 'ما لقيت مبلغ في الرسالة' });
  const account = parsed.last4 ? findAccount(req.user.id, parsed.last4) : null;
  res.json({ ...parsed, account_id: account?.id ?? null, account_name: account?.name ?? null });
});

router.get('/summary', (req, res) => {
  if (!isMonth(req.query.month)) return res.status(400).json({ error: 'الشهر غير صالح' });
  res.json(monthSummary(req.user.id, req.query.month));
});

/* ── العمليات ── */
router.post('/transactions', (req, res) => send(res, addTransaction(req.user.id, req.body), 201));

router.put('/transactions/:id', (req, res) => {
  const t = db.prepare('SELECT * FROM fin_transactions WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id);
  if (!t) return res.status(404).json({ error: 'غير موجود' });
  const b = req.body || {};
  const amount = 'amount' in b ? toAmount(b.amount) : t.amount;
  const date = 'date' in b ? b.date : t.date;
  const title = 'title' in b ? text(b.title, 120) : t.title;
  if (amount === null || !isDate(date) || !title) return res.status(400).json({ error: 'بيانات غير صالحة' });
  const category = 'category' in b ? (text(b.category, 40) || null) : t.category;
  // نوع العملية ينعدل بس لو ما هي مربوطة ببند في الخطة
  const kind = 'kind' in b && !t.recurring_id && ['income', 'expense'].includes(b.kind) ? b.kind : t.kind;
  db.prepare('UPDATE fin_transactions SET kind = ?, amount = ?, date = ?, title = ?, category = ? WHERE id = ?').run(kind, amount, date, title, category, t.id);
  res.json({ ok: true });
});

router.delete('/transactions/:id', (req, res) => {
  const info = db.prepare('DELETE FROM fin_transactions WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user.id);
  if (!info.changes) return res.status(404).json({ error: 'غير موجود' });
  res.json({ ok: true });
});

/* ── الخطة: الدخل والالتزامات والادخار الثابت ── */
function readPlanItem(body, existing = {}) {
  const b = { ...existing, ...body };
  const kind = b.kind;
  const amount = toAmount(b.amount);
  const title = text(b.title, 120);
  const day = b.day === null || b.day === '' || b.day === undefined ? null : Number(b.day);
  const once = b.once_date || null;
  if (!KINDS.includes(kind) || !title || amount === null) return { error: 'بيانات غير صالحة' };
  if (day !== null && !(Number.isInteger(day) && day >= 1 && day <= 31)) return { error: 'اليوم بين 1 و31' };
  if (once && !isDate(once)) return { error: 'التاريخ غير صالح' };
  return {
    kind, amount, title, once_date: once, day: once ? null : day,
    category: kind === 'saving' ? null : (text(b.category, 40) || null),
    goal_id: kind === 'saving' && b.goal_id ? Number(b.goal_id) : null,
    // دخل آخر الشهر الذي يُحسب في ميزانية الشهر الجاي
    next_month: kind === 'income' && b.next_month ? 1 : 0
  };
}

const ownsGoal = (userId, goalId) => !goalId || db.prepare('SELECT 1 FROM fin_goals WHERE id = ? AND user_id = ?').get(goalId, userId);

router.get('/plan', (req, res) => {
  res.json(db.prepare(`
    SELECT r.*, g.title AS goal_title, d.closed_at AS debt_closed FROM fin_recurring r
      LEFT JOIN fin_goals g ON g.id = r.goal_id LEFT JOIN fin_debts d ON d.id = r.debt_id
    WHERE r.user_id = ? AND r.end_month IS NULL AND d.closed_at IS NULL ORDER BY r.kind, r.once_date IS NOT NULL, r.day IS NULL, r.day, r.id
  `).all(req.user.id));
});

router.post('/plan', (req, res) => {
  const item = readPlanItem(req.body);
  if (item.error) return res.status(400).json(item);
  if (!ownsGoal(req.user.id, item.goal_id)) return res.status(400).json({ error: 'الهدف غير موجود' });
  const chosen = isMonth(req.body?.start_month) ? req.body.start_month : localMonth();
  // دخل آخر الشهر يُصرف على الشهر اللي بعده، فاللي نزل الشهر الماضي هو دخل هالشهر.
  // نبدأه من الشهر الماضي عشان أول شهر ما يطلع بدون دخل.
  const start = item.next_month && !item.once_date ? previousMonth(chosen) : chosen;
  db.prepare(`
    INSERT INTO fin_recurring (user_id, kind, title, amount, category, day, once_date, goal_id, start_month, next_month)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(req.user.id, item.kind, item.title, item.amount, item.category, item.day, item.once_date, item.goal_id, start, item.next_month);
  res.status(201).json({ ok: true });
});

router.put('/plan/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM fin_recurring WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id);
  if (!existing) return res.status(404).json({ error: 'غير موجود' });
  const item = readPlanItem(req.body, existing);
  if (item.error) return res.status(400).json(item);
  if (!ownsGoal(req.user.id, item.goal_id)) return res.status(400).json({ error: 'الهدف غير موجود' });
  db.prepare(`
    UPDATE fin_recurring SET kind = ?, title = ?, amount = ?, category = ?, day = ?, once_date = ?, goal_id = ?, next_month = ? WHERE id = ?
  `).run(item.kind, item.title, item.amount, item.category, item.day, item.once_date, item.goal_id, item.next_month, existing.id);
  res.json({ ok: true });
});

// يوقف البند من الشهر المرسل، فتبقى الشهور السابقة كما هي
router.delete('/plan/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM fin_recurring WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id);
  if (!existing) return res.status(404).json({ error: 'غير موجود' });
  stopPlanItem(existing, isMonth(req.query.month) ? req.query.month : localMonth());
  res.json({ ok: true });
});

router.post('/plan/:id/done', (req, res) => send(res, completePlanItem(req.user.id, Number(req.params.id), req.body || {})));

router.delete('/plan/:id/done', (req, res) => {
  if (!isMonth(req.query.month)) return res.status(400).json({ error: 'الشهر غير صالح' });
  send(res, undoPlanItem(req.user.id, Number(req.params.id), req.query.month));
});

/* ── الميزانيات ── */
router.put('/budgets', (req, res) => {
  const category = text(req.body?.category, 40);
  if (!category) return res.status(400).json({ error: 'الفئة مطلوبة' });
  const amount = toAmount(req.body?.amount);
  if (amount === null) db.prepare('DELETE FROM fin_budgets WHERE user_id = ? AND category = ?').run(req.user.id, category);
  else db.prepare(`
    INSERT INTO fin_budgets (user_id, category, amount) VALUES (?, ?, ?)
    ON CONFLICT(user_id, category) DO UPDATE SET amount = excluded.amount
  `).run(req.user.id, category, amount);
  res.json({ ok: true });
});

/* ── السلف ── */
router.get('/debts', (req, res) => res.json(debtsFor(req.user.id)));
router.post('/debts', (req, res) => send(res, addDebt(req.user.id, req.body), 201));

router.put('/debts/:id', (req, res) => {
  const d = db.prepare('SELECT * FROM fin_debts WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id);
  if (!d) return res.status(404).json({ error: 'غير موجود' });
  const b = req.body || {};
  const person = 'person' in b ? text(b.person, 80) : d.person;
  const amount = 'amount' in b ? toAmount(b.amount) : d.amount;
  const due = 'due_date' in b ? (b.due_date || null) : d.due_date;
  const note = 'note' in b ? (text(b.note, 500) || null) : d.note;
  if (!person || amount === null || (due && !isDate(due))) return res.status(400).json({ error: 'بيانات غير صالحة' });
  db.prepare('UPDATE fin_debts SET person = ?, amount = ?, due_date = ?, note = ? WHERE id = ?').run(person, amount, due, note, d.id);
  syncDebtClosed(d.id, localDate());
  res.json({ ok: true });
});

router.delete('/debts/:id', (req, res) => {
  const info = db.prepare('DELETE FROM fin_debts WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user.id);
  if (!info.changes) return res.status(404).json({ error: 'غير موجود' });
  res.json({ ok: true });
});

// قسط شهري للسلفة. amount فارغ يوقف القسط.
router.put('/debts/:id/installment', (req, res) => send(res, setInstallment(req.user.id, Number(req.params.id), req.body || {})));

router.post('/debts/:id/payments',(req, res) => send(res, addDebtPayment(req.user.id, Number(req.params.id), req.body), 201));

router.delete('/debts/:id/payments/:pid', (req, res) => {
  const debtId = Number(req.params.id);
  if (!db.prepare('SELECT 1 FROM fin_debts WHERE id = ? AND user_id = ?').get(debtId, req.user.id)) return res.status(404).json({ error: 'غير موجود' });
  db.prepare('DELETE FROM fin_debt_payments WHERE id = ? AND debt_id = ?').run(Number(req.params.pid), debtId);
  syncDebtClosed(debtId, localDate());
  res.json({ ok: true });
});

/* ── العقارات والإيجارات ── */
router.get('/realestate', (req, res) => res.json(realEstateOverview(req.user.id)));
router.post('/realestate/properties', (req, res) => send(res, saveProperty(req.user.id, req.body), 201));
router.put('/realestate/properties/:id', (req, res) => send(res, saveProperty(req.user.id, req.body, Number(req.params.id))));
router.delete('/realestate/properties/:id', (req, res) => send(res, deleteProperty(req.user.id, Number(req.params.id))));
router.post('/realestate/units', (req, res) => send(res, saveUnit(req.user.id, req.body), 201));
router.put('/realestate/units/:id', (req, res) => send(res, saveUnit(req.user.id, req.body, Number(req.params.id))));
router.delete('/realestate/units/:id', (req, res) => send(res, deleteUnit(req.user.id, Number(req.params.id))));
router.post('/realestate/units/:id/pay', (req, res) => send(res, payRent(req.user.id, Number(req.params.id), req.body || {}), 201));
router.delete('/realestate/payments/:id', (req, res) => send(res, undoRentPayment(req.user.id, Number(req.params.id))));

/* ── أهداف الادخار ── */
router.get('/goals', (req, res) => res.json(goalsFor(req.user.id)));

router.post('/goals', (req, res) => {
  const title = text(req.body?.title, 120);
  const target = req.body?.target ? toAmount(req.body.target) : null;
  const targetDate = req.body?.target_date || null;
  if (!title || (req.body?.target && target === null) || (targetDate && !isDate(targetDate))) return res.status(400).json({ error: 'بيانات غير صالحة' });
  const info = db.prepare('INSERT INTO fin_goals (user_id, title, target, target_date) VALUES (?, ?, ?, ?)').run(req.user.id, title, target, targetDate);
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

router.put('/goals/:id', (req, res) => {
  const g = db.prepare('SELECT * FROM fin_goals WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id);
  if (!g) return res.status(404).json({ error: 'غير موجود' });
  const b = req.body || {};
  const title = 'title' in b ? text(b.title, 120) : g.title;
  const target = 'target' in b ? (b.target ? toAmount(b.target) : null) : g.target;
  const targetDate = 'target_date' in b ? (b.target_date || null) : g.target_date;
  if (!title || (b.target && target === null) || (targetDate && !isDate(targetDate))) return res.status(400).json({ error: 'بيانات غير صالحة' });
  db.prepare('UPDATE fin_goals SET title = ?, target = ?, target_date = ? WHERE id = ?').run(title, target, targetDate, g.id);
  res.json({ ok: true });
});

router.delete('/goals/:id', (req, res) => {
  const info = db.prepare('DELETE FROM fin_goals WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user.id);
  if (!info.changes) return res.status(404).json({ error: 'غير موجود' });
  res.json({ ok: true });
});

// إيداع بمبلغ موجب، وسحب بمبلغ سالب لا يتجاوز الرصيد
router.post('/goals/:id/moves', (req, res) => {
  const goal = goalsFor(req.user.id).find((g) => g.id === Number(req.params.id));
  if (!goal) return res.status(404).json({ error: 'غير موجود' });
  const raw = Number(req.body?.amount);
  if (!Number.isFinite(raw) || raw === 0 || !isDate(req.body?.date)) return res.status(400).json({ error: 'بيانات غير صالحة' });
  if (raw < 0 && -raw > goal.saved + 0.001) return res.status(400).json({ error: `الرصيد ${goal.saved} فقط` });
  db.prepare('INSERT INTO fin_goal_moves (goal_id, amount, date) VALUES (?, ?, ?)').run(goal.id, Math.round(raw * 100) / 100, req.body.date);
  res.status(201).json({ ok: true });
});

export default router;
