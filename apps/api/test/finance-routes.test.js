// A few REST finance routes whose behaviour lives in the route itself, not in utils/finance.js.
import test, { describe, before } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { db, loadApp, newUser, bearer } from './helpers.js';

const app = await loadApp();
let u;
let auth;
const api = (method, path) => request(app)[method](path).set('Authorization', auth);

before(async () => { u = newUser('fin'); auth = await bearer(u); });

describe('finance REST', () => {
  test('GET /summary needs a valid month', async () => {
    assert.equal((await api('get', '/api/finance/summary')).status, 400);
    assert.equal((await api('get', '/api/finance/summary?month=2025-3')).status, 400);
    const ok = await api('get', '/api/finance/summary?month=2025-03');
    assert.equal(ok.status, 200);
    assert.deepEqual(Object.keys(ok.body).sort(), ['accounts', 'budget', 'categories', 'debts', 'month', 'plan', 'planView', 'totals', 'transactions']);
  });

  test('POST /plan: next_month income starts one month earlier; saving drops category; next_month ignored for expenses and one-off items', async () => {
    assert.equal((await api('post', '/api/finance/plan').send({ kind: 'income', title: '', amount: 5 })).status, 400);
    assert.equal((await api('post', '/api/finance/plan').send({ kind: 'income', title: 'x', amount: 5, once_date: 'bad' })).status, 400);
    await api('post', '/api/finance/plan').send({ kind: 'income', title: 'مكافأة', amount: 1000, day: 27, next_month: true, start_month: '2025-03' });
    await api('post', '/api/finance/plan').send({ kind: 'expense', title: 'نت', amount: 230, day: 5, next_month: true, start_month: '2025-03', category: 'فواتير' });
    await api('post', '/api/finance/plan').send({ kind: 'income', title: 'مرة', amount: 50, once_date: '2025-03-09', next_month: true, start_month: '2025-03' });
    const rows = db.prepare('SELECT title, start_month, next_month, category, day, once_date FROM fin_recurring WHERE user_id = ? ORDER BY id').all(u.id);
    assert.deepEqual(rows.map((r) => ({ ...r })), [
      { title: 'مكافأة', start_month: '2025-02', next_month: 1, category: null, day: 27, once_date: null },
      { title: 'نت', start_month: '2025-03', next_month: 0, category: 'فواتير', day: 5, once_date: null },
      { title: 'مرة', start_month: '2025-03', next_month: 0, category: null, day: null, once_date: '2025-03-09' },
    ]);
    const march = (await api('get', '/api/finance/summary?month=2025-03')).body;
    assert.ok(march.budget.income.lines.some((l) => l.title === 'مكافأة' && l.due === '2025-02-27'), 'the first month already has the bonus');
  });

  test('PUT /transactions/:id cannot change the kind of a plan-linked transaction', async () => {
    db.prepare("INSERT INTO fin_recurring (user_id, kind, title, amount, day, start_month) VALUES (?, 'expense', 'إيجار', 3000, 1, '2025-01')").run(u.id);
    const item = db.prepare("SELECT id FROM fin_recurring WHERE user_id = ? AND title = 'إيجار'").get(u.id).id;
    await api('post', `/api/finance/plan/${item}/done`).send({ month: '2025-03', date: '2025-03-01' });
    const tx = db.prepare('SELECT id FROM fin_transactions WHERE recurring_id = ?').get(item).id;
    const res = await api('put', `/api/finance/transactions/${tx}`).send({ kind: 'income', amount: 3200 });
    assert.deepEqual(res.body, { ok: true });
    const row = db.prepare('SELECT kind, amount FROM fin_transactions WHERE id = ?').get(tx);
    assert.deepEqual({ ...row }, { kind: 'expense', amount: 3200 });
    assert.equal((await api('delete', `/api/finance/plan/${item}/done`)).status, 400, 'month query required');
    assert.deepEqual((await api('delete', `/api/finance/plan/${item}/done?month=2025-03`)).body, { ok: true });
  });

  test('PUT /budgets sets and clears', async () => {
    await api('put', '/api/finance/budgets').send({ category: 'أكل', amount: 900 });
    await api('put', '/api/finance/budgets').send({ category: 'أكل', amount: 1000 });
    assert.equal(db.prepare('SELECT amount FROM fin_budgets WHERE user_id = ?').get(u.id).amount, 1000);
    await api('put', '/api/finance/budgets').send({ category: 'أكل', amount: '' });
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM fin_budgets WHERE user_id = ?').get(u.id).n, 0);
    assert.equal((await api('put', '/api/finance/budgets').send({ amount: 5 })).status, 400);
  });

  test('goal moves: withdraw no more than saved', async () => {
    const { id } = (await api('post', '/api/finance/goals').send({ title: 'سفر', target: 4000 })).body;
    assert.equal((await api('post', `/api/finance/goals/${id}/moves`).send({ amount: 500, date: '2025-03-01' })).status, 201);
    assert.deepEqual((await api('post', `/api/finance/goals/${id}/moves`).send({ amount: -600, date: '2025-03-02' })).body, { error: 'الرصيد 500 فقط' });
    assert.equal((await api('post', `/api/finance/goals/${id}/moves`).send({ amount: -200, date: '2025-03-02' })).status, 201);
    assert.equal((await api('get', '/api/finance/goals')).body.find((g) => g.id === id).saved, 300);
  });

  test('PUT /debts/:id: lowering the amount below what was paid closes it; raising reopens it', async () => {
    const { id } = (await api('post', '/api/finance/debts').send({ person: 'ريم', direction: 'borrowed', amount: 1000, date: '2025-01-01' })).body;
    await api('post', `/api/finance/debts/${id}/payments`).send({ amount: 600, date: '2025-02-01' });
    await api('put', `/api/finance/debts/${id}`).send({ amount: 600 });
    assert.ok(db.prepare('SELECT closed_at FROM fin_debts WHERE id = ?').get(id).closed_at);
    await api('put', `/api/finance/debts/${id}`).send({ amount: 700 });
    assert.equal(db.prepare('SELECT closed_at FROM fin_debts WHERE id = ?').get(id).closed_at, null);
  });

  test('POST /parse-sms uses the offline parser, matches the account by last4, 422 without an amount', async () => {
    await api('post', '/api/finance/accounts').send({ name: 'بطاقتي', type: 'card', last4: '1234', balance: 0 });
    const ok = await api('post', '/api/finance/parse-sms').send({ text: 'شراء\nبطاقة: ***1234\nمبلغ: SAR 45.50\nلدى: BANDA\nفي: 2025-03-10' });
    assert.equal(ok.status, 200);
    assert.deepEqual([ok.body.amount, ok.body.account_name, ok.body.category], [45.5, 'بطاقتي', 'أكل']);
    assert.equal((await api('post', '/api/finance/parse-sms').send({ text: 'رمز التحقق 1234' })).status, 422);
    assert.equal((await api('post', '/api/finance/parse-sms').send({ text: '' })).status, 400);
  });
});
