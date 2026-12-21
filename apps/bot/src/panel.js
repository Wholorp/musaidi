import { existsSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { toInternationalNumber } from './policy.js';
import { readPersona } from './persona.js';

const ACTIVITY_LIMIT = 40;
const MAX_PERSONA = 20_000;
const QUIET_EVENTS = new Set(['loading', 'authenticated', 'start']);

// The newest log lines, as objects, from today's file and the one before it.
function recentActivity(logDir) {
  if (!existsSync(logDir)) return [];
  const files = readdirSync(logDir).filter((name) => /^\d{4}-\d{2}-\d{2}\.log$/.test(name)).sort().slice(-2);
  const lines = files.flatMap((name) => readFileSync(join(logDir, name), 'utf8').split('\n').filter(Boolean));
  const entries = [];
  for (const line of lines.reverse()) {
    const [at, who, a = '', b = '', c = ''] = line.split('\t');
    if (who === 'system') {
      if (QUIET_EVENTS.has(a)) continue;
      entries.push({ at, kind: 'system', event: a, detail: b });
    } else {
      entries.push({ at, kind: 'message', number: who, incoming: a === '-' ? '' : a, reply: b === '-' ? '' : b, reason: c });
    }
    if (entries.length >= ACTIVITY_LIMIT) break;
  }
  return entries;
}

// JSON requests on the control socket, for the bot page on the tasks site.
export function createPanel({ config, features = null, store, isConnected, command, logDir, personaPath, pairing = () => ({ code: null, at: null }) }) {
  function status() {
    const stats = store.stats();
    const persona = readPersona(personaPath);
    return {
      paused: store.isPaused(),
      connected: isConnected(),
      today: { replies: stats.today, maxPerDay: config.maxPerDay, lastHour: stats.lastHour, maxPerHour: config.maxPerHour, people: stats.people, handoffs: stats.handoffs },
      takeovers: store.takeoverCount(),
      ignored: store.ignoredList(),
      watched: store.taskPeopleList(),
      groups: store.groupCount(),
      persona: { empty: persona.isEmpty, neutralReplies: persona.neutralReplies.length },
    };
  }

  async function handle(request) {
    switch (request?.op) {
      // صفحة التفعيل في الموقع: هل انربط الواتساب، وإلا وش رمز الربط الحالي
      case 'pairing':
        return { ok: true, connected: isConnected(), ...pairing() };
      case 'status':
        return { ok: true, status: status() };
      case 'activity':
        return { ok: true, activity: recentActivity(logDir) };
      case 'pause':
        return { ok: true, message: await command('ايقاف') };
      case 'resume':
        return { ok: true, message: await command('تشغيل') };
      case 'summary':
        return { ok: true, message: await command('تذكير') };
      case 'ignore':
      case 'unignore': {
        const number = toInternationalNumber(String(request.number ?? ''));
        if (!number) return { ok: false, error: 'رقم غير صالح' };
        if (request.op === 'ignore') await command(`تجاهل ${number}`);
        else store.unignore(number);
        return { ok: true, ignored: store.ignoredList() };
      }
      case 'persona_get':
        return { ok: true, text: existsSync(personaPath) ? readFileSync(personaPath, 'utf8') : '' };
      case 'persona_set': {
        const text = String(request.text ?? '');
        if (text.length > MAX_PERSONA) return { ok: false, error: 'النص طويل جداً' };
        // persona.md is read on every reply, so writing it whole and in one rename is enough.
        writeFileSync(`${personaPath}.tmp`, text.endsWith('\n') ? text : `${text}\n`);
        renameSync(`${personaPath}.tmp`, personaPath);
        const persona = readPersona(personaPath);
        return { ok: true, empty: persona.isEmpty, neutralReplies: persona.neutralReplies.length };
      }
      case 'features_get':
        if (!features) return { ok: false, error: 'الإعدادات غير متاحة' };
        return { ok: true, features: features.get() };
      case 'features_set':
        if (!features) return { ok: false, error: 'الإعدادات غير متاحة' };
        return { ok: true, features: features.set(request.features ?? {}) };
      default:
        return { ok: false, error: 'طلب غير معروف' };
    }
  }

  return { handle };
}
