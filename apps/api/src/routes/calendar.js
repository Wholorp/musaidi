// مسارات الكالندر - ICS feed عام + إدارة التوكن
import { Router } from 'express';
import crypto from 'crypto';
import db from '../models/db.js';
import { requireAuth } from '../middleware/auth.js';
import { buildICS } from '../utils/ics.js';

const router = Router();

// ═══ Public ICS feed (بدون JWT - يتحقق بـtoken في الـpath) ═══
router.get('/ics/:token', (req, res) => {
  const token = String(req.params.token || '').replace(/\.ics$/, '');
  if (!token) return res.status(400).send('token required');

  const user = db.prepare('SELECT id, username FROM users WHERE calendar_token = ?').get(token);
  if (!user) return res.status(404).send('not found');

  const tasks = db.prepare(`
    SELECT id, title, description, type, due_date, priority, status, location, chapters, estimated_hours
    FROM tasks WHERE user_id = ? AND due_date IS NOT NULL AND COALESCE(archived, 0) = 0
    ORDER BY due_date ASC
  `).all(user.id);

  const proto = req.headers['x-forwarded-proto'] || (req.secure ? 'https' : 'http');
  const host = req.headers.host;
  const hostUrl = `${proto}://${host}`;

  const ics = buildICS(tasks, { hostUrl, name: `مهامي - ${user.username}` });

  res.set({
    'Content-Type': 'text/calendar; charset=utf-8',
    // اسم ASCII ثابت؛ اسم المستخدم ممكن يكون عربي ويكسر الهيدر
    'Content-Disposition': `inline; filename="tasks.ics"; filename*=UTF-8''${encodeURIComponent(`tms-${user.username}.ics`)}`,
    // لا cache — iPhone يستلم أحدث نسخة عند كل جلب
    'Cache-Control': 'private, no-cache, no-store, must-revalidate',
    'Pragma': 'no-cache',
    'CDN-Cache-Control': 'no-store'
  });
  res.send(ics);
});

// ═══ Authed ═══
router.use(requireAuth);

router.get('/info', (req, res) => {
  const u = db.prepare('SELECT calendar_token FROM users WHERE id = ?').get(req.user.id);
  const proto = req.headers['x-forwarded-proto'] || (req.secure ? 'https' : 'http');
  const host = req.headers.host;
  res.json({
    token: u?.calendar_token || null,
    httpsUrl: u?.calendar_token ? `${proto}://${host}/api/calendar/ics/${u.calendar_token}.ics` : null,
    webcalUrl: u?.calendar_token ? `webcal://${host}/api/calendar/ics/${u.calendar_token}.ics` : null
  });
});

router.post('/regenerate', (req, res) => {
  const token = crypto.randomBytes(24).toString('hex');
  db.prepare('UPDATE users SET calendar_token = ? WHERE id = ?').run(token, req.user.id);
  res.json({ token });
});

router.post('/revoke', (req, res) => {
  db.prepare('UPDATE users SET calendar_token = NULL WHERE id = ?').run(req.user.id);
  res.json({ ok: true });
});

export default router;
