// وصف موعد المهمة بالكلام: متأخرة، اليوم، بكرة، اسم اليوم، أو التاريخ. والوقت فقط إذا حُدد فعلاً.
const DAY_MS = 24 * 60 * 60 * 1000;
// الموقع يحفظ 08:00 أو 00:00 لما يُذكر اليوم بدون ساعة.
const NO_TIME = ['00:00', '08:00'];
const WEEKDAY = new Intl.DateTimeFormat('ar-SA-u-ca-gregory', { weekday: 'long' });
const SHORT_DATE = new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'short' });

const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function timeLabel(time) {
  if (!time || NO_TIME.includes(time)) return '';
  const [h, m] = time.split(':').map(Number);
  return `${h % 12 || 12}${m ? `:${pad(m)}` : ''}${h < 12 ? 'ص' : 'م'}`;
}

export function splitDue(due) {
  if (!due) return null;
  const day = due.slice(0, 10);
  const time = due.length > 10 ? due.slice(11, 16) : '';
  return { day, time };
}

// الساعة الفعلية فقط (فاضية لو المهمة يوم بدون ساعة)
export function dueTime(due) {
  const time = splitDue(due)?.time || '';
  return NO_TIME.includes(time) ? '' : time;
}

// يركّب الموعد من يوم + ساعة اختيارية: 'YYYY-MM-DD' أو 'YYYY-MM-DDTHH:MM'، وبدون يوم = null
export function joinDue(day, time) {
  if (!day) return null;
  return time ? `${day}T${time}` : day;
}

// أوقات SQLite تجي UTC بدون Z ('YYYY-MM-DD HH:MM:SS')، فنعاملها كـ UTC
export function fromDb(stamp) {
  if (!stamp) return null;
  const iso = stamp.includes('T') ? stamp : stamp.replace(' ', 'T');
  const date = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) || iso.length <= 10 ? iso : `${iso}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

// يرجع { label, tone } حيث tone: late | today | soon | later
export function dueInfo(due, now = new Date()) {
  const parts = splitDue(due);
  if (!parts) return null;
  const [y, mo, d] = parts.day.split('-').map(Number);
  const date = new Date(y, mo - 1, d);
  if (Number.isNaN(date.getTime())) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((date - today) / DAY_MS);
  const time = timeLabel(parts.time);
  const at = time ? ` ${time}` : '';
  if (days < 0) return { label: days === -1 ? 'متأخرة من أمس' : `متأخرة ${-days} ${-days <= 10 ? 'أيام' : 'يوم'}`, tone: 'late' };
  if (days === 0) return { label: `اليوم${at}`, tone: 'today' };
  if (days === 1) return { label: `بكرة${at}`, tone: 'soon' };
  if (days < 7) return { label: `${WEEKDAY.format(date)}${at}`, tone: 'soon' };
  return { label: `${SHORT_DATE.format(date)}${at}`, tone: 'later' };
}

// مواعيد التأجيل السريع، مع إبقاء الساعة كما هي.
export function snoozeTo(due, choice, now = new Date()) {
  if (choice === 'none') return null;
  const parts = splitDue(due);
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(base.getTime() + (choice === 'week' ? 7 : 1) * DAY_MS);
  return parts?.time ? `${dayKey(target)}T${parts.time}` : dayKey(target);
}
