import { dayKey, hourIn } from './policy.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const SECTION_LIMIT = 5;
const TYPE_LABELS = { academic: 'جامعة', project: 'عمل', personal_dev: 'تطوير ذاتي' };
// The tasks site stores 08:00 when a message named a day but no hour.
const NO_TIME = ['00:00', '08:00'];

// Due dates are wall-clock text in the owner's zone, so plain text comparison orders them.
const dueStamp = ({ due_date: due }) => (due.length > 10 ? due.slice(0, 16).replace(' ', 'T') : `${due}T08:00`);

function localStamp(date, timeZone) {
  const time = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date);
  return `${dayKey(timeZone, date)}T${time}`;
}

function timeLabel(stamp) {
  const time = stamp.slice(11);
  if (NO_TIME.includes(time)) return '';
  const [hour, minute] = time.split(':').map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')}${hour < 12 ? 'ص' : 'م'}`;
}

const weekdayLabel = (stamp) =>
  new Intl.DateTimeFormat('ar-SA-u-ca-gregory', { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${stamp.slice(0, 10)}T12:00:00Z`));

function line(task, ...details) {
  const notes = [TYPE_LABELS[task.type], ...details].filter(Boolean).join('، ');
  return `- ${task.title}${notes ? ` (${notes})` : ''}`;
}

function section(title, lines) {
  if (lines.length === 0) return null;
  const shown = lines.slice(0, SECTION_LIMIT);
  if (lines.length > SECTION_LIMIT) shown.push(`و${lines.length - SECTION_LIMIT} غيرها`);
  return [`*${title} (${lines.length})*`, ...shown].join('\n');
}

function byDay(tasks, now, timeZone) {
  const today = dayKey(timeZone, now);
  const tomorrow = dayKey(timeZone, new Date(now.getTime() + DAY_MS));
  const weekEnd = dayKey(timeZone, new Date(now.getTime() + 7 * DAY_MS));
  const dated = tasks
    .filter((task) => task.due_date)
    .map((task) => ({ task, stamp: dueStamp(task), day: dueStamp(task).slice(0, 10) }))
    .sort((a, b) => a.stamp.localeCompare(b.stamp));
  return {
    today,
    overdue: dated.filter(({ day }) => day < today),
    dueToday: dated.filter(({ day }) => day === today),
    dueTomorrow: dated.filter(({ day }) => day === tomorrow),
    thisWeek: dated.filter(({ day }) => day > tomorrow && day <= weekEnd),
  };
}

function daysLate(day, today) {
  return Math.round((new Date(`${today}T12:00:00Z`) - new Date(`${day}T12:00:00Z`)) / DAY_MS);
}

const riyal = (n) => `${Number(n).toLocaleString('en-US')} ريال`;

function debtWhen(debt) {
  if (debt.late === null) return `من ${debt.age} يوم`;
  if (debt.late === -1) return 'موعدها بكرة';
  if (debt.late === 0) return 'موعدها اليوم';
  return `متأخرة ${debt.late} يوم`;
}

// What the tasks site says is due today: income dates, bills today or tomorrow, and debts to chase.
function moneyLines(due, today) {
  if (!due) return [];
  const left = (p) => (p.debt_id ? ` (باقي ${riyal(p.debt_remaining)})` : '');
  return [
    ...due.income.map((p) => (p.debt_id
      ? `- موعد ${p.title} لك اليوم: ${riyal(p.amount)}${left(p)}`
      : `- موعد دخل اليوم: ${p.title} ${riyal(p.amount)}`)),
    ...due.bills.map((p) => `- ${p.due === today ? 'التزام اليوم' : 'التزام بكرة'}: ${p.title} ${riyal(p.amount)}${left(p)}`),
    ...due.debts.map((d) => (d.direction === 'lent'
      ? `- ${d.person} عليه لك ${riyal(d.remaining)} (${debtWhen(d)})`
      : `- عليك لـ${d.person} ${riyal(d.remaining)} (${debtWhen(d)})`)),
    // إيجارات العقارات، موجودة بس في موقع المالية الجديد
    ...(due.rents || []).map((r) => {
      const who = `${r.unit} في ${r.property}${r.tenant ? ` (${r.tenant})` : ''}`;
      if (r.late_days > 0) return `- إيجار متأخر ${r.late_days} يوم: ${who} ${riyal(r.amount)}`;
      return `- إيجار ${r.in_days === 0 ? 'اليوم' : 'بكرة'}: ${who} ${riyal(r.amount)}`;
    }),
  ];
}

// Null when nothing is due, so an empty day sends nothing.
export function buildSummary(tasks, now, timeZone, due = null) {
  const { today, overdue, dueToday, dueTomorrow, thisWeek } = byDay(tasks, now, timeZone);
  const sections = [
    section('متأخرة', overdue.map(({ task, day }) => line(task, `قبل ${daysLate(day, today)} يوم`))),
    section('اليوم', dueToday.map(({ task, stamp }) => line(task, timeLabel(stamp)))),
    section('بكرة', dueTomorrow.map(({ task, stamp }) => line(task, timeLabel(stamp)))),
    section('هذا الأسبوع', thisWeek.map(({ task, stamp }) => line(task, weekdayLabel(stamp), timeLabel(stamp)))),
    section('المالية', moneyLines(due, today)),
  ].filter(Boolean);
  return sections.length ? ['صباح الخير، هذا يومك:', ...sections].join('\n\n') : null;
}

// One message a morning, plus one alert for anything due within a day that the morning
// did not already mention, such as a task added in the afternoon.
export function createReminders({ config, store, listTasks = null, finance = null, log = null, send, isConnected, features = null }) {
  const { timeZone } = config;
  let running = false;

  // Without the tasks database the summary carries only money.
  const openTasks = async () => (listTasks ? await listTasks() : []).filter((task) => task.due_date);

  // A finance outage must not cost the task summary, so it only drops the money section.
  async function moneyDue(now) {
    if (!finance) return null;
    try {
      return await finance.due(dayKey(timeZone, now));
    } catch (err) {
      log?.system('finance_error', err.message);
      return null;
    }
  }

  async function sendSummary(now) {
    const tasks = await openTasks();
    const summary = buildSummary(tasks, now, timeZone, await moneyDue(now));
    if (summary) await send(summary);
    return { tasks, sent: Boolean(summary) };
  }

  function markMentioned(tasks, now) {
    const { dueToday, dueTomorrow } = byDay(tasks, now, timeZone);
    for (const { task, stamp } of [...dueToday, ...dueTomorrow]) store.markReminded(task.id, stamp);
  }

  async function morning(now) {
    const { tasks } = await sendSummary(now);
    store.setSummaryDay(dayKey(timeZone, now));
    markMentioned(tasks, now);
  }

  async function alerts(now) {
    const nowStamp = localStamp(now, timeZone);
    const dayAhead = localStamp(new Date(now.getTime() + DAY_MS), timeZone);
    const today = dayKey(timeZone, now);
    const soon = (await openTasks())
      .map((task) => ({ task, stamp: dueStamp(task) }))
      .filter(({ task, stamp }) => stamp > nowStamp && stamp <= dayAhead && !store.wasReminded(task.id, stamp));
    if (soon.length === 0) return;

    const lines = soon.map(({ task, stamp }) => line(task, stamp.startsWith(today) ? 'اليوم' : 'بكرة', timeLabel(stamp)));
    await send(['تذكير بموعد قريب:', ...lines].join('\n'));
    for (const { task, stamp } of soon) store.markReminded(task.id, stamp);
  }

  async function tick(now = new Date()) {
    if (running || store.isPaused() || !isConnected()) return;
    const hour = hourIn(timeZone, now);
    if (hour < config.reminderStartHour || hour >= config.reminderEndHour) return;

    running = true;
    try {
      const { morningSummary = true, dueAlerts = true } = features?.get() ?? {};
      if (morningSummary && store.summaryDay() !== dayKey(timeZone, now)) await morning(now);
      else if (dueAlerts) await alerts(now);
    } finally {
      running = false;
    }
  }

  return { tick, sendSummary };
}
