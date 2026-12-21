// صفحة البوت: حالة بوت الواتساب والتحكم فيه، كل مستخدم مع بوته.
// يكلم البوت عبر منفذه المحلي (unix socket) بسطر JSON، فلا يمر شيء عبر الإنترنت.
import { Router } from 'express';
import net from 'node:net';
import { requireAuth } from '../middleware/auth.js';
import { findUser, normalizePhone } from '../utils/profile.js';
import db from '../models/db.js';
import { encrypt } from '../utils/secrets.js';
import { botPid, hostingFor, startBot, stopBot, unlinkBot, userBotKey } from '../utils/botManager.js';

const router = Router();

function ask(socketPath, request) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(socketPath);
    let data = '';
    socket.setEncoding('utf8');
    socket.setTimeout(20_000, () => socket.destroy(new Error('timeout')));
    socket.on('connect', () => socket.write(`${JSON.stringify(request)}\n`));
    socket.on('data', (chunk) => { data += chunk; });
    socket.on('end', () => {
      try { resolve(JSON.parse(data)); } catch { reject(new Error('رد غير مفهوم من البوت')); }
    });
    socket.on('error', reject);
  });
}

const relay = (request) => async (req, res) => {
  try {
    const reply = await ask(req.botSocket, typeof request === 'function' ? request(req) : request);
    if (!reply.ok) return res.status(400).json({ error: reply.error || 'رفض البوت الطلب' });
    res.json(reply);
  } catch (err) {
    const down = ['ENOENT', 'ECONNREFUSED'].includes(err.code);
    res.status(503).json({ error: down ? 'البوت غير شغال الآن' : 'تعذر الوصول للبوت' });
  }
};

router.use(requireAuth);

/* ── التفعيل من الموقع: المفتاح، الرقم، التشغيل، ورمز الربط ── */

// يتأكد من المفتاح عند Anthropic قبل ما ينحفظ. يرجع true أو رسالة الخطأ.
async function checkKey(key) {
  try {
    const res = await fetch('https://api.anthropic.com/v1/models?limit=1', {
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) return true;
    return res.status === 401 || res.status === 403 ? 'Anthropic رفض المفتاح' : `Anthropic رد بخطأ ${res.status}`;
  } catch {
    return 'ما قدرنا نوصل لـ Anthropic نتأكد من المفتاح';
  }
}

async function setupState(user) {
  const hosting = hostingFor(user);
  const key = userBotKey(user);
  const running = Boolean(botPid(user.id));
  let pairing = null;
  if (running && user.bot_socket) pairing = await ask(user.bot_socket, { op: 'pairing' }).catch(() => null);
  return {
    hosting: hosting.allowed, hostingReason: hosting.reason || null,
    hasKey: Boolean(key), keyHint: key ? key.slice(-4) : null,
    phone: user.bot_phone || '', enabled: Boolean(user.bot_enabled), running,
    // البوت يحتاج ثواني يشغّل متصفحه قبل ما يرد على المنفذ
    starting: running && !pairing,
    connected: Boolean(pairing?.connected), code: pairing?.code || null, codeAt: pairing?.at || null,
  };
}

const withUser = (handler) => async (req, res) => {
  const user = findUser(req.user.id);
  if (!user) return res.status(401).json({ error: 'الحساب غير موجود' });
  try { await handler(req, res, user); } catch (err) { console.error('bot setup:', err); res.status(500).json({ error: 'خطأ بالخادم' }); }
};
const needHosting = (res, user) => {
  if (hostingFor(user).allowed) return false;
  res.status(403).json({ error: 'تشغيل البوتات مقفل على هالخادم', code: 'hosting_off' });
  return true;
};

router.get('/setup', withUser(async (req, res, user) => res.json(await setupState(user))));

router.put('/setup/key', withUser(async (req, res, user) => {
  if (needHosting(res, user)) return;
  const key = String(req.body?.key || '').trim();
  if (!/^sk-ant-[A-Za-z0-9_-]{20,}$/.test(key)) return res.status(400).json({ error: 'المفتاح لازم يبدأ بـ sk-ant-' });
  const ok = await checkKey(key);
  if (ok !== true) return res.status(400).json({ error: ok });
  db.prepare('UPDATE users SET bot_key_enc = ? WHERE id = ?').run(encrypt(key), user.id);
  // البوت الشغال ياخذ المفتاح الجديد بعد إعادة تشغيل
  if (botPid(user.id)) { await stopBot(user.id, { disable: false }); startBot(findUser(user.id)); }
  res.json(await setupState(findUser(user.id)));
}));

router.delete('/setup/key', withUser(async (req, res, user) => {
  await stopBot(user.id);
  db.prepare('UPDATE users SET bot_key_enc = NULL WHERE id = ?').run(user.id);
  res.json(await setupState(findUser(user.id)));
}));

router.put('/setup/phone', withUser(async (req, res, user) => {
  if (needHosting(res, user)) return;
  const phone = normalizePhone(req.body?.phone);
  if (!phone) return res.status(400).json({ error: 'الرقم غير صحيح' });
  if (phone !== user.bot_phone && botPid(user.id)) await unlinkBot(user.id);
  db.prepare('UPDATE users SET bot_phone = ? WHERE id = ?').run(phone, user.id);
  res.json(await setupState(findUser(user.id)));
}));

router.post('/setup/start', withUser(async (req, res, user) => {
  if (needHosting(res, user)) return;
  const result = startBot(user);
  if (result.error) return res.status(result.status).json({ error: result.error });
  res.json(await setupState(findUser(user.id)));
}));

router.post('/setup/stop', withUser(async (req, res, user) => {
  await stopBot(user.id);
  res.json(await setupState(findUser(user.id)));
}));

router.post('/setup/unlink', withUser(async (req, res, user) => {
  await unlinkBot(user.id);
  res.json(await setupState(findUser(user.id)));
}));

// كل مستخدم له بوته: مسار منفذه في bot_socket، يربطه مدير الخادم بـ scripts/link-bot.js
router.use((req, res, next) => {
  const user = findUser(req.user.id);
  req.botSocket = user?.bot_socket || null;
  if (!req.botSocket) return res.status(409).json({ error: 'البوت ما انربط بعد', code: 'not_linked' });
  next();
});

router.get('/status', relay({ op: 'status' }));
router.get('/activity', relay({ op: 'activity' }));
router.post('/pause', relay({ op: 'pause' }));
router.post('/resume', relay({ op: 'resume' }));
router.post('/summary', relay({ op: 'summary' }));
router.post('/ignore', relay((req) => ({ op: 'ignore', number: req.body?.number })));
router.delete('/ignore/:number', relay((req) => ({ op: 'unignore', number: req.params.number })));
router.get('/persona', relay({ op: 'persona_get' }));
router.put('/persona', relay((req) => ({ op: 'persona_set', text: req.body?.text })));
router.get('/features', relay({ op: 'features_get' }));
router.put('/features', relay((req) => ({ op: 'features_set', features: req.body?.features })));

export default router;
