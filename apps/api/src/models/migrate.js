// Schema migrations: numbered SQL files in ./migrations, applied in order, once each.
// The database remembers the last one applied in PRAGMA user_version.
//
// To change the schema, add the next file (e.g. 002_add_task_color.sql). Never edit
// a file that has already shipped: databases that ran it will not run it again.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), 'migrations');

// Columns that databases made before migrations (user_version 0) may still lack.
// 001_initial.sql creates missing tables, but CREATE TABLE IF NOT EXISTS never adds
// columns to a table that is already there, so they are added here first.
const LEGACY_COLUMNS = {
  users: [
    ['webhook_token', 'TEXT'], ['calendar_token', 'TEXT'], ['full_name', 'TEXT'], ['phone', 'TEXT'],
    ['occupation', 'TEXT'], ['interests', 'TEXT'], ['about', 'TEXT'], ['city', 'TEXT'], ['palette', 'TEXT'],
    ['onboarded_at', 'TEXT'], ['bot_socket', 'TEXT'], ['bot_enabled', 'INTEGER DEFAULT 0'],
    ['bot_phone', 'TEXT'], ['bot_key_enc', 'TEXT'],
  ],
  tasks: [
    ['checklist', 'TEXT'], ['labels', 'TEXT'], ['position', 'INTEGER DEFAULT 0'],
    ['source', "TEXT DEFAULT 'manual'"], ['source_ref', 'TEXT'], ['archived', 'INTEGER DEFAULT 0'], ['archived_at', 'TEXT'],
  ],
  fin_recurring: [
    ['debt_id', 'INTEGER REFERENCES fin_debts(id) ON DELETE CASCADE'], ['next_month', 'INTEGER DEFAULT 0'],
  ],
  fin_transactions: [['account_id', 'INTEGER REFERENCES fin_accounts(id) ON DELETE SET NULL']],
  fin_debt_payments: [['recurring_id', 'INTEGER'], ['period', 'TEXT']],
};

function addLegacyColumns(db) {
  for (const [table, columns] of Object.entries(LEGACY_COLUMNS)) {
    const have = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!have.length) continue; // table not there yet: 001 creates it whole
    for (const [name, type] of columns) {
      if (!have.includes(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
    }
  }
}

export function listMigrations(dir = MIGRATIONS) {
  return readdirSync(dir)
    .map((file) => ({ file, match: /^(\d+)_[\w-]+\.sql$/.exec(file) }))
    .filter(({ match }) => match)
    .map(({ file, match }) => ({ version: Number(match[1]), file }))
    .sort((a, b) => a.version - b.version)
    .map((m, i) => {
      if (m.version !== i + 1) throw new Error(`migrations must be numbered 1, 2, 3… without gaps: ${m.file}`);
      return m;
    });
}

// Returns the versions applied in this call.
export function migrate(db, { dir = MIGRATIONS } = {}) {
  const current = db.pragma('user_version', { simple: true });
  const pending = listMigrations(dir).filter((m) => m.version > current);
  const applied = [];
  for (const { version, file } of pending) {
    const sql = readFileSync(join(dir, file), 'utf8');
    db.transaction(() => {
      if (version === 1 && current === 0) addLegacyColumns(db);
      db.exec(sql);
      db.pragma(`user_version = ${version}`);
    })();
    applied.push(version);
  }
  return applied;
}
