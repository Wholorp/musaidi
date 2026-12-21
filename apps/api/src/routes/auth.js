// التسجيل والدخول وملف المستخدم
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { rateLimit } from 'express-rate-limit';
import db from '../models/db.js';
import { requireAuth } from '../middleware/auth.js';
import { findUser, publicUser, validateProfile } from '../utils/profile.js';

const router = Router();

// 20 محاولة فاشلة كل 15 دقيقة لكل عنوان، عشان ما أحد يجرب كلمات مرور.
// الناجحة ما تنحسب، لأن شبكات الجوال (CGNAT) يتشارك فيها ناس كثير نفس العنوان
const guard = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'محاولات كثيرة. جرّب بعد ربع ساعة' }
});

const sign = (user) => jwt.sign({ id: user.id, username: user.username }, process.env.JWT_SECRET, { expiresIn: '30d' });
const normalizeEmail = (email) => String(email || '').trim().toLowerCase();
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// اسم مستخدم فريد من أول جزء في الإيميل، لأن الاسم الحقيقي ينسأل في الترحيب
function uniqueUsername(email) {
  const base = email.split('@')[0].replace(/[^\p{L}\p{N}._-]/gu, '').slice(0, 24) || 'user';
  const taken = db.prepare('SELECT 1 FROM users WHERE username = ?');
  if (!taken.get(base)) return base;
  for (let i = 2; i < 1000; i++) if (!taken.get(`${base}${i}`)) return `${base}${i}`;
  return `${base}${Date.now()}`;
}

router.post('/register', guard, async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const password = String(req.body?.password || '');
  if (!EMAIL.test(email)) return res.status(400).json({ error: 'اكتب إيميل صحيح' });
  if (password.length < 8) return res.status(400).json({ error: 'كلمة المرور لازم 8 أحرف أو أكثر' });
  if (db.prepare('SELECT 1 FROM users WHERE lower(email) = ?').get(email)) {
    return res.status(409).json({ error: 'هذا الإيميل مسجل. سجّل دخول بدلاً من ذلك' });
  }
  try {
    const hash = await bcrypt.hash(password, 10);
    const info = db.prepare('INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)')
      .run(uniqueUsername(email), email, hash);
    const user = findUser(info.lastInsertRowid);
    res.json({ token: sign(user), user: publicUser(user) });
  } catch (err) {
    console.error('register:', err.message);
    res.status(500).json({ error: 'صار خطأ، جرّب مرة ثانية' });
  }
});

router.post('/login', guard, async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const password = String(req.body?.password || '');
  if (!email || !password) return res.status(400).json({ error: 'اكتب الإيميل وكلمة المرور' });
  const user = db.prepare('SELECT * FROM users WHERE lower(email) = ?').get(email);
  const ok = user && await bcrypt.compare(password, user.password_hash);
  if (!ok) return res.status(401).json({ error: 'الإيميل أو كلمة المرور غلط' });
  res.json({ token: sign(user), user: publicUser(user) });
});

router.get('/me', requireAuth, (req, res) => {
  const user = findUser(req.user.id);
  if (!user) return res.status(401).json({ error: 'الحساب غير موجود' });
  res.json({ user: publicUser(user) });
});

// يحفظ جزء من الملف أو كله. finish: true ينهي الترحيب
router.put('/profile', requireAuth, (req, res) => {
  const { values, error } = validateProfile(req.body);
  if (error) return res.status(400).json({ error });
  const current = findUser(req.user.id);
  if (!current) return res.status(401).json({ error: 'الحساب غير موجود' });
  if (req.body?.finish) {
    if (!(values.full_name || current.full_name)) return res.status(400).json({ error: 'اكتب اسمك' });
    values.onboarded_at = current.onboarded_at || new Date().toISOString();
  }
  const keys = Object.keys(values);
  if (keys.length) {
    db.prepare(`UPDATE users SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
      .run(...keys.map((k) => values[k]), req.user.id);
  }
  res.json({ user: publicUser(findUser(req.user.id)) });
});

router.put('/password', requireAuth, guard, async (req, res) => {
  const { current, next } = req.body || {};
  const user = findUser(req.user.id);
  if (!user || !(await bcrypt.compare(String(current || ''), user.password_hash))) {
    return res.status(400).json({ error: 'كلمة المرور الحالية غلط' });
  }
  if (String(next || '').length < 8) return res.status(400).json({ error: 'الجديدة لازم 8 أحرف أو أكثر' });
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await bcrypt.hash(String(next), 10), user.id);
  res.json({ ok: true });
});

export default router;
