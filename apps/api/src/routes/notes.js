// الملاحظات: من الموقع، ومن بوت الواتساب عبر توكن الويبهوك
import { Router } from 'express';
import db from '../models/db.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
const MAX_LENGTH = 5000;

const cleanContent = (v) => String(v || '').trim().slice(0, MAX_LENGTH);
const getNote = (id, userId) => db.prepare('SELECT * FROM notes WHERE id = ? AND user_id = ?').get(id, userId);

// قبل requireAuth: البوت يرسل التوكن نفسه الذي يستخدمه لإضافة المهام
router.post('/webhook', (req, res) => {
  const { token, action = 'add', id } = req.body || {};
  if (!token) return res.status(400).json({ error: 'token required' });
  const user = db.prepare('SELECT id FROM users WHERE webhook_token = ?').get(token);
  if (!user) return res.status(401).json({ error: 'invalid token' });

  if (action === 'add') {
    const content = cleanContent(req.body.content);
    if (!content) return res.status(400).json({ error: 'الملاحظة فارغة' });
    const info = db.prepare("INSERT INTO notes (user_id, content, source) VALUES (?, ?, 'whatsapp')").run(user.id, content);
    return res.status(201).json({ ok: true, noteId: Number(info.lastInsertRowid) });
  }
  if (action === 'delete') {
    const info = db.prepare('DELETE FROM notes WHERE id = ? AND user_id = ?').run(Number(id), user.id);
    if (!info.changes) return res.status(404).json({ error: 'غير موجود' });
    return res.json({ ok: true });
  }
  res.status(400).json({ error: 'action غير معروف' });
});

router.use(requireAuth);

router.get('/', (req, res) => {
  res.json(db.prepare('SELECT * FROM notes WHERE user_id = ? ORDER BY pinned DESC, created_at DESC, id DESC').all(req.user.id));
});

router.post('/', (req, res) => {
  const content = cleanContent(req.body?.content);
  if (!content) return res.status(400).json({ error: 'الملاحظة فارغة' });
  const info = db.prepare('INSERT INTO notes (user_id, content) VALUES (?, ?)').run(req.user.id, content);
  res.status(201).json(getNote(info.lastInsertRowid, req.user.id));
});

router.put('/:id', (req, res) => {
  const existing = getNote(Number(req.params.id), req.user.id);
  if (!existing) return res.status(404).json({ error: 'غير موجود' });
  const content = 'content' in (req.body || {}) ? cleanContent(req.body.content) : existing.content;
  if (!content) return res.status(400).json({ error: 'الملاحظة فارغة' });
  const pinned = 'pinned' in (req.body || {}) ? (req.body.pinned ? 1 : 0) : existing.pinned;
  db.prepare("UPDATE notes SET content = ?, pinned = ?, updated_at = datetime('now') WHERE id = ?").run(content, pinned, existing.id);
  res.json(getNote(existing.id, req.user.id));
});

router.delete('/:id', (req, res) => {
  const info = db.prepare('DELETE FROM notes WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user.id);
  if (!info.changes) return res.status(404).json({ error: 'غير موجود' });
  res.json({ ok: true });
});

export default router;
