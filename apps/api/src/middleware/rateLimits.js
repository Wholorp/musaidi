// حدود للمسارات اللي تستدعي Claude، لأن كل طلب عليها يكلّف فلوس
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';

const HOUR = 60 * 60 * 1000;

// 30 تحليل بالساعة لكل مستخدم (أو لكل عنوان لو ما فيه مستخدم)
export const aiLimit = rateLimit({
  windowMs: HOUR,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => (req.user?.id ? `u${req.user.id}` : ipKeyGenerator(req.ip)),
  message: { error: 'وصلت الحد من التحليلات. جرّب بعد ساعة' }
});

// ويب هوك البوت بدون JWT، فنحده بالتوكن، وإذا ما فيه توكن بالعنوان
export const webhookLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => (req.body?.token ? `t${String(req.body.token).slice(0, 128)}` : ipKeyGenerator(req.ip)),
  message: { error: 'طلبات كثيرة. جرّب بعد شوي' }
});
