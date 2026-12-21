// Cross-user isolation over the REST routes: user B must not read, change or delete user A's data.
import test, { describe, before } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { db, loadApp, newUser, bearer, addGoal } from './helpers.js';

const app = await loadApp();
const A = newUser('alice');
const B = newUser('bob');
let authA;
let authB;
const ids = {};

const asA = (method, path) => request(app)[method](path).set('Authorization', authA);
const asB = (method, path) => request(app)[method](path).set('Authorization', authB);

before(async () => {
  authA = await bearer(A);
  authB = await bearer(B);
  ids.task = (await asA('post', '/api/tasks').send({ title: 'مهمة أليس', due_date: '2025-03-01' })).body.id;
  ids.note = (await asA('post', '/api/notes').send({ content: 'سر أليس' })).body.id;
  ids.tx = (await asA('post', '/api/finance/transactions').send({ kind: 'expense', amount: 50, title: 'قهوة', date: '2025-03-01' })).body.id;
  ids.account = (await asA('post', '/api/finance/accounts').send({ name: 'بنك أليس', balance: 1000 })).body.id;
  ids.goal = addGoal(A.id, 'هدف أليس');
  await asA('post', '/api/finance/plan').send({ kind: 'expense', title: 'إيجار أليس', amount: 3000, day: 1, start_month: '2025-01' });
  ids.plan = db.prepare('SELECT id FROM fin_recurring WHERE user_id = ?').get(A.id).id;
  ids.debt = (await asA('post', '/api/finance/debts').send({ person: 'خالد', direction: 'lent', amount: 500, date: '2025-01-01' })).body.id;
  ids.property = (await asA('post', '/api/finance/realestate/properties').send({ name: 'عمارة أليس' })).body.id;
  ids.unit = (await asA('post', '/api/finance/realestate/units').send({ property_id: ids.property, label: 'شقة', rent: 1000, period_months: 1, contract_start: '2025-01-01', past_paid: false })).body.id;
  await asA('post', `/api/finance/realestate/units/${ids.unit}/pay`).send({ due_date: '2025-01-01', date: '2025-01-01' });
  ids.payment = db.prepare('SELECT id FROM re_payments WHERE unit_id = ?').get(ids.unit).id;
  for (const [k, v] of Object.entries(ids)) assert.ok(v, `setup failed for ${k}`);
});

describe('reads only return the caller\'s own data', () => {
  test('lists', async () => {
    assert.deepEqual((await asB('get', '/api/tasks')).body, []);
    assert.deepEqual((await asB('get', '/api/notes')).body, []);
    assert.deepEqual((await asB('get', '/api/finance/debts')).body, []);
    assert.deepEqual((await asB('get', '/api/finance/goals')).body, []);
    assert.deepEqual((await asB('get', '/api/finance/plan')).body, []);
    assert.deepEqual((await asB('get', '/api/finance/accounts')).body, { accounts: [], available: null });
    const s = (await asB('get', '/api/finance/summary?month=2025-03')).body;
    assert.deepEqual([s.transactions, s.plan], [[], []]);
    assert.deepEqual((await asB('get', '/api/finance/realestate')).body.properties, []);
    // sanity: A sees them
    assert.equal((await asA('get', '/api/tasks')).body.length, 1);
    assert.equal((await asA('get', '/api/finance/summary?month=2025-03')).body.transactions.length, 1);
  });
});

describe('B cannot change or delete A\'s things (404 and nothing changes)', () => {
  test('tasks', async () => {
    assert.equal((await asB('put', `/api/tasks/${ids.task}`).send({ title: 'hacked', status: 'completed' })).status, 404);
    assert.equal((await asB('patch', `/api/tasks/${ids.task}/archive`)).status, 404);
    assert.equal((await asB('patch', `/api/tasks/${ids.task}/unarchive`)).status, 404);
    assert.equal((await asB('delete', `/api/tasks/${ids.task}`)).status, 404);
    const t = db.prepare('SELECT * FROM tasks WHERE id = ?').get(ids.task);
    assert.deepEqual([t.title, t.status, t.position, t.archived], ['مهمة أليس', 'pending', 0, 0]);
    assert.equal(db.prepare('SELECT points FROM users WHERE id = ?').get(B.id).points, 0);
  });

  test('notes', async () => {
    assert.equal((await asB('put', `/api/notes/${ids.note}`).send({ content: 'hacked' })).status, 404);
    assert.equal((await asB('delete', `/api/notes/${ids.note}`)).status, 404);
    assert.equal(db.prepare('SELECT content FROM notes WHERE id = ?').get(ids.note).content, 'سر أليس');
  });

  test('transactions and accounts', async () => {
    assert.equal((await asB('put', `/api/finance/transactions/${ids.tx}`).send({ amount: 1 })).status, 404);
    assert.equal((await asB('delete', `/api/finance/transactions/${ids.tx}`)).status, 404);
    assert.equal(db.prepare('SELECT amount FROM fin_transactions WHERE id = ?').get(ids.tx).amount, 50);
    assert.equal((await asB('put', `/api/finance/accounts/${ids.account}`).send({ name: 'x' })).status, 404);
    assert.equal((await asB('put', `/api/finance/accounts/${ids.account}/balance`).send({ balance: 0 })).status, 404);
    const r = await asB('post', '/api/finance/transactions').send({ kind: 'expense', amount: 5, date: '2025-03-01', account_id: ids.account });
    assert.equal(r.status, 400, 'cannot book on A\'s account');
    const tr = await asB('post', '/api/finance/transfers').send({ from: 'بنك أليس', to: 'بنك أليس', amount: 1 });
    assert.equal(tr.status, 400);
  });

  test('plan, debts and goals', async () => {
    assert.equal((await asB('put', `/api/finance/plan/${ids.plan}`).send({ amount: 1 })).status, 404);
    assert.equal((await asB('delete', `/api/finance/plan/${ids.plan}`)).status, 404);
    assert.equal((await asB('post', `/api/finance/plan/${ids.plan}/done`).send({ month: '2025-03', date: '2025-03-01' })).status, 404);
    assert.equal((await asB('delete', `/api/finance/plan/${ids.plan}/done?month=2025-03`)).status, 404);
    assert.equal((await asB('post', '/api/finance/plan').send({ kind: 'saving', title: 's', amount: 1, goal_id: ids.goal })).status, 400, 'cannot link to A\'s goal');

    assert.equal((await asB('put', `/api/finance/debts/${ids.debt}`).send({ amount: 1 })).status, 404);
    assert.equal((await asB('put', `/api/finance/debts/${ids.debt}/installment`).send({ amount: 1 })).status, 404);
    assert.equal((await asB('post', `/api/finance/debts/${ids.debt}/payments`).send({ amount: 1, date: '2025-03-01' })).status, 404);
    assert.equal((await asB('delete', `/api/finance/debts/${ids.debt}/payments/1`)).status, 404);
    assert.equal((await asB('delete', `/api/finance/debts/${ids.debt}`)).status, 404);

    assert.equal((await asB('put', `/api/finance/goals/${ids.goal}`).send({ title: 'x' })).status, 404);
    assert.equal((await asB('post', `/api/finance/goals/${ids.goal}/moves`).send({ amount: 5, date: '2025-03-01' })).status, 404);
    assert.equal((await asB('delete', `/api/finance/goals/${ids.goal}`)).status, 404);

    assert.equal(db.prepare('SELECT amount FROM fin_recurring WHERE id = ?').get(ids.plan).amount, 3000);
    assert.equal(db.prepare('SELECT amount FROM fin_debts WHERE id = ?').get(ids.debt).amount, 500);
    assert.ok(db.prepare('SELECT 1 FROM fin_goals WHERE id = ?').get(ids.goal));
  });

  test('real estate', async () => {
    assert.equal((await asB('put', `/api/finance/realestate/properties/${ids.property}`).send({ name: 'x' })).status, 404);
    assert.equal((await asB('delete', `/api/finance/realestate/properties/${ids.property}`)).status, 404);
    assert.equal((await asB('post', '/api/finance/realestate/units').send({ property_id: ids.property, label: 'دخيل' })).status, 404);
    assert.equal((await asB('put', `/api/finance/realestate/units/${ids.unit}`).send({ label: 'x' })).status, 404);
    assert.equal((await asB('post', `/api/finance/realestate/units/${ids.unit}/pay`).send({ due_date: '2025-02-01' })).status, 404);
    assert.equal((await asB('delete', `/api/finance/realestate/payments/${ids.payment}`)).status, 404);
    assert.equal((await asB('delete', `/api/finance/realestate/units/${ids.unit}`)).status, 404);
    assert.equal(db.prepare('SELECT name FROM re_properties WHERE id = ?').get(ids.property).name, 'عمارة أليس');
    assert.equal(db.prepare('SELECT label FROM re_units WHERE id = ?').get(ids.unit).label, 'شقة');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM re_payments WHERE unit_id = ?').get(ids.unit).n, 1);
  });

  test('webhooks: B\'s bot token only reaches B\'s data', async () => {
    const del = await request(app).post('/api/notes/webhook').send({ token: B.webhookToken, action: 'delete', id: ids.note });
    assert.equal(del.status, 404);
    const task = await request(app).post('/api/control/webhook').send({ token: B.webhookToken, action: 'task_delete', id: ids.task });
    assert.equal(task.status, 404);
    const tx = await request(app).post('/api/control/webhook').send({ token: B.webhookToken, action: 'transaction_delete', id: ids.tx });
    assert.equal(tx.status, 404);
    const pay = await request(app).post('/api/finance/webhook').send({ token: B.webhookToken, action: 're_pay', unit_id: ids.unit, due_date: '2025-02-01' });
    assert.equal(pay.status, 404);
    const rd = await request(app).post('/api/finance/webhook').send({ token: B.webhookToken, action: 're_delete', kind: 'property', id: ids.property });
    assert.equal(rd.status, 404);
    assert.ok(db.prepare('SELECT 1 FROM notes WHERE id = ?').get(ids.note));
    assert.ok(db.prepare('SELECT 1 FROM tasks WHERE id = ?').get(ids.task));
    assert.ok(db.prepare('SELECT 1 FROM re_properties WHERE id = ?').get(ids.property));
  });
});
