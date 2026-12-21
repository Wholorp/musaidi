// Shared setup for the API characterization tests.
// Every test file runs in its own process (node --test), so each one gets a fresh
// temp SQLite file. The env must be set BEFORE src/models/db.js is imported, and
// before dotenv runs (dotenv never overrides a key that already exists, even '').
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import crypto from 'node:crypto';

export function prepareEnv() {
  const dir = mkdtempSync(join(tmpdir(), 'musaidi-api-test-'));
  process.env.DATABASE_PATH = join(dir, 'test.sqlite');
  process.env.JWT_SECRET = 'test-only-secret-not-used-anywhere-else-0123456789';
  // Empty (not deleted) so dotenv cannot fill it from apps/api/.env; the regex fallbacks run instead of Claude.
  process.env.ANTHROPIC_API_KEY = '';
  process.env.TZ_NAME = 'Asia/Riyadh';
  // Only silences the per-request console log in app.js.
  process.env.NODE_ENV = 'production';
  return dir;
}

prepareEnv();

export const { default: db } = await import('../src/models/db.js');

export async function loadApp() {
  const { default: app } = await import('../src/app.js');
  return app;
}

let seq = 0;
// A user inserted straight into the DB, with a bot webhook token and a calendar token.
export function newUser(name = 'user') {
  seq += 1;
  const username = `${name}${seq}_${crypto.randomBytes(3).toString('hex')}`;
  const webhookToken = `wh_${crypto.randomBytes(12).toString('hex')}`;
  const calendarToken = `cal_${crypto.randomBytes(12).toString('hex')}`;
  const info = db.prepare(
    'INSERT INTO users (username, email, password_hash, webhook_token, calendar_token) VALUES (?, ?, ?, ?, ?)'
  ).run(username, `${username}@example.test`, 'not-a-real-hash', webhookToken, calendarToken);
  return { id: Number(info.lastInsertRowid), username, webhookToken, calendarToken };
}

export async function bearer(user) {
  const { default: jwt } = await import('jsonwebtoken');
  return `Bearer ${jwt.sign({ id: user.id, username: user.username }, process.env.JWT_SECRET, { expiresIn: '1h' })}`;
}

// Plan item inserted directly, so tests control start_month / next_month exactly.
export function addPlan(userId, item) {
  const row = {
    kind: 'expense', title: 'بند', amount: 100, category: null, day: null, once_date: null,
    goal_id: null, start_month: '2025-01', end_month: null, debt_id: null, next_month: 0, ...item,
  };
  const info = db.prepare(`
    INSERT INTO fin_recurring (user_id, kind, title, amount, category, day, once_date, goal_id, start_month, end_month, debt_id, next_month)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(userId, row.kind, row.title, row.amount, row.category, row.day, row.once_date, row.goal_id, row.start_month, row.end_month, row.debt_id, row.next_month);
  return Number(info.lastInsertRowid);
}

export function addGoal(userId, title = 'هدف') {
  return Number(db.prepare('INSERT INTO fin_goals (user_id, title) VALUES (?, ?)').run(userId, title).lastInsertRowid);
}
