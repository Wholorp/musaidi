// Migrations: fresh databases, databases made before migrations, and later numbered files.
import { copyFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import test from 'node:test';
import Database from 'better-sqlite3';
import { listMigrations, migrate } from '../src/models/migrate.js';

const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'models', 'migrations');
const columns = (db, table) => db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
const tables = (db) => db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((r) => r.name);

test('a fresh database gets every table and ends at the last version', () => {
  const db = new Database(':memory:');
  assert.deepEqual(migrate(db), [1]);
  assert.equal(db.pragma('user_version', { simple: true }), listMigrations().length);
  for (const t of ['users', 'tasks', 'notes', 'fin_transactions', 'fin_recurring', 're_units', 're_payments']) {
    assert.ok(tables(db).includes(t), t);
  }
  assert.ok(columns(db, 'users').includes('bot_key_enc'));
  assert.deepEqual(migrate(db), [], 'running again changes nothing');
});

test('a database made before migrations keeps its rows and gains the missing columns and tables', () => {
  const db = new Database(':memory:');
  // The very first schema: no profile, bot or board columns, and no finance tables.
  db.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL, email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL, points INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, title TEXT NOT NULL, description TEXT,
      type TEXT DEFAULT 'academic', due_date TEXT, priority TEXT DEFAULT 'medium', status TEXT DEFAULT 'pending',
      location TEXT, chapters TEXT, estimated_hours REAL, created_at TEXT DEFAULT (datetime('now')), completed_at TEXT,
      ring INTEGER DEFAULT 0);
    CREATE TABLE fin_recurring (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, kind TEXT NOT NULL,
      title TEXT NOT NULL, amount REAL NOT NULL, category TEXT, day INTEGER, once_date TEXT, goal_id INTEGER,
      start_month TEXT NOT NULL, end_month TEXT, created_at TEXT DEFAULT (datetime('now')));
    INSERT INTO users (username, email, password_hash) VALUES ('old', 'old@example.test', 'x');
    INSERT INTO tasks (user_id, title, ring) VALUES (1, 'مهمة قديمة', 1);
    INSERT INTO fin_recurring (user_id, kind, title, amount, start_month) VALUES (1, 'income', 'راتب', 9000, '2025-01');
  `);
  assert.deepEqual(migrate(db), [1]);
  assert.equal(db.prepare('SELECT title FROM tasks').get().title, 'مهمة قديمة');
  assert.equal(db.prepare('SELECT archived, position, source FROM tasks').get().source, 'manual');
  assert.ok(columns(db, 'tasks').includes('ring'), 'old columns are left alone');
  assert.ok(columns(db, 'users').includes('bot_phone'));
  assert.equal(db.prepare('SELECT next_month FROM fin_recurring').get().next_month, 0);
  assert.ok(tables(db).includes('fin_transactions'));
  assert.ok(tables(db).includes('re_units'));
});

test('a copy of a real pre-migration database upgrades cleanly', (t) => {
  // apps/api/data/dev.sqlite exists on a developer machine that ran the old code; CI has none.
  const sample = join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'legacy-sample.sqlite');
  let db;
  try {
    const copy = join(mkdtempSync(join(tmpdir(), 'musaidi-legacy-')), 'db.sqlite');
    copyFileSync(sample, copy);
    db = new Database(copy);
  } catch {
    t.skip('no legacy sample database here');
    return;
  }
  const before = db.prepare('SELECT COUNT(*) n FROM users').get().n;
  db.pragma('user_version = 0');
  assert.deepEqual(migrate(db), [1]);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM users').get().n, before);
  assert.equal(db.pragma('foreign_key_check').length, 0);
});

test('later files run once, in order, each in its own transaction', () => {
  const dir = mkdtempSync(join(tmpdir(), 'musaidi-migrations-'));
  writeFileSync(join(dir, '001_base.sql'), 'CREATE TABLE a (id INTEGER PRIMARY KEY);');
  writeFileSync(join(dir, '002_more.sql'), 'ALTER TABLE a ADD COLUMN name TEXT;');
  writeFileSync(join(dir, 'README.md'), 'not a migration');
  const db = new Database(':memory:');
  assert.deepEqual(migrate(db, { dir }), [1, 2]);
  assert.deepEqual(columns(db, 'a'), ['id', 'name']);

  writeFileSync(join(dir, '003_broken.sql'), 'ALTER TABLE a ADD COLUMN x TEXT; THIS IS NOT SQL;');
  assert.throws(() => migrate(db, { dir }));
  assert.equal(db.pragma('user_version', { simple: true }), 2, 'a failed file leaves the version where it was');
  assert.deepEqual(columns(db, 'a'), ['id', 'name'], 'and rolls back its own changes');
});

test('a gap in the numbering is refused', () => {
  const dir = mkdtempSync(join(tmpdir(), 'musaidi-gap-'));
  writeFileSync(join(dir, '001_a.sql'), 'SELECT 1;');
  writeFileSync(join(dir, '003_c.sql'), 'SELECT 1;');
  assert.throws(() => listMigrations(dir), /without gaps/);
});

test('the shipped migrations folder is numbered without gaps', () => {
  assert.ok(listMigrations(MIGRATIONS).length >= 1);
});
