// مولّد iCalendar (ICS) — متوافق مع iPhone وGoogle وOutlook
// يعامل تواريخ المهام بالتوقيت المحلي (TZ_NAME، الافتراضي Asia/Riyadh)
import { TZ, localToUTC, shiftDate } from './time.js';

const PRODID = '-//TMS//NONSGML Tasks//AR';

function escapeText(t) {
  return String(t ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function foldLine(line) {
  if (line.length <= 75) return line;
  const parts = [];
  let i = 0;
  while (i < line.length) {
    parts.push((i === 0 ? '' : ' ') + line.slice(i, i + 73));
    i += 73;
  }
  return parts.join('\r\n');
}

const stamp = (d) => d.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';

// "2026-04-26T08:00:00" (يُعامَل كتوقيت محلي) → "20260426T050000Z" UTC
function toUTCStamp(localStr) {
  const m = String(localStr).match(/(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return null;
  const [, Y, Mo, D, H, Mi] = m.map(Number);
  const d = localToUTC(Y, Mo, D, H, Mi);
  if (isNaN(d)) return null;
  return stamp(d);
}

// "2026-04-26" بدون وقت → حدث طول اليوم
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

function nowStamp() {
  return stamp(new Date());
}

const PRIORITY_MAP = { urgent: 1, high: 3, medium: 5, low: 7 };

function timing(due) {
  const day = String(due).trim();
  if (DATE_ONLY.test(day) && !Number.isNaN(Date.parse(`${day}T00:00:00Z`))) {
    return [`DTSTART;VALUE=DATE:${day.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${shiftDate(day, 1).replace(/-/g, '')}`];
  }
  return null;
}

function event(task, hostUrl) {
  let dates = timing(task.due_date);
  if (!dates) {
    const start = toUTCStamp(task.due_date);
    if (!start) return null;
    // حساب نهاية الحدث: estimated_hours أو ساعة واحدة افتراضية
    const durHours = Math.max(0.25, Math.min(12, Number(task.estimated_hours) || 1));
    const m = task.due_date.match(/(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
    const [, Y, Mo, D, H, Mi] = m.map(Number);
    dates = [`DTSTART:${start}`, `DTEND:${stamp(localToUTC(Y, Mo, D, H, Mi + durHours * 60))}`];
  }

  const desc = [
    task.description,
    task.chapters ? `الفصول: ${task.chapters}` : null,
    task.location ? `المكان: ${task.location}` : null,
    task.priority ? `الأولوية: ${task.priority}` : null,
    `\n${hostUrl}/tasks`
  ].filter(Boolean).join('\n');

  const lines = [
    'BEGIN:VEVENT',
    `UID:task-${task.id}@${new URL(hostUrl).host}`,
    `DTSTAMP:${nowStamp()}`,
    ...dates,
    `SUMMARY:${escapeText(task.title)}`,
    desc ? `DESCRIPTION:${escapeText(desc)}` : null,
    task.location ? `LOCATION:${escapeText(task.location)}` : null,
    `PRIORITY:${PRIORITY_MAP[task.priority] || 5}`,
    `CATEGORIES:${task.type || 'academic'}`,
    `STATUS:${task.status === 'completed' ? 'CANCELLED' : 'CONFIRMED'}`,
    `URL:${hostUrl}/academic`,
    // تنبيه قبل الموعد بيوم وقبله بساعة للأولوية العالية.
    // كل سطر لحاله عشان الطي (folding) ما يقسم END:VALARM
    ...((task.priority === 'high' || task.priority === 'urgent') ? [
      'BEGIN:VALARM',
      'TRIGGER:-P1D',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeText('تذكير: ' + task.title + ' غداً')}`,
      'END:VALARM',
      'BEGIN:VALARM',
      'TRIGGER:-PT1H',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeText('تذكير: ' + task.title + ' خلال ساعة')}`,
      'END:VALARM'
    ] : []),
    'END:VEVENT'
  ].filter(Boolean);

  return lines.map(foldLine).join('\r\n');
}

export function buildICS(tasks, { hostUrl = 'http://localhost', name = 'مهامي' } = {}) {
  const events = tasks
    .filter((t) => t.due_date)
    .map((t) => event(t, hostUrl))
    .filter(Boolean);

  const header = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${PRODID}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(name)}`,
    `X-WR-TIMEZONE:${TZ}`,
    `X-PUBLISHED-TTL:PT5M`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT5M'
  ].map(foldLine).join('\r\n');

  return [header, ...events, 'END:VCALENDAR'].join('\r\n') + '\r\n';
}
