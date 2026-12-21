import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildSummary, createReminders } from '../src/reminders.js';
import { createStore } from '../src/store.js';

const ZONE = 'Asia/Riyadh';
// Sunday 1 November 2026, 09:00 in Riyadh.
const MORNING = new Date('2026-11-01T06:00:00Z');
const AFTERNOON = new Date('2026-11-01T12:00:00Z');
const task = (id, title, due, type = 'academic') => ({ id, title, type, due_date: due });

function harness(tasks, overrides = {}) {
  const config = { timeZone: ZONE, reminderStartHour: 8, reminderEndHour: 22, historyLimit: 20, claudeHistoryLimit: 100, maxNotes: 3 };
  const h = { tasks, sent: [], connected: true, failSends: 0 };
  h.store = createStore(overrides.dir ?? mkdtempSync(join(tmpdir(), 'rem-')), config);
  h.reminders = createReminders({
    config,
    store: h.store,
    listTasks: overrides.noTasks ? null : () => h.tasks,
    finance: overrides.finance ?? null,
    log: { system: (...args) => (h.logged ??= []).push(args) },
    isConnected: () => h.connected,
    send: async (text) => {
      if (h.failSends > 0) {
        h.failSends -= 1;
        throw new Error('send failed');
      }
      h.sent.push(text);
    },
  });
  return h;
}

test('the summary groups tasks by day and hides unset times', () => {
  const summary = buildSummary([
    task(1, 'واجب', '2026-10-29T08:00:00'),
    task(2, 'اجتماع', '2026-11-01T16:30:00', 'project'),
    task(3, 'كويز', '2026-11-02T08:00:00'),
    task(4, 'عرض', '2026-11-05', 'project'),
    task(5, 'بعيدة', '2026-12-08T10:00:00'),
    { id: 6, title: 'بدون موعد', type: 'project', due_date: null },
  ], MORNING, ZONE);

  assert.match(summary, /\*متأخرة \(1\)\*\n- واجب \(جامعة، قبل 3 يوم\)/);
  assert.match(summary, /\*اليوم \(1\)\*\n- اجتماع \(عمل، 4:30م\)/);
  assert.match(summary, /\*بكرة \(1\)\*\n- كويز \(جامعة\)/);
  assert.match(summary, /\*هذا الأسبوع \(1\)\*\n- عرض \(عمل، الخميس\)/);
  assert.doesNotMatch(summary, /بعيدة|بدون موعد/);
});

test('a long overdue pile is cut short', () => {
  const late = Array.from({ length: 8 }, (_, i) => task(i, `قديمة ${i}`, '2026-10-01T08:00:00'));
  const summary = buildSummary(late, MORNING, ZONE);
  assert.match(summary, /\*متأخرة \(8\)\*/);
  assert.match(summary, /و3 غيرها/);
  assert.doesNotMatch(summary, /قديمة 5/);
});

test('a week with nothing due sends nothing', () => {
  assert.equal(buildSummary([task(1, 'بعيدة', '2026-12-08T10:00:00')], MORNING, ZONE), null);
});

const moneyDue = {
  income: [{ title: 'الراتب', amount: 9000, due: '2026-11-01' }],
  bills: [{ title: 'الإيجار', amount: 2500, due: '2026-11-02' }],
  debts: [
    { person: 'محمد', direction: 'lent', remaining: 500, late: 0, age: 10 },
    { person: 'فهد', direction: 'lent', remaining: 1200, late: 7, age: 20 },
    { person: 'خالد', direction: 'borrowed', remaining: 300, late: null, age: 30 },
  ],
};

test('the summary adds income dates, bills and debts to chase', () => {
  const summary = buildSummary([], MORNING, ZONE, moneyDue);
  assert.match(summary, /\*المالية \(5\)\*/);
  assert.match(summary, /- موعد دخل اليوم: الراتب 9,000 ريال/);
  assert.match(summary, /- التزام بكرة: الإيجار 2,500 ريال/);
  assert.match(summary, /- محمد عليه لك 500 ريال \(موعدها اليوم\)/);
  assert.match(summary, /- فهد عليه لك 1,200 ريال \(متأخرة 7 يوم\)/);
  assert.match(summary, /- عليك لـخالد 300 ريال \(من 30 يوم\)/);
});

test('installments show what is left on the debt', () => {
  const summary = buildSummary([], MORNING, ZONE, {
    income: [{ title: 'سداد سعد', amount: 300, due: '2026-11-01', debt_id: 2, debt_remaining: 600 }],
    bills: [{ title: 'قسط الوالد', amount: 500, due: '2026-11-02', debt_id: 1, debt_remaining: 1000 }],
    debts: [],
  });
  assert.match(summary, /- موعد سداد سعد لك اليوم: 300 ريال \(باقي 600 ريال\)/);
  assert.match(summary, /- التزام بكرة: قسط الوالد 500 ريال \(باقي 1,000 ريال\)/);
});

test('the morning asks the site for today in Riyadh, and a finance outage keeps the task summary', async () => {
  const asked = [];
  const h = harness([], { finance: { due: async (today) => { asked.push(today); return moneyDue; } } });
  await h.reminders.tick(MORNING);
  assert.deepEqual(asked, ['2026-11-01']);
  assert.match(h.sent[0], /الراتب/);

  const down = harness([task(1, 'اجتماع', '2026-11-01T16:00:00')], { finance: { due: async () => { throw new Error('finance api 502'); } } });
  await down.reminders.tick(MORNING);
  assert.match(down.sent[0], /اجتماع/);
  assert.doesNotMatch(down.sent[0], /المالية/);
  assert.equal(down.logged[0][0], 'finance_error');
});

test('without the tasks database the morning still brings the money, and alerts stay quiet', async () => {
  const h = harness(null, { noTasks: true, finance: { due: async () => moneyDue } });
  await h.reminders.tick(MORNING);
  assert.equal(h.sent.length, 1);
  assert.match(h.sent[0], /\*المالية \(5\)\*/);
  await h.reminders.tick(AFTERNOON);
  assert.equal(h.sent.length, 1);
});

test('the morning summary goes out once a day', async () => {
  const h = harness([task(1, 'اجتماع', '2026-11-01T16:00:00')]);
  await h.reminders.tick(MORNING);
  await h.reminders.tick(new Date(MORNING.getTime() + 60_000));
  assert.equal(h.sent.length, 1);
  assert.match(h.sent[0], /صباح الخير/);
});

test('the summary survives a restart without repeating', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rem-'));
  const first = harness([task(1, 'اجتماع', '2026-11-01T16:00:00')], { dir });
  await first.reminders.tick(MORNING);
  const second = harness(first.tasks, { dir });
  await second.reminders.tick(new Date(MORNING.getTime() + 60_000));
  assert.equal(second.sent.length, 0);
});

test('nothing is sent at night, while paused or while disconnected', async () => {
  const h = harness([task(1, 'اجتماع', '2026-11-01T16:00:00')]);
  await h.reminders.tick(new Date('2026-10-31T23:00:00Z'));
  await h.reminders.tick(new Date('2026-11-01T20:00:00Z'));
  h.connected = false;
  await h.reminders.tick(MORNING);
  h.connected = true;
  h.store.setPaused(true);
  await h.reminders.tick(MORNING);
  assert.equal(h.sent.length, 0);
});

test('the morning catches up if the bot was down at the hour', async () => {
  const h = harness([task(1, 'اجتماع', '2026-11-01T18:00:00')]);
  await h.reminders.tick(AFTERNOON);
  assert.equal(h.sent.length, 1);
  assert.match(h.sent[0], /صباح الخير/);
});

test('a failed send is tried again on the next tick', async () => {
  const h = harness([task(1, 'اجتماع', '2026-11-01T16:00:00')]);
  h.failSends = 1;
  await assert.rejects(h.reminders.tick(MORNING));
  await h.reminders.tick(new Date(MORNING.getTime() + 60_000));
  assert.equal(h.sent.length, 1);
});

test('a task the morning mentioned gets no second alert', async () => {
  const h = harness([task(1, 'اجتماع', '2026-11-02T10:00:00')]);
  await h.reminders.tick(MORNING);
  await h.reminders.tick(AFTERNOON);
  assert.equal(h.sent.length, 1);
});

test('a task added later that is due within a day gets one alert', async () => {
  const h = harness([]);
  await h.reminders.tick(MORNING);
  assert.equal(h.sent.length, 0);

  h.tasks = [task(2, 'مكالمة', '2026-11-02T09:00:00', 'project')];
  await h.reminders.tick(AFTERNOON);
  await h.reminders.tick(new Date(AFTERNOON.getTime() + 60_000));
  assert.equal(h.sent.length, 1);
  assert.match(h.sent[0], /مكالمة \(عمل، بكرة، 9:00ص\)/);
});

test('moving a task to a new time earns a new alert', async () => {
  const h = harness([]);
  await h.reminders.tick(MORNING);
  h.tasks = [task(2, 'مكالمة', '2026-11-01T20:00:00')];
  await h.reminders.tick(AFTERNOON);
  h.tasks = [task(2, 'مكالمة', '2026-11-01T21:00:00')];
  await h.reminders.tick(new Date(AFTERNOON.getTime() + 60_000));
  assert.equal(h.sent.length, 2);
});

test('sendSummary reports an empty week without sending', async () => {
  const h = harness([]);
  assert.deepEqual((await h.reminders.sendSummary(MORNING)).sent, false);
  assert.equal(h.sent.length, 0);
});

test('rents from the real-estate section show today, tomorrow and late ones', () => {
  const summary = buildSummary([], MORNING, ZONE, {
    income: [], bills: [], debts: [],
    rents: [
      { property: 'عمارة النخيل', unit: 'شقة 1', tenant: 'محمد', amount: 15000, late_days: 0, in_days: 0 },
      { property: 'عمارة النخيل', unit: 'محل 2', tenant: null, amount: 2500, late_days: 0, in_days: 1 },
      { property: 'عمارة الورود', unit: 'شقة 4', tenant: 'سعد', amount: 9000, late_days: 7, in_days: null },
    ],
  });
  assert.match(summary, /- إيجار اليوم: شقة 1 في عمارة النخيل \(محمد\) 15,000 ريال/);
  assert.match(summary, /- إيجار بكرة: محل 2 في عمارة النخيل 2,500 ريال/);
  assert.match(summary, /- إيجار متأخر 7 يوم: شقة 4 في عمارة الورود \(سعد\) 9,000 ريال/);
});
