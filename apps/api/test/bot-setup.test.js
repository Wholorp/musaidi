// Turning the WhatsApp bot on from the website: key storage, phone, start/stop and pairing.
// A stand-in bot (fixtures/fake-bot.js) replaces apps/bot, so nothing reaches WhatsApp.
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import test from 'node:test';

const bots = mkdtempSync(join(tmpdir(), 'musaidi-bots-'));
process.env.BOT_ENTRY = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'fake-bot.js');
process.env.BOTS_DIR = bots;
process.env.BOT_HOSTING = 'on';
process.env.BOT_ALLOWED_EMAILS = '';

const { db, loadApp, newUser, bearer } = await import('./helpers.js');
const { default: request } = await import('supertest');
const { encrypt, decrypt } = await import('../src/utils/secrets.js');
const { stopBot } = await import('../src/utils/botManager.js');
const app = await loadApp();

const KEY = `sk-ant-test-${'x'.repeat(30)}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('stored secrets round-trip, and a tampered value reads as null', () => {
  const stored = encrypt(KEY);
  assert.notEqual(stored, KEY);
  assert.equal(decrypt(stored), KEY);
  assert.equal(decrypt(`${stored.slice(0, -4)}AAAA`), null);
  assert.equal(decrypt('plain text'), null);
});

test('setup state starts empty, and the key itself is never returned', async () => {
  const user = newUser('setup');
  const auth = await bearer(user);
  const res = await request(app).get('/api/bot/setup').set('Authorization', auth);
  assert.equal(res.status, 200);
  assert.equal(res.body.hosting, true);
  assert.equal(res.body.hasKey, false);
  assert.equal(res.body.running, false);
  db.prepare('UPDATE users SET bot_key_enc = ? WHERE id = ?').run(encrypt(KEY), user.id);
  const after = await request(app).get('/api/bot/setup').set('Authorization', auth);
  assert.equal(after.body.hasKey, true);
  assert.equal(after.body.keyHint, 'xxxx');
  assert.ok(!JSON.stringify(after.body).includes(KEY));
});

test('a key that is not an Anthropic key is refused before any network call', async () => {
  const auth = await bearer(newUser('badkey'));
  const res = await request(app).put('/api/bot/setup/key').set('Authorization', auth).send({ key: 'hello' });
  assert.equal(res.status, 400);
});

test('phone is normalized, and start needs a key and a phone', async () => {
  const user = newUser('phone');
  const auth = await bearer(user);
  const noKey = await request(app).post('/api/bot/setup/start').set('Authorization', auth);
  assert.equal(noKey.status, 400);
  const bad = await request(app).put('/api/bot/setup/phone').set('Authorization', auth).send({ phone: '12' });
  assert.equal(bad.status, 400);
  const ok = await request(app).put('/api/bot/setup/phone').set('Authorization', auth).send({ phone: '0500000001' });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.phone, '966500000001');
});

test('start runs the bot with its settings, shows the pairing code, and stop ends it', async () => {
  const user = newUser('run');
  const auth = await bearer(user);
  db.prepare('UPDATE users SET bot_key_enc = ?, bot_phone = ? WHERE id = ?').run(encrypt(KEY), '966500000002', user.id);
  try {
    const started = await request(app).post('/api/bot/setup/start').set('Authorization', auth);
    assert.equal(started.status, 200);
    assert.equal(started.body.running, true);

    let state;
    for (let i = 0; i < 40; i += 1) {
      await sleep(100);
      state = (await request(app).get('/api/bot/setup').set('Authorization', auth)).body;
      if (state.code) break;
    }
    assert.equal(state.code, 'AB12CD34');
    assert.equal(state.connected, false);

    const env = JSON.parse(readFileSync(join(bots, `u${user.id}`, 'env.json'), 'utf8'));
    assert.equal(env.phone, '966500000002');
    assert.equal(env.owner, '966500000002');
    assert.equal(env.admin, 'self');
    assert.equal(env.key, KEY);
    assert.equal(env.voice, 'off');
    const row = db.prepare('SELECT bot_enabled, bot_socket, webhook_token FROM users WHERE id = ?').get(user.id);
    assert.equal(row.bot_enabled, 1);
    assert.equal(env.token, row.webhook_token);
    assert.ok(row.bot_socket.endsWith(join(`u${user.id}`, 'data', 'bot.sock')));

    const stopped = await request(app).post('/api/bot/setup/stop').set('Authorization', auth);
    assert.equal(stopped.body.running, false);
    assert.equal(db.prepare('SELECT bot_enabled FROM users WHERE id = ?').get(user.id).bot_enabled, 0);
  } finally {
    await stopBot(user.id);
  }
});

test('hosting off: setup says so and refuses to start', async () => {
  process.env.BOT_HOSTING = 'off';
  try {
    const auth = await bearer(newUser('off'));
    const state = await request(app).get('/api/bot/setup').set('Authorization', auth);
    assert.equal(state.body.hosting, false);
    assert.equal(state.body.hostingReason, 'off');
    const res = await request(app).post('/api/bot/setup/start').set('Authorization', auth);
    assert.equal(res.status, 403);
  } finally {
    process.env.BOT_HOSTING = 'on';
  }
});

test('BOT_ALLOWED_EMAILS keeps other users out', async () => {
  process.env.BOT_ALLOWED_EMAILS = 'someone-else@example.test';
  try {
    const auth = await bearer(newUser('outsider'));
    const state = await request(app).get('/api/bot/setup').set('Authorization', auth);
    assert.equal(state.body.hosting, false);
    assert.equal(state.body.hostingReason, 'not_allowed');
  } finally {
    process.env.BOT_ALLOWED_EMAILS = '';
  }
});
