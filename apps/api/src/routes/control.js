// تحكم بوت الواتساب في المهام والمالية، بنفس توكن المهام.
// كل عنصر يُحدد برقمه أو بوصفه (عنوان، مبلغ، تاريخ)، فالبوت لا يحتاج أرقاماً مخفية.
import { Router } from 'express';
import db from '../models/db.js';
import {
  goalsFor, stopPlanItem, updateTransaction, addPlanItem as addPlan, updatePlanItem, setBudget as saveBudget,
  addGoal as saveGoal, moveGoal as saveGoalMove,
} from '../utils/finance.js';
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
  const hasAmount = ref.amount !== undefined && ref.amount !== null && ref.amount !== '';
  if (hasAmount) items = items.filter((r) => Number(r.amount) === Number(ref.amount));
  if (ref.date) items = items.filter((r) => r.date === ref.date);
  if (ref.latest && items.length > 1) items = [items.slice().sort((a, b) => b.id - a.id)[0]];
  if (!ref.id && !ref.title && !hasAmount && !ref.date && !ref.latest) return { error: `حدد ${label} بالعنوان أو الرقم`, status: 400 };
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
  let points = 0;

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
      points = 10;
    } else if (c.status !== 'completed' && t.status === 'completed') {
      updates.push('completed_at = NULL');
      points = -10;
    }
  }
  if (!updates.length) return { error: 'ما في تعديل' };
  // النقاط والتعديل مع بعض: لو فشل واحد ما يتسجل الثاني
  db.transaction(() => {
    db.prepare(`UPDATE tasks SET ${updates.join(', ')} WHERE id = ? AND user_id = ?`).run(...values, t.id, userId);
    if (points) db.prepare('UPDATE users SET points = MAX(0, points + ?) WHERE id = ?').run(points, userId);
  })();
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
  return updateTransaction(found.item, b.changes || {});
}

function deleteTx(userId, b) {
  const found = findTx(userId, b);
  if (found.error) return found;
  db.prepare('DELETE FROM fin_transactions WHERE id = ? AND user_id = ?').run(found.item.id, userId);
  return { id: found.item.id, title: describeTx(found.item) };
}

function addPlanItem(userId, b) {
  let goalId = null;
  if (b.kind === 'saving' && b.goal) {
    const goal = pick(goalsFor(userId), { title: b.goal }, 'هدف', (g) => g.title);
    if (goal.error) return goal;
    goalId = goal.item.id;
  }
  return addPlan(userId, { ...b, goal: undefined, goal_id: goalId });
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
  // البوت يغيّر المبلغ والعنوان واليوم والتاريخ ونقل الدخل للشهر الجاي، مو نوع البند ولا هدفه
  const changes = Object.fromEntries(Object.entries(b.changes || {}).filter(([k]) => k !== 'kind' && k !== 'goal_id'));
  return updatePlanItem(userId, found.item, changes);
}

// يحذف البند من الخطة نهائياً، من كل الشهور. العمليات المسجلة منه تبقى كما هي.
function deletePlan(userId, b) {
  const rows = db.prepare('SELECT * FROM fin_recurring WHERE user_id = ? ORDER BY id DESC').all(userId);
  const found = pick(rows, b, 'بند في الخطة', (r) => `${r.title} ${r.amount} ريال`);
  if (found.error) return found;
  db.prepare('DELETE FROM fin_recurring WHERE id = ? AND user_id = ?').run(found.item.id, userId);
  return { id: found.item.id, title: found.item.title };
}

const setBudget = (userId, b) => saveBudget(userId, b.category, b.amount);

const addGoal = (userId, b) => saveGoal(userId, b);

// إيداع بمبلغ موجب، وسحب بمبلغ سالب لا يتجاوز الرصيد، مثل صفحة الادخار.
function moveGoal(userId, b) {
  const found = pick(goalsFor(userId), { id: b.id, title: b.title }, 'هدف ادخار', (g) => g.title);
  if (found.error) return found;
  return saveGoalMove(found.item, b.amount, b.date || localDate());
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
  const run = ACTIONS[action];
  if (!run) return res.status(400).json({ error: 'action غير معروف' });
  return send(res, run(user.id, req.body));
});

export default router;
