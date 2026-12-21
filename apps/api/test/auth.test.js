// Auth routes: register, login, me, JWT checks and the failed-attempt limiter.
// app.js trusts one proxy hop, so each test uses its own X-Forwarded-For to get its own limiter bucket.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { db, loadApp } from './helpers.js';

const app = await loadApp();
let ipSeq = 0;
const ip = () => `10.1.0.${++ipSeq}`;

async function register(email, password = 'password123', from = ip()) {
  return request(app).post('/api/auth/register').set('X-Forwarded-For', from).send({ email, password });
}

describe('register', () => {
  test('creates a user from a normalised email and returns a token and the public user', async () => {
    const res = await register('  Sara.Q@Example.TEST ');
    assert.equal(res.status, 200);
    assert.equal(typeof res.body.token, 'string');
    const { id, username, email, points, fullName, phone, occupation, interests, about, city, palette, onboarded } = res.body.user;
    assert.deepEqual({ username, email, points, fullName, phone, occupation, interests, about, city, palette, onboarded }, {
      username: 'sara.q', email: 'sara.q@example.test', points: 0, fullName: '', phone: '',
      occupation: '', interests: [], about: '', city: '', palette: 'iris', onboarded: false,
    });
    assert.equal(typeof id, 'number');
    assert.equal('password_hash' in res.body.user, false);
    assert.equal('webhook_token' in res.body.user, false);
    const payload = jwt.verify(res.body.token, process.env.JWT_SECRET);
    assert.equal(payload.id, res.body.user.id);
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(res.body.user.id);
    assert.notEqual(row.password_hash, 'password123');
    assert.match(row.password_hash, /^\$2[aby]\$10\$/);
  });

  test('usernames are made unique from the email local part', async () => {
    const a = await register('dup@one.test');
    const b = await register('dup@two.test');
    assert.equal(a.body.user.username, 'dup');
    assert.equal(b.body.user.username, 'dup2');
  });

  test('validation: bad email 400, short password 400, existing email (any case) 409', async () => {
    assert.equal((await register('not-an-email')).status, 400);
    assert.equal((await register('ok@x.test', 'short')).status, 400);
    await register('taken@x.test');
    const res = await register('TAKEN@x.test');
    assert.equal(res.status, 409);
    assert.equal(typeof res.body.error, 'string');
  });
});

describe('login and me', () => {
  test('login works with any email case; wrong password, unknown email and missing fields fail', async () => {
    await register('login@x.test', 'correct-horse');
    const from = ip();
    const ok = await request(app).post('/api/auth/login').set('X-Forwarded-For', from).send({ email: 'LOGIN@x.test', password: 'correct-horse' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.user.email, 'login@x.test');
    const wrong = await request(app).post('/api/auth/login').set('X-Forwarded-For', from).send({ email: 'login@x.test', password: 'nope-nope' });
    assert.equal(wrong.status, 401);
    const unknown = await request(app).post('/api/auth/login').set('X-Forwarded-For', from).send({ email: 'ghost@x.test', password: 'whatever1' });
    assert.equal(unknown.status, 401);
    assert.equal(unknown.body.error, wrong.body.error, 'same message: does not reveal which emails exist');
    const missing = await request(app).post('/api/auth/login').set('X-Forwarded-For', from).send({ email: 'login@x.test' });
    assert.equal(missing.status, 400);
  });

  test('GET /me needs a valid Bearer JWT', async () => {
    const { body } = await register('me@x.test');
    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${body.token}`);
    assert.equal(me.status, 200);
    assert.equal(me.body.user.email, 'me@x.test');

    assert.equal((await request(app).get('/api/auth/me')).status, 401);
    assert.equal((await request(app).get('/api/auth/me').set('Authorization', body.token)).status, 401, 'no Bearer prefix');
    assert.equal((await request(app).get('/api/auth/me').set('Authorization', 'Bearer garbage')).status, 401);
    const forged = jwt.sign({ id: body.user.id, username: 'x' }, 'some-other-secret-that-is-long-enough-000');
    assert.equal((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${forged}`)).status, 401);
    const expired = jwt.sign({ id: body.user.id, username: 'x' }, process.env.JWT_SECRET, { expiresIn: -10 });
    assert.equal((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${expired}`)).status, 401);
  });

  test('a valid token for a deleted user gets 401 from /me', async () => {
    const { body } = await register('gone@x.test');
    db.prepare('DELETE FROM users WHERE id = ?').run(body.user.id);
    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${body.token}`);
    assert.equal(res.status, 401);
  });

  test('protected routes reject requests without a token', async () => {
    for (const path of ['/api/tasks', '/api/notes', '/api/finance/summary?month=2025-03', '/api/calendar/info']) {
      assert.equal((await request(app).get(path)).status, 401, path);
    }
  });
});

describe('profile and password', () => {
  test('PUT /profile validates and saves; finish needs a name', async () => {
    const { body } = await register('profile@x.test');
    const auth = `Bearer ${body.token}`;
    assert.equal((await request(app).put('/api/auth/profile').set('Authorization', auth).send({ finish: true })).status, 400);
    assert.equal((await request(app).put('/api/auth/profile').set('Authorization', auth).send({ phone: '123' })).status, 400);
    const res = await request(app).put('/api/auth/profile').set('Authorization', auth)
      .send({ fullName: 'سارة', phone: '0551234567', interests: ['money', 'nope', 'money'], palette: 'ocean', finish: true });
    assert.equal(res.status, 200);
    assert.deepEqual([res.body.user.fullName, res.body.user.phone, res.body.user.interests, res.body.user.palette, res.body.user.onboarded],
      ['سارة', '966551234567', ['money'], 'ocean', true]);
  });

  test('PUT /password needs the current password', async () => {
    const from = ip();
    const { body } = await register('pw@x.test', 'old-password', from);
    const auth = `Bearer ${body.token}`;
    const bad = await request(app).put('/api/auth/password').set('X-Forwarded-For', from).set('Authorization', auth).send({ current: 'wrong', next: 'new-password' });
    assert.equal(bad.status, 400);
    const ok = await request(app).put('/api/auth/password').set('X-Forwarded-For', from).set('Authorization', auth).send({ current: 'old-password', next: 'new-password' });
    assert.equal(ok.status, 200);
    const login = await request(app).post('/api/auth/login').set('X-Forwarded-For', from).send({ email: 'pw@x.test', password: 'new-password' });
    assert.equal(login.status, 200);
  });
});

describe('failed-attempt limiter', () => {
  test('many successful logins from one address are never limited', async () => {
    const from = ip();
    await register('busy@x.test', 'password123', from);
    for (let i = 0; i < 30; i += 1) {
      const res = await request(app).post('/api/auth/login').set('X-Forwarded-For', from).send({ email: 'busy@x.test', password: 'password123' });
      assert.equal(res.status, 200, `login #${i + 1}`);
    }
  });

  test('after 20 failures from one address the 21st request is 429, even with the right password; other addresses are unaffected', async () => {
    const from = ip();
    await register('target@x.test', 'password123', ip());
    for (let i = 0; i < 20; i += 1) {
      const res = await request(app).post('/api/auth/login').set('X-Forwarded-For', from).send({ email: 'target@x.test', password: 'wrong-pass' });
      assert.equal(res.status, 401, `failure #${i + 1}`);
    }
    const blocked = await request(app).post('/api/auth/login').set('X-Forwarded-For', from).send({ email: 'target@x.test', password: 'password123' });
    assert.equal(blocked.status, 429);
    assert.equal(typeof blocked.body.error, 'string');
    const blockedRegister = await request(app).post('/api/auth/register').set('X-Forwarded-For', from).send({ email: 'new@x.test', password: 'password123' });
    assert.equal(blockedRegister.status, 429, 'register shares the same limiter');
    const elsewhere = await request(app).post('/api/auth/login').set('X-Forwarded-For', ip()).send({ email: 'target@x.test', password: 'password123' });
    assert.equal(elsewhere.status, 200);
  });
});
