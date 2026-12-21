// يشغّل بوت واتساب لكل مستخدم من الموقع بدل الترمنال: كل بوت عملية مستقلة في مجلده
// (BOTS_DIR/u<id>)، وإعداداته تنمرر له في البيئة. العمليات تكمل لو انعاد تشغيل الخادم،
// والخادم يرجّع اللي طاحت أول ما يقوم.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import db from '../models/db.js';
import { decrypt } from './secrets.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ENTRY = resolve(process.env.BOT_ENTRY || join(HERE, '../../../bot/src/index.js'));
const BOTS_DIR = resolve(process.env.BOTS_DIR || 'data/bots');
const MAX = Number(process.env.BOTS_MAX || 3);

// BOT_HOSTING=on يسمح للمستخدمين يشغّلون بوتات على هالخادم. كل بوت متصفح كامل (300 ميجا وأكثر)،
// فالافتراضي مقفل، وBOT_ALLOWED_EMAILS يحصرها على إيميلات محددة.
export function hostingFor(user) {
  if (process.env.BOT_HOSTING !== 'on') return { allowed: false, reason: 'off' };
  const list = (process.env.BOT_ALLOWED_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
  if (list.length && !list.includes(String(user.email || '').toLowerCase())) return { allowed: false, reason: 'not_allowed' };
  return { allowed: true };
}

export const botDir = (userId) => join(BOTS_DIR, `u${userId}`);
const pidFile = (userId) => join(botDir(userId), 'bot.pid');

function alive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch (err) { return err.code === 'EPERM'; }
}

export function botPid(userId) {
  const file = pidFile(userId);
  const pid = existsSync(file) ? Number(readFileSync(file, 'utf8')) : 0;
  return alive(pid) ? pid : null;
}

const runningCount = () => db.prepare('SELECT id FROM users WHERE bot_enabled = 1').all().filter((u) => botPid(u.id)).length;

export function userBotKey(user) {
  return user?.bot_key_enc ? decrypt(user.bot_key_enc) : null;
}

// يرجع { pid } أو { error, status }
export function startBot(user) {
  if (botPid(user.id)) return { pid: botPid(user.id) };
  const apiKey = userBotKey(user);
  if (!apiKey) return { error: 'حط مفتاح Claude أول', status: 400 };
  if (!user.bot_phone) return { error: 'حط رقم البوت أول', status: 400 };
  if (!existsSync(ENTRY)) return { error: 'ملفات البوت مو موجودة على الخادم', status: 500 };
  if (runningCount() >= MAX) return { error: 'وصل الخادم الحد من البوتات الشغالة', status: 409 };

  const home = botDir(user.id);
  mkdirSync(join(home, 'data'), { recursive: true });
  const token = user.webhook_token || randomBytes(24).toString('hex');
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    NODE_ENV: 'production',
    BOT_HOME: home,
    ANTHROPIC_API_KEY: apiKey,
    OWNER_NUMBER: user.bot_phone,
    PAIR_PHONE: user.bot_phone,
    // رقمه الشخصي يكلم منه كلود. لو ما عنده، يكلمه من محادثة «أنا» في رقم البوت نفسه
    ADMIN_NUMBER: user.phone && user.phone !== user.bot_phone ? user.phone : 'self',
    OWNER_NAME: user.full_name || '',
    OWNER_ABOUT: user.about || '',
    TASKS_API_URL: process.env.BOT_TASKS_API_URL || `http://127.0.0.1:${process.env.PORT || 5055}`,
    TASKS_WEBHOOK_TOKEN: token,
    REAL_ESTATE: 'on',
    TIMEZONE: process.env.TZ_NAME || 'Asia/Riyadh',
    // تفريغ الفويس يحتاج 1.3 جيجا لكل بوت، فيتفعّل بس لو الخادم سمح
    VOICE_MODEL: process.env.BOT_VOICE_MODEL || 'off',
    ...(process.env.CHROME_PATH && { CHROME_PATH: process.env.CHROME_PATH }),
  };
  const out = openSync(join(home, 'process.log'), 'a');
  const child = spawn(process.execPath, [ENTRY], { cwd: dirname(dirname(ENTRY)), env, detached: true, stdio: ['ignore', out, out] });
  child.unref();
  writeFileSync(pidFile(user.id), String(child.pid));
  db.prepare('UPDATE users SET bot_enabled = 1, bot_socket = ?, webhook_token = ? WHERE id = ?')
    .run(join(home, 'data', 'bot.sock'), token, user.id);
  return { pid: child.pid };
}

export async function stopBot(userId, { disable = true } = {}) {
  const pid = botPid(userId);
  if (disable) db.prepare('UPDATE users SET bot_enabled = 0 WHERE id = ?').run(userId);
  if (!pid) return;
  // البوت يقفل متصفحه بنفسه لما يوصله SIGTERM
  try { process.kill(pid, 'SIGTERM'); } catch { /* طافي أصلاً */ }
  for (let i = 0; i < 30 && alive(pid); i += 1) await new Promise((r) => setTimeout(r, 500));
  if (alive(pid)) { try { process.kill(-pid, 'SIGKILL'); } catch { try { process.kill(pid, 'SIGKILL'); } catch { /* */ } } }
  rmSync(pidFile(userId), { force: true });
}

// يفك ربط الواتساب: يوقف البوت ويمسح جلسته، فيحتاج رمز ربط جديد. بياناته وشخصيته تبقى.
export async function unlinkBot(userId) {
  await stopBot(userId);
  rmSync(join(botDir(userId), '.wwebjs_auth'), { recursive: true, force: true });
  rmSync(join(botDir(userId), '.wwebjs_cache'), { recursive: true, force: true });
}

// أول ما يقوم الخادم: يرجّع البوتات المفعّلة اللي طاحت
export function resumeBots() {
  if (process.env.BOT_HOSTING !== 'on') return;
  for (const user of db.prepare('SELECT * FROM users WHERE bot_enabled = 1').all()) {
    if (!botPid(user.id) && hostingFor(user).allowed) {
      const result = startBot(user);
      if (result.error) console.error(`bot u${user.id}:`, result.error);
    }
  }
}
