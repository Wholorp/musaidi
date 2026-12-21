// صفحة البوت: حالة بوت الواتساب والتحكم فيه، كل مستخدم مع بوته.
// يكلم البوت عبر منفذه المحلي (unix socket) بسطر JSON، فلا يمر شيء عبر الإنترنت.
import { Router } from 'express';
import net from 'node:net';
import { requireAuth } from '../middleware/auth.js';
import { findUser } from '../utils/profile.js';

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
