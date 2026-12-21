// CRUD للمهام + تحليل الرسائل عبر Claude
import { Router } from 'express';
import db from '../models/db.js';
import { requireAuth } from '../middleware/auth.js';
import { aiLimit } from '../middleware/rateLimits.js';
import { analyzeMessage } from '../utils/claude.js';
import { localToUTC } from '../utils/time.js';

const router = Router();
const STATUSES = ['pending', 'in_progress', 'completed'];
const DUE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/;
const cleanDue = (value) => (typeof value === 'string' && DUE.test(value.trim()) ? value.trim() : null);

// وقت الرنة بالملي ثانية، أو null لو الموعد بدون ساعة (ما نرن على يوم كامل)
export function ringAt(due) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(due || '');
  return m ? localToUTC(+m[1], +m[2], +m[3], +m[4], +m[5]).getTime() : null;
}

// البوت يسجل مهمة جاهزة (هو اللي فهم الطلب)، بتوكن المستخدم بدل الدخول
router.post('/webhook', (req, res) => {
  const { token, title, description, due_date, priority, ring } = req.body || {};
  const user = token && db.prepare('SELECT id FROM users WHERE webhook_token = ?').get(String(token));
  if (!user) return res.status(401).json({ error: 'توكن غير صالح' });
  const name = String(title || '').trim().slice(0, 200);
  if (!name) return res.status(400).json({ error: 'العنوان مطلوب' });
  const due = cleanDue(due_date);
  const info = db.prepare(`
    INSERT INTO tasks (user_id, title, description, type, due_date, priority, status, source, ring)
    VALUES (?, ?, ?, 'project', ?, ?, 'pending', 'whatsapp', ?)
  `).run(user.id, name, description ? String(description).slice(0, 4000) : null, due,
    ['low', 'medium', 'high', 'urgent'].includes(priority) ? priority : 'medium', ring && ringAt(due) ? 1 : 0);
  res.status(201).json({ taskId: info.lastInsertRowid, ring: Boolean(ring && ringAt(due)) });
});

router.use(requireAuth);

// قراءة المهام — استثناء المؤرشفة افتراضياً، ?archived=true يجيب المؤرشفة فقط
router.get('/', (req, res) => {
  const archivedOnly = req.query.archived === 'true' || req.query.archived === '1';
  if (archivedOnly) {
    const rows = db.prepare(
      'SELECT * FROM tasks WHERE user_id = ? AND archived = 1 ORDER BY archived_at DESC'
    ).all(req.user.id);
    return res.json(rows);
  }
  const rows = db.prepare(
    'SELECT * FROM tasks WHERE user_id = ? AND COALESCE(archived, 0) = 0 ORDER BY position ASC, due_date IS NULL, due_date ASC, priority DESC'
  ).all(req.user.id);
  res.json(rows);
});

// أرشفة مهمة
router.patch('/:id/archive', (req, res) => {
  const id = Number(req.params.id);
  const info = db.prepare(
    "UPDATE tasks SET archived = 1, archived_at = datetime('now') WHERE id = ? AND user_id = ?"
  ).run(id, req.user.id);
  if (!info.changes) return res.status(404).json({ error: 'غير موجود' });
  res.json(db.prepare('SELECT * FROM tasks WHERE id = ?').get(id));
});

// استرجاع مهمة من الأرشيف
router.patch('/:id/unarchive', (req, res) => {
  const id = Number(req.params.id);
  const info = db.prepare(
    'UPDATE tasks SET archived = 0, archived_at = NULL WHERE id = ? AND user_id = ?'
  ).run(id, req.user.id);
  if (!info.changes) return res.status(404).json({ error: 'غير موجود' });
  res.json(db.prepare('SELECT * FROM tasks WHERE id = ?').get(id));
});

// إنشاء مهمة
router.post('/', (req, res) => {
  const { title, description, type, due_date, priority, location, chapters, estimated_hours, checklist, labels, ring } = req.body || {};
  if (!title) return res.status(400).json({ error: 'العنوان مطلوب' });
  const status = STATUSES.includes(req.body?.status) ? req.body.status : 'pending';
  // المهمة اللي تنضاف مكتملة تاخذ نقاطها، عشان التراجع عنها بعدين ما يسحب نقاط ما انمنحت
  const info = db.transaction(() => {
    const created = db.prepare(`
      INSERT INTO tasks (user_id, title, description, type, due_date, priority, location, chapters, estimated_hours, checklist, labels, status, ring, completed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${status === 'completed' ? "datetime('now')" : 'NULL'})
    `).run(
      req.user.id,
      title,
      description || null,
      type || 'academic',
      due_date || null,
      priority || 'medium',
      location || null,
      chapters || null,
      estimated_hours || null,
      checklist ? JSON.stringify(checklist) : null,
      labels ? JSON.stringify(labels) : null,
      status,
      ring ? 1 : 0
    );
    if (status === 'completed') db.prepare('UPDATE users SET points = points + 10 WHERE id = ?').run(req.user.id);
    return created;
  })();
  const row = db.prepare('SELECT * FROM tasks WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json(row);
});

// تحديث مهمة
router.put('/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?').get(id, req.user.id);
  if (!existing) return res.status(404).json({ error: 'غير موجود' });

  const fields = ['title','description','type','due_date','priority','status','location','chapters','estimated_hours','position','ring'];
  const jsonFields = ['checklist', 'labels'];
  const updates = [];
  const values = [];
  for (const f of fields) {
    if (f in (req.body || {})) {
      updates.push(`${f} = ?`);
      values.push(f === 'ring' ? (req.body[f] ? 1 : 0) : req.body[f]);
    }
  }
  for (const f of jsonFields) {
    if (f in (req.body || {})) {
      updates.push(`${f} = ?`);
      values.push(req.body[f] == null ? null : JSON.stringify(req.body[f]));
    }
  }
  // منح نقاط عند الإكمال أو سحبها عند التراجع
  let pointsDelta = 0;
  if (req.body?.status === 'completed' && existing.status !== 'completed') {
    updates.push("completed_at = datetime('now')");
    pointsDelta = 10;
  } else if ('status' in (req.body || {}) && req.body.status !== 'completed' && existing.status === 'completed') {
    updates.push('completed_at = NULL');
    pointsDelta = -10;
  }
  if (!updates.length) return res.json(existing);
  values.push(id, req.user.id);
  // النقاط تتغير بس لو التحديث نجح فعلاً، وكلهم بعملية وحدة
  // الشرط على الحالة القديمة يمنع طلبين متزامنين يمنحون النقاط مرتين
  const guard = pointsDelta ? (pointsDelta > 0 ? " AND status != 'completed'" : " AND status = 'completed'") : '';
  db.transaction(() => {
    const info = db.prepare(`UPDATE tasks SET ${updates.join(', ')} WHERE id = ? AND user_id = ?${guard}`).run(...values);
    if (!info.changes || !pointsDelta) return;
    if (pointsDelta > 0) db.prepare('UPDATE users SET points = points + 10 WHERE id = ?').run(req.user.id);
    else db.prepare('UPDATE users SET points = MAX(0, points - 10) WHERE id = ?').run(req.user.id);
  })();
  res.json(db.prepare('SELECT * FROM tasks WHERE id = ?').get(id));
});

// حذف مهمة
router.delete('/:id', (req, res) => {
  const info = db.prepare('DELETE FROM tasks WHERE id = ? AND user_id = ?').run(
    Number(req.params.id), req.user.id
  );
  if (!info.changes) return res.status(404).json({ error: 'غير موجود' });
  res.json({ ok: true });
});

// إعادة ترتيب دفعة واحدة (Trello drag)
router.post('/reorder', (req, res) => {
  const { updates } = req.body || {};
  if (!Array.isArray(updates)) return res.status(400).json({ error: 'updates مطلوب' });
  const stmt = db.prepare('UPDATE tasks SET status = ?, position = ? WHERE id = ? AND user_id = ?');
  const tx = db.transaction((rows) => {
    for (const r of rows) stmt.run(r.status, r.position, r.id, req.user.id);
  });
  tx(updates);
  res.json({ ok: true });
});

// تحليل رسالة بالذكاء الاصطناعي مع مراعاة المهام القائمة
router.post('/analyze-message', aiLimit, async (req, res) => {
  const { message } = req.body || {};
  if (!message) return res.status(400).json({ error: 'الرسالة مطلوبة' });
  try {
    // جمع المهام النشطة للمستخدم كـcontext لـClaude
    const existing = db.prepare(`
      SELECT title, due_date, priority, estimated_hours
      FROM tasks
      WHERE user_id = ? AND status != 'completed' AND COALESCE(archived, 0) = 0 AND due_date IS NOT NULL
      ORDER BY due_date ASC
      LIMIT 20
    `).all(req.user.id);

    const parsed = await analyzeMessage(message, existing);
    res.json(parsed);
  } catch (e) {
    console.error('analyze error:', e);
    res.status(500).json({ error: 'فشل تحليل الرسالة، جرّب مرة ثانية' });
  }
});

export default router;
