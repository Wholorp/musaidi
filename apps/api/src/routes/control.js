// تحكم بوت الواتساب في المهام والمالية، بنفس توكن المهام.
// كل عنصر يُحدد برقمه أو بوصفه (عنوان، مبلغ، تاريخ)، فالبوت لا يحتاج أرقاماً مخفية.
import { Router } from 'express';
import db from '../models/db.js';
import { isDate, isMonth, toAmount, goalsFor, stopPlanItem } from '../utils/finance.js';
import { localDate, localMonth } from '../utils/time.js';

const router = Router();
const text = (v, max) => String(v ?? '').trim().slice(0, max);
const lower = (v) => String(v ?? '').trim().toLowerCase();
const thisMonth = () => localMonth();
const send = (res, result, okStatus = 200) =>
  result.error ? res.status(result.status || 400).json({ error: result.error }) : res.status(okStatus).json(result);

const TASK_TYPES = ['academic', 'project', 'personal_dev'];
const PRIORITIES = ['low', 'medium', 'high', 'urgent'];
const STATUSES = ['pending', 'in_progress', 'completed'];
const PLAN_KINDS = ['income', 'expense', 'saving'];
const DUE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/;

// يختار عنصراً واحداً: الرقم أولاً، ثم العنوان المطابق تماماً، ثم الذي يحتويه، مع تضييق بالمبلغ والتاريخ.
function pick(rows, ref, label, describe) {
  let items = rows;
  if (ref.id) items = items.filter((r) => r.id === Number(ref.id));
  if (ref.title) {
    const q = lower(ref.title);
    const exact = items.filter((r) => lower(r.title) === q);
    items = exact.length ? exact : items.filter((r) => lower(r.title).includes(q));
  }
  if (ref.amount !== undefined && ref.amount !== null && ref.amount !== '') items = items.filter((r) => Number(r.amount) === Number(ref.amount));
  if (ref.date) items = items.filter((r) => r.date === ref.date);
  if (ref.latest && items.length > 1) items = [items.slice().sort((a, b) => b.id - a.id)[0]];
  if (!ref.id && !ref.title && ref.amount === undefined && !ref.date && !ref.latest) return { error: `حدد ${label} بالعنوان أو الرقم`, status: 400 };
  if (items.length === 0) return { error: `ما لقيت ${label} بهذا الوصف`, status: 404 };
  if (items.length > 1) return { error: `لقيت أكثر من ${label}: ${items.slice(0, 6).map(describe).join('، ')}. حدد أكثر.`, status: 409 };
  return { item: items[0] };
}

const describeTask = (t) => `${t.title}${t.due_date ? ` (${t.due_date.slice(0, 10)})` : ''}`;
const describeTx = (t) => `${t.title} ${t.amount} ريال (${t.date})`;

function findTask(userId, ref, { includeArchived = false } = {}) {
  const rows = db.prepare(
    `SELECT * FROM tasks WHERE user_id = ? ${includeArchived ? '' : 'AND COALESCE(archived, 0) = 0'} ORDER BY id DESC`,
  ).all(userId);
  return pick(rows, ref, 'مهمة', describeTask);
}

/* ── المهام ── */
function updateTask(userId, b) {
  const found = findTask(userId, b);
  if (found.error) return found;
  const t = found.item;
  const c = b.changes || {};
  const updates = [];
  const values = [];
  const set = (field, value) => { updates.push(`${field} = ?`); values.push(value); };

  if (c.title !== undefined) {
    if (!text(c.title, 200)) return { error: 'العنوان فاضي' };
    set('title', text(c.title, 200));
  }
  if (c.description !== undefined) set('description', text(c.description, 4000) || null);
  if (c.due_date !== undefined) {
    if (c.due_date !== null && c.due_date !== '' && !DUE.test(c.due_date)) return { error: 'الموعد لازم YYYY-MM-DD أو YYYY-MM-DDTHH:MM' };
    set('due_date', c.due_date || null);
  }
  if (c.priority !== undefined) {
    if (!PRIORITIES.includes(c.priority)) return { error: 'الأولوية: low أو medium أو high أو urgent' };
    set('priority', c.priority);
  }
  if (c.type !== undefined) {
    if (!TASK_TYPES.includes(c.type)) return { error: 'النوع: academic أو project أو personal_dev' };
    set('type', c.type);
  }
  if (c.status !== undefined) {
    if (!STATUSES.includes(c.status)) return { error: 'الحالة: pending أو in_progress أو completed' };
    set('status', c.status);
    // نفس نقاط الموقع: +10 عند الإكمال، وتُسحب عند التراجع.
    if (c.status === 'completed' && t.status !== 'completed') {
      updates.push("completed_at = datetime('now')");
      db.prepare('UPDATE users SET points = points + 10 WHERE id = ?').run(userId);
    } else if (c.status !== 'completed' && t.status === 'completed') {
      updates.push('completed_at = NULL');
      db.prepare('UPDATE users SET points = MAX(0, points - 10) WHERE id = ?').run(userId);
    }
  }
  if (!updates.length) return { error: 'ما في تعديل' };
  db.prepare(`UPDATE tasks SET ${updates.join(', ')} WHERE id = ? AND user_id = ?`).run(...values, t.id, userId);
  return { id: t.id, title: c.title ? text(c.title, 200) : t.title };
}

function archiveTask(userId, b) {
  const found = findTask(userId, b);
  if (found.error) return found;
  db.prepare("UPDATE tasks SET archived = 1, archived_at = datetime('now') WHERE id = ? AND user_id = ?").run(found.item.id, userId);
  return { id: found.item.id, title: found.item.title };
}

function deleteTask(userId, b) {
  const found = findTask(userId, b, { includeArchived: true });
  if (found.error) return found;
  db.prepare('DELETE FROM tasks WHERE id = ? AND user_id = ?').run(found.item.id, userId);
  return { id: found.item.id, title: found.item.title };
}

/* ── المالية ── */
function findTx(userId, b) {
  const rows = db.prepare('SELECT * FROM fin_transactions WHERE user_id = ? ORDER BY id DESC LIMIT 500').all(userId);
  return pick(rows, b, 'عملية', describeTx);
}

function updateTx(userId, b) {
  const found = findTx(userId, b);
  if (found.error) return found;
  const t = found.item;
  const c = b.changes || {};
  const amount = c.amount !== undefined ? toAmount(c.amount) : t.amount;
  const date = c.date !== undefined ? c.date : t.date;
  const title = c.title !== undefined ? text(c.title, 120) : t.title;
  const category = c.category !== undefined ? (text(c.category, 40) || null) : t.category;
  if (amount === null || !isDate(date) || !title) return { error: 'بيانات غير صالحة' };
  db.prepare('UPDATE fin_transactions SET amount = ?, date = ?, title = ?, category = ? WHERE id = ?').run(amount, date, title, category, t.id);
  return { id: t.id, title, amount };
}

function deleteTx(userId, b) {
  const found = findTx(userId, b);
  if (found.error) return found;
  db.prepare('DELETE FROM fin_transactions WHERE id = ? AND user_id = ?').run(found.item.id, userId);
  return { id: found.item.id, title: describeTx(found.item) };
}

function addPlanItem(userId, b) {
  const kind = b.kind;
  const amount = toAmount(b.amount);
  const title = text(b.title, 120);
  const day = b.day === undefined || b.day === null || b.day === '' ? null : Number(b.day);
  const once = b.once_date || null;
  if (!PLAN_KINDS.includes(kind) || !title || amount === null) return { error: 'بيانات غير صالحة: يلزم النوع والعنوان والمبلغ' };
  if (day !== null && !(Number.isInteger(day) && day >= 1 && day <= 31)) return { error: 'اليوم بين 1 و31' };
  if (once && !isDate(once)) return { error: 'التاريخ غير صالح' };
  let goalId = null;
  if (kind === 'saving' && b.goal) {
    const goal = pick(goalsFor(userId), { title: b.goal }, 'هدف', (g) => g.title);
    if (goal.error) return goal;
    goalId = goal.item.id;
  }
  const start = isMonth(b.start_month) ? b.start_month : thisMonth();
  const info = db.prepare(`
    INSERT INTO fin_recurring (user_id, kind, title, amount, category, day, once_date, goal_id, start_month)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(userId, kind, title, amount, kind === 'saving' ? null : (text(b.category, 40) || null), once ? null : day, once, goalId, start);
  return { id: Number(info.lastInsertRowid), title, amount };
}

function stopPlan(userId, b) {
  const rows = db.prepare(
    "SELECT * FROM fin_recurring WHERE user_id = ? AND (end_month IS NULL OR end_month >= ?) ORDER BY id DESC",
  ).all(userId, thisMonth());
  const found = pick(rows, b, 'بند في الخطة', (r) => `${r.title} ${r.amount} ريال`);
  if (found.error) return found;
  stopPlanItem(found.item, thisMonth());
  return { id: found.item.id, title: found.item.title };
}

// يعدّل بنداً ثابتاً: المبلغ أو اليوم أو العنوان أو التاريخ لمرة وحدة، أو يجعل دخله يُحسب للشهر الجاي.
function updatePlan(userId, b) {
  const rows = db.prepare('SELECT * FROM fin_recurring WHERE user_id = ? ORDER BY id DESC').all(userId);
  const found = pick(rows, b, 'بند في الخطة', (r) => `${r.title} ${r.amount} ريال`);
  if (found.error) return found;
  const r = found.item;
  const c = b.changes || {};
  const amount = c.amount !== undefined ? toAmount(c.amount) : r.amount;
  const title = c.title !== undefined ? text(c.title, 120) : r.title;
  const once = c.once_date !== undefined ? (c.once_date || null) : r.once_date;
  const day = c.day !== undefined ? (c.day === null || c.day === '' ? null : Number(c.day)) : r.day;
  const nextMonth = c.next_month !== undefined ? (c.next_month && r.kind === 'income' ? 1 : 0) : r.next_month || 0;
  if (amount === null || !title) return { error: 'بيانات غير صالحة' };
  if (day !== null && !(Number.isInteger(day) && day >= 1 && day <= 31)) return { error: 'اليوم بين 1 و31' };
  if (once && !isDate(once)) return { error: 'التاريخ غير صالح' };
  db.prepare('UPDATE fin_recurring SET amount = ?, title = ?, day = ?, once_date = ?, next_month = ? WHERE id = ?')
    .run(amount, title, once ? null : day, once, nextMonth, r.id);
  return { id: r.id, title, amount };
}

// يحذف البند من الخطة نهائياً، من كل الشهور. العمليات المسجلة منه تبقى كما هي.
function deletePlan(userId, b) {
  const rows = db.prepare('SELECT * FROM fin_recurring WHERE user_id = ? ORDER BY id DESC').all(userId);
  const found = pick(rows, b, 'بند في الخطة', (r) => `${r.title} ${r.amount} ريال`);
  if (found.error) return found;
  db.prepare('DELETE FROM fin_recurring WHERE id = ? AND user_id = ?').run(found.item.id, userId);
  return { id: found.item.id, title: found.item.title };
}

function setBudget(userId, b) {
  const category = text(b.category, 40);
  if (!category) return { error: 'الفئة مطلوبة' };
  const amount = b.amount ? toAmount(b.amount) : null;
  if (b.amount && amount === null) return { error: 'المبلغ غير صالح' };
  if (amount === null) db.prepare('DELETE FROM fin_budgets WHERE user_id = ? AND category = ?').run(userId, category);
  else db.prepare(`
    INSERT INTO fin_budgets (user_id, category, amount) VALUES (?, ?, ?)
    ON CONFLICT(user_id, category) DO UPDATE SET amount = excluded.amount
  `).run(userId, category, amount);
  return { category, amount };
}

function addGoal(userId, b) {
  const title = text(b.title, 120);
  const target = b.target ? toAmount(b.target) : null;
  if (!title || (b.target && target === null) || (b.target_date && !isDate(b.target_date))) return { error: 'بيانات غير صالحة' };
  const info = db.prepare('INSERT INTO fin_goals (user_id, title, target, target_date) VALUES (?, ?, ?, ?)').run(userId, title, target, b.target_date || null);
  return { id: Number(info.lastInsertRowid), title };
}

// إيداع بمبلغ موجب، وسحب بمبلغ سالب لا يتجاوز الرصيد، مثل صفحة الادخار.
function moveGoal(userId, b) {
  const found = pick(goalsFor(userId), { id: b.id, title: b.title }, 'هدف ادخار', (g) => g.title);
  if (found.error) return found;
  const goal = found.item;
  const raw = Number(b.amount);
  const date = b.date || localDate();
  if (!Number.isFinite(raw) || raw === 0 || !isDate(date)) return { error: 'بيانات غير صالحة' };
  if (raw < 0 && -raw > goal.saved + 0.001) return { error: `الرصيد ${goal.saved} فقط` };
  db.prepare('INSERT INTO fin_goal_moves (goal_id, amount, date) VALUES (?, ?, ?)').run(goal.id, Math.round(raw * 100) / 100, date);
  return { id: goal.id, title: goal.title, saved: Math.round((goal.saved + raw) * 100) / 100 };
}

const ACTIONS = {
  task_update: updateTask,
  task_archive: archiveTask,
  task_delete: deleteTask,
  transaction_update: updateTx,
  transaction_delete: deleteTx,
  plan_add: addPlanItem,
  plan_stop: stopPlan,
  plan_update: updatePlan,
  plan_delete: deletePlan,
  budget_set: setBudget,
  goal_add: addGoal,
  goal_move: moveGoal,
};

router.post('/webhook', (req, res) => {
  const { token, action } = req.body || {};
  if (!token) return res.status(400).json({ error: 'token required' });
  const user = db.prepare('SELECT id FROM users WHERE webhook_token = ?').get(token);
  if (!user) return res.status(401).json({ error: 'invalid token' });
  // البوت عدّل أو حذف مهمة: الجوال يحدّث رناته
  const run = ACTIONS[action];
  if (!run) return res.status(400).json({ error: 'action غير معروف' });
  return send(res, run(user.id, req.body));
});

export default router;
