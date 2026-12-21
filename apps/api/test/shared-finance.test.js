// The website and the WhatsApp bot change money items through the same rules (utils/finance.js).
import assert from 'node:assert/strict';
import test from 'node:test';
import { db, loadApp, newUser, bearer } from './helpers.js';
import { previousMonth } from '../src/utils/finance.js';
import { localMonth } from '../src/utils/time.js';

const { default: request } = await import('supertest');
const app = await loadApp();
const bot = (user, body) => request(app).post('/api/control/webhook').send({ token: user.webhookToken, ...body });

test('bot plan_add: income paid at month end starts a month early, like the website', async () => {
  const u = newUser('plan');
  const res = await bot(u, { action: 'plan_add', kind: 'income', title: 'مكافأة', amount: 1000, day: 27, next_month: true });
  assert.equal(res.status, 200);
  const row = db.prepare('SELECT next_month, start_month FROM fin_recurring WHERE id = ?').get(res.body.id);
  assert.equal(row.next_month, 1);
  assert.equal(row.start_month, previousMonth(localMonth()));
});

test('bot plan_add: a saving item finds its goal by title; an unknown goal is an error', async () => {
  const u = newUser('goal');
  const goal = await bot(u, { action: 'goal_add', title: 'سيارة', target: 50000 });
  const ok = await bot(u, { action: 'plan_add', kind: 'saving', title: 'ادخار السيارة', amount: 500, goal: 'سيارة' });
  assert.equal(ok.status, 200);
  assert.equal(db.prepare('SELECT goal_id FROM fin_recurring WHERE id = ?').get(ok.body.id).goal_id, goal.body.id);
  const bad = await bot(u, { action: 'plan_add', kind: 'saving', title: 'x', amount: 5, goal: 'طيارة' });
  assert.equal(bad.status, 404);
});

test('bot plan_update cannot change an item\'s kind, and keeps it when changing other fields', async () => {
  const u = newUser('upd');
  const add = await bot(u, { action: 'plan_add', kind: 'expense', title: 'نت', amount: 300, day: 5 });
  const res = await bot(u, { action: 'plan_update', id: add.body.id, changes: { amount: 350, kind: 'income' } });
  assert.equal(res.status, 200);
  const row = db.prepare('SELECT kind, amount, day FROM fin_recurring WHERE id = ?').get(add.body.id);
  assert.deepEqual({ ...row }, { kind: 'expense', amount: 350, day: 5 });
});

test('budgets: empty or zero clears, a bad amount is refused (website and bot alike)', async () => {
  const u = newUser('budget');
  const auth = await bearer(u);
  const web = (amount) => request(app).put('/api/finance/budgets').set('Authorization', auth).send({ category: 'أكل', amount });
  const count = () => db.prepare('SELECT COUNT(*) n FROM fin_budgets WHERE user_id = ?').get(u.id).n;
  assert.equal((await web(800)).status, 200);
  assert.equal((await web('abc')).status, 400);
  assert.equal(count(), 1, 'a bad amount no longer deletes the budget');
  assert.equal((await web(0)).status, 200);
  assert.equal(count(), 0);
  assert.equal((await bot(u, { action: 'budget_set', category: 'أكل', amount: 500 })).status, 200);
  assert.equal((await bot(u, { action: 'budget_set', category: 'أكل', amount: -3 })).status, 400);
  assert.equal((await bot(u, { action: 'budget_set', category: 'أكل', amount: '' })).status, 200);
  assert.equal(count(), 0);
});

test('bot goal_move: cannot take out more than was saved', async () => {
  const u = newUser('move');
  await bot(u, { action: 'goal_add', title: 'سفر' });
  assert.equal((await bot(u, { action: 'goal_move', title: 'سفر', amount: 200 })).body.saved, 200);
  const over = await bot(u, { action: 'goal_move', title: 'سفر', amount: -500 });
  assert.equal(over.status, 400);
});
