import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// BOT_HOME: where this instance keeps its session, data, logs, persona and notes. The website's
// bot manager runs one instance per user, each with its own BOT_HOME and its settings in the
// environment, so it never reads the shared .env.
export const HOME = process.env.BOT_HOME ? resolve(process.env.BOT_HOME) : ROOT;
if (!process.env.BOT_HOME) dotenv.config({ path: join(ROOT, '.env'), quiet: true });

function intEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} يجب أن يكون رقماً صحيحاً`);
  }
  return value;
}

export function loadConfig() {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  const ownerNumber = (process.env.OWNER_NUMBER ?? '').replace(/\D/g, '');
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY غير موجود في .env');
  if (!ownerNumber) throw new Error('OWNER_NUMBER غير موجود في .env');

  const quietStartHour = intEnv('QUIET_START_HOUR', 0);
  const quietEndHour = intEnv('QUIET_END_HOUR', 8);
  if (quietStartHour > 23 || quietEndHour > 23) {
    throw new Error('ساعات الهدوء يجب أن تكون بين 0 و 23');
  }

  return {
    apiKey,
    ownerNumber,
    // "self": the bot runs on the owner's only number, and they talk to Claude in their own
    // "message yourself" chat instead of from a second number.
    adminNumber: process.env.ADMIN_NUMBER === 'self' ? ownerNumber : (process.env.ADMIN_NUMBER ?? '').replace(/\D/g, ''),
    // How Claude names the owner, and one line about them for its prompt.
    ownerName: process.env.OWNER_NAME || 'صاحب الرقم',
    ownerAbout: process.env.OWNER_ABOUT || '',
    // Standing rules for Claude that only this owner needs, such as how to count their money.
    // Optional: see owner-notes.example.md.
    ownerNotesPath: join(HOME, 'owner-notes.md'),
    // "on" where the tasks site has the real-estate section (rents, units, tenants).
    realEstate: process.env.REAL_ESTATE === 'on',
    tasksApiUrl: process.env.TASKS_API_URL || 'http://127.0.0.1:5055',
    tasksWebhookToken: process.env.TASKS_WEBHOOK_TOKEN || '',
    // Optional read-only access to the tasks site's SQLite database, for task lists, notes and
    // reminders. Both must be set; without them nothing opens a database.
    tasksDbPath: process.env.TASKS_DB_PATH || '',
    tasksUserId: intEnv('TASKS_USER_ID', null),
    taskBatchMs: 30 * 1000,
    reminderStartHour: intEnv('REMINDER_HOUR', 8),
    reminderEndHour: 22,
    reminderCheckMs: 60 * 1000,
    model: process.env.MODEL || 'claude-opus-5-5',
    effort: process.env.EFFORT || 'low',
    brainModel: process.env.BRAIN_MODEL || 'claude-opus-5-5',
    brainEffort: process.env.BRAIN_EFFORT || 'medium',
    timeZone: process.env.TIMEZONE || 'Asia/Riyadh',
    quietStartHour,
    quietEndHour,
    chromePath: process.env.CHROME_PATH || undefined,
    // "off" keeps the task, note and money tools away even when a webhook token is set.
    tasksSite: process.env.TASKS_SITE !== 'off',
    // "admin" sends handoff notices to ADMIN_NUMBER instead of the bot number's own chat.
    handoffToAdmin: process.env.HANDOFF_TO === 'admin',
    // Groups whose members may use the work tools (task proposals, copy-ready text). Others leave them to the owner.
    workGroups: (process.env.WORK_GROUPS ?? '').split(',').map((id) => id.trim()).filter(Boolean),
    // "off" turns voice notes back into unsupported messages.
    voiceModel: process.env.VOICE_MODEL || 'onnx-community/whisper-small',
    voiceTimeoutMs: 3 * 60 * 1000,
    maxVoiceSeconds: 5 * 60,

    batchWindowMs: intEnv('BATCH_WINDOW_SECONDS', 60) * 1000,
    maxBatchWaitMs: 5 * 60 * 1000,
    minDelayMs: intEnv('REPLY_MIN_SECONDS', 25) * 1000,
    maxDelayMs: intEnv('REPLY_MAX_SECONDS', 120) * 1000,
    resumeWindowMs: 30 * 60 * 1000,
    typingCharsPerSecond: 15,
    maxTypingMs: 25 * 1000,

    maxPerHour: 12,
    maxPerDay: 60,
    maxPerNumberPerDay: 8,
    groupBatchMs: 3 * 1000,
    maxGroupPerHour: 30,
    conversationMs: 15 * 60 * 1000,
    attachmentTtlMs: 30 * 60 * 1000,
    takeoverMs: 6 * 60 * 60 * 1000,
    historyLimit: 20,
    claudeHistoryLimit: 100,
    maxNotes: 50,
    retryDelaysMs: [60 * 1000, 5 * 60 * 1000, 15 * 60 * 1000],
  };
}
