// نقطة دخول الخادم
import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import './models/db.js';

import authRoutes from './routes/auth.js';
import taskRoutes from './routes/tasks.js';
import calendarRoutes from './routes/calendar.js';
import financeRoutes from './routes/finance.js';
import notesRoutes from './routes/notes.js';
import controlRoutes from './routes/control.js';
import botRoutes from './routes/bot.js';
import { webhookLimit } from './middleware/rateLimits.js';

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error('JWT_SECRET ناقص أو قصير (أقل من 32 حرف). أوقفت التشغيل.');
  process.exit(1);
}

const app = express();
app.set('trust proxy', 1);
// API فقط، فما نحتاج CSP
app.use(helmet({ contentSecurityPolicy: false }));
// بدون CORS_ORIGIN ما نسمح لأي موقع ثاني (الواجهة على نفس العنوان أو عبر بروكسي Vite)
app.use(cors({ origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : false }));
app.use(express.json({ limit: '2mb' }));

// سطر لكل طلب وقت التطوير، عشان نشوف هل الجوال وصل للخادم
if (process.env.NODE_ENV !== 'production') {
  app.use((req, res, next) => {
    res.on('finish', () => console.log(`${new Date().toISOString().slice(11, 19)} ${req.ip} ${req.method} ${req.originalUrl.split('?')[0]} ${res.statusCode}`));
    next();
  });
}

app.get('/api/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

// ويب هوك البوت: توكن واحد يقدر يعدّل كل شي، فنحدّ عدد الطلبات
app.use(['/api/tasks/webhook', '/api/notes/webhook', '/api/finance/webhook', '/api/control/webhook'], webhookLimit);

app.use('/api/auth', authRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/calendar', calendarRoutes);
app.use('/api/finance', financeRoutes);
app.use('/api/notes', notesRoutes);
app.use('/api/control', controlRoutes);
app.use('/api/bot', botRoutes);

// معالج أخطاء عام
app.use((err, req, res, _next) => {
  console.error('server error:', err);
  res.status(500).json({ error: 'خطأ بالخادم' });
});

const PORT = process.env.PORT || 5055;
// على السيرفر HOST=127.0.0.1 عشان الخادم ما ينفتح للنت إلا من nginx
const HOST = process.env.HOST || '0.0.0.0';
app.listen(PORT, HOST, () => {
  console.log(`🚀 الخادم جاهز على http://${HOST}:${PORT}`);
});
