// Contracts between the WhatsApp bot and the API: token in the JSON body, one route per area.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { db, loadApp, newUser, addGoal } from './helpers.js';

const app = await loadApp();
const { localMonth } = await import('../src/utils/time.js');
const { previousMonth } = await import('../src/utils/finance.js');

const hook = (path, body) => request(app).post(path).send(body);
const fin = (user, body) => hook('/api/finance/webhook', { token: user.webhookToken, ...body });
const ctl = (user, body) => hook('/api/control/webhook', { token: user.webhookToken, ...body });

describe('token handling on every webhook', () => {
  test('missing token: 400 token required on every webhook', async () => {
    for (const path of ['/api/tasks/webhook', '/api/notes/webhook', '/api/finance/webhook', '/api/control/webhook']) {
      const res = await hook(path, { action: 'status' });
      assert.equal(res.status, 400, path);
      assert.deepEqual(res.body, { error: 'token required' });
    }
  });

  test('unknown token is 401 everywhere', async () => {
    for (const path of ['/api/tasks/webhook', '/api/notes/webhook', '/api/finance/webhook', '/api/control/webhook']) {
      const res = await hook(path, { token: 'wh_does_not_exist', title: 'x', action: 'status', content: 'x' });
      assert.equal(res.status, 401, path);
      assert.equal(typeof res.body.error, 'string');
    }
  });

  test('unknown action is 400', async () => {
    const u = newUser();
    assert.deepEqual((await fin(u, { action: 'explode' })).body, { error: 'action غير معروف' });
    assert.equal((await fin(u, {})).status, 400);
    assert.equal((await ctl(u, { action: 'explode' })).status, 400);
    assert.equal((await hook('/api/notes/webhook', { token: u.webhookToken, action: 'explode' })).status, 400);
  });
});

describe('POST /api/tasks/webhook', () => {
  test('creates a whatsapp task; invalid priority and due date are cleaned', async () => {
    const u = newUser();
    const a = await hook('/api/tasks/webhook', { token: u.webhookToken, title: '  اجتماع  ', due_date: '2025-03-10T09:30', priority: 'high', description: 'وصف' });
    assert.equal(a.status, 201);
    assert.deepEqual(a.body, { taskId: a.body.taskId });
    const t = db.prepare('SELECT * FROM tasks WHERE id = ?').get(a.body.taskId);
    assert.deepEqual([t.title, t.type, t.status, t.source, t.priority, t.due_date, t.description], ['اجتماع', 'project', 'pending', 'whatsapp', 'high', '2025-03-10T09:30', 'وصف']);

    const b = await hook('/api/tasks/webhook', { token: u.webhookToken, title: 'يوم كامل', due_date: '2025-03-10', priority: 'mega' });
    const tb = db.prepare('SELECT * FROM tasks WHERE id = ?').get(b.body.taskId);
    assert.deepEqual([tb.due_date, tb.priority], ['2025-03-10', 'medium']);

    const c = await hook('/api/tasks/webhook', { token: u.webhookToken, title: 'تاريخ غلط', due_date: 'tomorrow' });
    assert.equal(db.prepare('SELECT due_date FROM tasks WHERE id = ?').get(c.body.taskId).due_date, null);
  });

  test('title is required', async () => {
    const u = newUser();
    const res = await hook('/api/tasks/webhook', { token: u.webhookToken, title: '   ' });
    assert.equal(res.status, 400);
  });
});

describe('POST /api/notes/webhook', () => {
  test('add (default action), empty content, delete, delete missing', async () => {
    const u = newUser();
    const add = await hook('/api/notes/webhook', { token: u.webhookToken, content: '  اشتر حليب  ' });
    assert.equal(add.status, 201);
    assert.deepEqual(add.body, { ok: true, noteId: add.body.noteId });
    const row = db.prepare('SELECT * FROM notes WHERE id = ?').get(add.body.noteId);
    assert.deepEqual([row.content, row.source, row.user_id], ['اشتر حليب', 'whatsapp', u.id]);
    assert.equal((await hook('/api/notes/webhook', { token: u.webhookToken, action: 'add', content: '' })).status, 400);
    const del = await hook('/api/notes/webhook', { token: u.webhookToken, action: 'delete', id: add.body.noteId });
    assert.deepEqual([del.status, del.body], [200, { ok: true }]);
    assert.equal((await hook('/api/notes/webhook', { token: u.webhookToken, action: 'delete', id: add.body.noteId })).status, 404);
  });
});

describe('POST /api/finance/webhook', () => {
  test('transaction', async () => {
    const u = newUser();
    const ok = await fin(u, { action: 'transaction', kind: 'expense', amount: 25, title: 'غداء', date: '2025-03-01' });
    assert.equal(ok.status, 201);
    assert.deepEqual(ok.body, { id: ok.body.id, account: null });
    assert.equal(db.prepare('SELECT source FROM fin_transactions WHERE id = ?').get(ok.body.id).source, 'whatsapp');
    assert.equal((await fin(u, { action: 'transaction', kind: 'expense', amount: 0, date: '2025-03-01' })).status, 400);
  });

  test('account_add, accounts, account_balance, transfer', async () => {
    const u = newUser();
    const a = await fin(u, { action: 'account_add', name: 'الراجحي', balance: 1000, last4: '1234' });
    assert.equal(a.status, 201);
    assert.deepEqual(a.body, { id: a.body.id, name: 'الراجحي' });
    await fin(u, { action: 'account_add', name: 'محفظة', type: 'cash', balance: 50 });
    await fin(u, { action: 'account_add', name: 'توفير', type: 'savings', balance: 9000 });

    const list = await fin(u, { action: 'accounts' });
    assert.equal(list.status, 200);
    assert.equal(list.body.available, 1050, 'savings accounts are not available money');
    assert.deepEqual(list.body.accounts[0], { id: a.body.id, name: 'الراجحي', type: 'bank', last4: '1234', balance: 1000, is_default: true });

    const bal = await fin(u, { action: 'account_balance', account: '1234', balance: 800 });
    assert.deepEqual(bal.body, { id: a.body.id, name: 'الراجحي', balance: 800, change: -200 });
    assert.equal((await fin(u, { action: 'account_balance', account: 'مجهول', balance: 1 })).status, 400);

    const tr = await fin(u, { action: 'transfer', from: 'الراجحي', to: 'محفظة', amount: 100, date: '2025-03-01' });
    assert.equal(tr.status, 201);
    assert.deepEqual(tr.body, { id: tr.body.id, from: 'الراجحي', to: 'محفظة', amount: 100 });
    assert.equal((await fin(u, { action: 'transfer', from: 'الراجحي', to: 'الراجحي', amount: 1 })).status, 400);
    const after = (await fin(u, { action: 'accounts' })).body.accounts.map((x) => [x.name, x.balance]);
    assert.deepEqual(after, [['الراجحي', 700], ['محفظة', 150], ['توفير', 9000]]);
  });

  test('forecast: months clamped to 1..12, default 6', async () => {
    const u = newUser();
    const f = await fin(u, { action: 'forecast' });
    assert.equal(f.status, 200);
    assert.deepEqual(Object.keys(f.body).sort(), ['debts', 'months', 'start_balance']);
    assert.equal(f.body.months.length, 6);
    assert.equal(f.body.months[0].month, localMonth());
    assert.equal((await fin(u, { action: 'forecast', months: 50 })).body.months.length, 12);
    assert.equal((await fin(u, { action: 'forecast', months: -3 })).body.months.length, 1);
  });

  test('debt, debt_payment, plan_done', async () => {
    const u = newUser();
    const d = await fin(u, { action: 'debt', person: 'فهد', direction: 'lent', amount: 300, date: '2025-01-01' });
    assert.equal(d.status, 201);
    assert.deepEqual(d.body, { id: d.body.id });
    assert.equal(db.prepare('SELECT source FROM fin_debts WHERE id = ?').get(d.body.id).source, 'whatsapp');
    assert.equal((await fin(u, { action: 'debt', person: '', direction: 'lent', amount: 1, date: '2025-01-01' })).status, 400);

    const p = await fin(u, { action: 'debt_payment', id: d.body.id, amount: 100, date: '2025-02-01' });
    assert.deepEqual([p.status, p.body], [200, { ok: true, remaining: 200 }]);
    assert.equal((await fin(u, { action: 'debt_payment', id: 99999, amount: 1, date: '2025-02-01' })).status, 404);

    const goal = addGoal(u.id);
    db.prepare("INSERT INTO fin_recurring (user_id, kind, title, amount, day, goal_id, start_month) VALUES (?, 'saving', 'ادخار', 500, 1, ?, '2025-01')").run(u.id, goal);
    const item = db.prepare('SELECT id FROM fin_recurring WHERE user_id = ?').get(u.id).id;
    const done = await fin(u, { action: 'plan_done', id: item, month: '2025-03', date: '2025-03-01' });
    assert.deepEqual([done.status, done.body], [200, { ok: true }]);
    assert.equal((await fin(u, { action: 'plan_done', id: item, month: '2025-03', date: '2025-03-01' })).status, 409);
  });

  test('status: month required; response shape', async () => {
    const u = newUser();
    assert.equal((await fin(u, { action: 'status', month: 'march' })).status, 400);
    db.prepare("INSERT INTO fin_recurring (user_id, kind, title, amount, day, start_month, next_month) VALUES (?, 'income', 'مكافأة', 1000, 27, '2025-01', 1)").run(u.id);
    await fin(u, { action: 'transaction', kind: 'expense', amount: 25, title: 'غداء', category: 'أكل', date: '2025-03-01' });
    const s = await fin(u, { action: 'status', month: '2025-03' });
    assert.equal(s.status, 200);
    assert.deepEqual(Object.keys(s.body).sort(), ['accounts', 'budget', 'categories', 'debts', 'goals', 'month', 'plan', 'realestate', 'recent', 'totals']);
    assert.equal(s.body.realestate, null, 'null when the user has no properties');
    assert.deepEqual(s.body.plan[0], { id: s.body.plan[0].id, kind: 'income', title: 'مكافأة', amount: 1000, due: '2025-03-27', done: false, goal: null, debt_id: null, debt_remaining: null, counts_next_month: true });
    assert.deepEqual(s.body.recent, [{ id: s.body.recent[0].id, kind: 'expense', title: 'غداء', amount: 25, category: 'أكل', date: '2025-03-01' }]);
    assert.equal(s.body.budget.income.total, 1000, 'February\'s bonus counts in March');
    assert.deepEqual(s.body.accounts, { available: null, list: [] });

    await fin(u, { action: 're_unit', property: 'برج', label: 'A', rent: 100, period_months: 1, contract_start: '2025-01-01', past_paid: false });
    const withRe = (await fin(u, { action: 'status', month: '2025-03' })).body.realestate;
    assert.deepEqual(Object.keys(withRe).sort(), ['overdue', 'totals', 'upcoming']);
  });

  test('realestate, re_property, re_unit, re_pay, re_delete', async () => {
    const u = newUser();
    const created = await fin(u, { action: 're_property', name: 'عمارة الريم', city: 'جدة' });
    assert.deepEqual([created.status, Object.keys(created.body)], [201, ['id']]);
    const dup = await fin(u, { action: 're_property', name: 'عمارة الريم' });
    assert.equal(dup.status, 409);
    const upd = await fin(u, { action: 're_property', id: created.body.id, city: 'مكة' });
    assert.deepEqual([upd.status, upd.body], [200, { ok: true }]);

    const unit = await fin(u, { action: 're_unit', property: 'عمارة الريم', label: 'شقة 1', rent: 1500, period_months: 1, contract_start: '2025-01-05', past_paid: false });
    assert.deepEqual([unit.status, unit.body], [201, { id: unit.body.id, property: 'عمارة الريم' }]);
    const unitUpd = await fin(u, { action: 're_unit', id: unit.body.id, tenant_name: 'سعيد' });
    assert.deepEqual([unitUpd.status, unitUpd.body], [200, { ok: true }]);
    assert.equal((await fin(u, { action: 're_unit', label: 'بدون عقار' })).status, 400);

    const pay = await fin(u, { action: 're_pay', unit_id: unit.body.id, due_date: '2025-02-05', date: '2025-02-06' });
    assert.deepEqual([pay.status, pay.body], [201, { ok: true, due_date: '2025-02-05' }]);
    assert.equal((await fin(u, { action: 're_pay', unit_id: unit.body.id, due_date: '2025-02-05' })).status, 409);

    const ov = await fin(u, { action: 'realestate' });
    assert.equal(ov.status, 200);
    assert.equal(ov.body.properties[0].city, 'مكة');
    assert.equal(ov.body.properties[0].units[0].tenant, 'سعيد');

    const payment = db.prepare('SELECT id FROM re_payments WHERE unit_id = ?').get(unit.body.id).id;
    assert.deepEqual((await fin(u, { action: 're_delete', kind: 'payment', id: payment })).body, { ok: true });
    assert.deepEqual((await fin(u, { action: 're_delete', kind: 'unit', id: unit.body.id })).body, { ok: true });
    assert.deepEqual((await fin(u, { action: 're_delete', kind: 'property', id: created.body.id })).body, { ok: true });
    assert.equal((await fin(u, { action: 're_delete', kind: 'property', id: created.body.id })).status, 404);
    assert.equal((await fin(u, { action: 're_delete', kind: 'nope', id: 1 })).status, 400);
  });

  test('due: today required, returns the four reminder lists', async () => {
    const u = newUser();
    assert.equal((await fin(u, { action: 'due' })).status, 400);
    db.prepare("INSERT INTO fin_recurring (user_id, kind, title, amount, day, start_month) VALUES (?, 'expense', 'كهرباء', 300, 16, '2025-01')").run(u.id);
    const res = await fin(u, { action: 'due', today: '2025-03-15' });
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys(res.body).sort(), ['bills', 'debts', 'income', 'rents']);
    assert.deepEqual(res.body.bills.map((b) => [b.title, b.due]), [['كهرباء', '2025-03-16']]);
  });
});

describe('POST /api/control/webhook', () => {
  test('task_update by title (exact first, then contains), points on completion, errors 400/404/409', async () => {
    const u = newUser();
    db.prepare("INSERT INTO tasks (user_id, title, due_date) VALUES (?, 'تقرير المالية', '2025-03-10')").run(u.id);
    db.prepare("INSERT INTO tasks (user_id, title) VALUES (?, 'تقرير')").run(u.id);
    db.prepare("INSERT INTO tasks (user_id, title) VALUES (?, 'تقرير الموارد')").run(u.id);

    const exact = await ctl(u, { action: 'task_update', title: 'تقرير', changes: { status: 'completed' } });
    assert.deepEqual([exact.status, exact.body.title], [200, 'تقرير']);
    assert.equal(db.prepare('SELECT points FROM users WHERE id = ?').get(u.id).points, 10);
    await ctl(u, { action: 'task_update', title: 'تقرير', changes: { status: 'pending' } });
    assert.equal(db.prepare('SELECT points FROM users WHERE id = ?').get(u.id).points, 0);

    const ambiguous = await ctl(u, { action: 'task_update', title: 'تقرير ال', changes: { priority: 'high' } });
    assert.equal(ambiguous.status, 409);
    assert.match(ambiguous.body.error, /تقرير المالية \(2025-03-10\)/);
    assert.equal((await ctl(u, { action: 'task_update', title: 'غير موجودة', changes: { priority: 'high' } })).status, 404);
    assert.equal((await ctl(u, { action: 'task_update', changes: { priority: 'high' } })).status, 400);
    assert.deepEqual((await ctl(u, { action: 'task_update', title: 'تقرير المالية', changes: {} })).body, { error: 'ما في تعديل' });
    assert.equal((await ctl(u, { action: 'task_update', title: 'تقرير المالية', changes: { priority: 'mega' } })).status, 400);
    assert.equal((await ctl(u, { action: 'task_update', title: 'تقرير المالية', changes: { due_date: '10/03/2025' } })).status, 400);
    const renamed = await ctl(u, { action: 'task_update', title: 'تقرير المالية', changes: { title: 'تقرير المالية النهائي', due_date: '2025-03-12T10:00' } });
    assert.deepEqual(renamed.body, { id: renamed.body.id, title: 'تقرير المالية النهائي' });
  });

  test('task_archive hides a task from later lookups; task_delete still finds archived tasks', async () => {
    const u = newUser();
    db.prepare("INSERT INTO tasks (user_id, title) VALUES (?, 'قديمة')").run(u.id);
    const arch = await ctl(u, { action: 'task_archive', title: 'قديمة' });
    assert.equal(arch.status, 200);
    assert.equal((await ctl(u, { action: 'task_update', title: 'قديمة', changes: { priority: 'low' } })).status, 404);
    const del = await ctl(u, { action: 'task_delete', title: 'قديمة' });
    assert.deepEqual([del.status, del.body.title], [200, 'قديمة']);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM tasks WHERE user_id = ?').get(u.id).n, 0);
  });

  test('transaction_update / transaction_delete by title, amount and date', async () => {
    const u = newUser();
    await fin(u, { action: 'transaction', kind: 'expense', amount: 30, title: 'قهوة', date: '2025-03-01' });
    await fin(u, { action: 'transaction', kind: 'expense', amount: 30, title: 'قهوة', date: '2025-03-02' });
    assert.equal((await ctl(u, { action: 'transaction_update', title: 'قهوة', changes: { amount: 35 } })).status, 409);
    const upd = await ctl(u, { action: 'transaction_update', title: 'قهوة', date: '2025-03-02', changes: { amount: 35 } });
    assert.deepEqual(upd.body, { id: upd.body.id, title: 'قهوة', amount: 35 });
    assert.equal((await ctl(u, { action: 'transaction_update', title: 'قهوة', date: '2025-03-02', changes: { amount: -1 } })).status, 400);
    const del = await ctl(u, { action: 'transaction_delete', title: 'قهوة', amount: 30 });
    assert.deepEqual(del.body, { id: del.body.id, title: 'قهوة 30 ريال (2025-03-01)' });
    const latest = await ctl(u, { action: 'transaction_delete', latest: true });
    assert.equal(latest.status, 200);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM fin_transactions WHERE user_id = ?').get(u.id).n, 0);
  });

  test('amount: null alone is not a reference, so nothing is deleted', async () => {
    const u = newUser();
    await fin(u, { action: 'transaction', kind: 'expense', amount: 30, title: 'وحيدة', date: '2025-03-01' });
    const res = await ctl(u, { action: 'transaction_delete', amount: null });
    assert.equal(res.status, 400);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM fin_transactions WHERE user_id = ?').get(u.id).n, 1);
    const none = await ctl(u, { action: 'transaction_delete' });
    assert.equal(none.status, 400, 'without any reference at all it asks which one');
  });

  test('plan_add, plan_update, plan_stop, plan_delete', async () => {
    const u = newUser();
    await ctl(u, { action: 'goal_add', title: 'سيارة' });
    const add = await ctl(u, { action: 'plan_add', kind: 'saving', title: 'ادخار السيارة', amount: 700, day: 3, goal: 'سيارة', start_month: '2025-01' });
    assert.deepEqual([add.status, add.body], [200, { id: add.body.id, title: 'ادخار السيارة', amount: 700 }]);
    const row = db.prepare('SELECT * FROM fin_recurring WHERE id = ?').get(add.body.id);
    assert.equal(typeof row.goal_id, 'number');
    assert.equal(row.start_month, '2025-01');
    assert.equal((await ctl(u, { action: 'plan_add', kind: 'saving', title: 'x', amount: 1, goal: 'مجهول' })).status, 404);
    assert.equal((await ctl(u, { action: 'plan_add', kind: 'gift', title: 'x', amount: 1 })).status, 400);
    assert.equal((await ctl(u, { action: 'plan_add', kind: 'expense', title: 'x', amount: 1, day: 32 })).status, 400);
    const noStart = await ctl(u, { action: 'plan_add', kind: 'income', title: 'راتب', amount: 9000, day: 27 });
    assert.equal(db.prepare('SELECT start_month FROM fin_recurring WHERE id = ?').get(noStart.body.id).start_month, localMonth());

    const upd = await ctl(u, { action: 'plan_update', title: 'راتب', changes: { amount: 9500, next_month: true } });
    assert.deepEqual(upd.body, { id: noStart.body.id, title: 'راتب', amount: 9500 });
    assert.equal(db.prepare('SELECT next_month FROM fin_recurring WHERE id = ?').get(noStart.body.id).next_month, 1);
    await ctl(u, { action: 'plan_update', title: 'ادخار السيارة', changes: { next_month: true } });
    assert.equal(db.prepare('SELECT next_month FROM fin_recurring WHERE id = ?').get(add.body.id).next_month, 0, 'only income can count next month');

    const stop = await ctl(u, { action: 'plan_stop', title: 'ادخار السيارة' });
    assert.equal(stop.status, 200);
    assert.equal(db.prepare('SELECT end_month FROM fin_recurring WHERE id = ?').get(add.body.id).end_month, previousMonth(localMonth()));
    const stopNew = await ctl(u, { action: 'plan_stop', title: 'راتب' });
    assert.equal(stopNew.status, 200);
    assert.equal(db.prepare('SELECT 1 FROM fin_recurring WHERE id = ?').get(noStart.body.id), undefined, 'an item starting this month is deleted when stopped');

    const del = await ctl(u, { action: 'plan_delete', id: add.body.id });
    assert.deepEqual(del.body, { id: add.body.id, title: 'ادخار السيارة' });
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM fin_recurring WHERE user_id = ?').get(u.id).n, 0);
  });

  test('budget_set, goal_add, goal_move', async () => {
    const u = newUser();
    assert.deepEqual((await ctl(u, { action: 'budget_set', category: 'أكل', amount: 800 })).body, { category: 'أكل', amount: 800 });
    assert.equal(db.prepare('SELECT amount FROM fin_budgets WHERE user_id = ?').get(u.id).amount, 800);
    assert.deepEqual((await ctl(u, { action: 'budget_set', category: 'أكل' })).body, { category: 'أكل', amount: null });
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM fin_budgets WHERE user_id = ?').get(u.id).n, 0);
    assert.equal((await ctl(u, { action: 'budget_set', category: '' })).status, 400);

    const g = await ctl(u, { action: 'goal_add', title: 'عمرة', target: 5000 });
    assert.deepEqual(g.body, { id: g.body.id, title: 'عمرة' });
    assert.equal((await ctl(u, { action: 'goal_add', title: '' })).status, 400);
    const m = await ctl(u, { action: 'goal_move', title: 'عمرة', amount: 300, date: '2025-03-01' });
    assert.deepEqual(m.body, { id: g.body.id, title: 'عمرة', saved: 300 });
    assert.deepEqual((await ctl(u, { action: 'goal_move', title: 'عمرة', amount: -500 })).body, { error: 'الرصيد 300 فقط' });
    assert.deepEqual((await ctl(u, { action: 'goal_move', title: 'عمرة', amount: -100 })).body.saved, 200);
    assert.equal((await ctl(u, { action: 'goal_move', title: 'عمرة', amount: 0 })).status, 400);
  });
});

describe('webhook rate limit', () => {
  test('300 requests per token per 15 minutes, then 429; another token is unaffected', async () => {
    const u = newUser();
    const other = newUser();
    for (let i = 0; i < 300; i += 1) {
      const res = await hook('/api/notes/webhook', { token: u.webhookToken, action: 'noop' });
      assert.equal(res.status, 400, `request #${i + 1}`);
    }
    const limited = await hook('/api/notes/webhook', { token: u.webhookToken, content: 'x' });
    assert.equal(limited.status, 429);
    const fine = await hook('/api/notes/webhook', { token: other.webhookToken, content: 'x' });
    assert.equal(fine.status, 201);
  });
});
