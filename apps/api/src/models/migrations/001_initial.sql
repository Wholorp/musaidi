-- Full schema as of the first public version. Later changes go in 002_*.sql, 003_*.sql, ...
-- Every statement is IF NOT EXISTS so it also completes databases made before migrations existed.

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  points INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  webhook_token TEXT,              -- the bot's key for /api/*/webhook
  calendar_token TEXT,             -- private ICS feed link
  full_name TEXT,
  phone TEXT,
  occupation TEXT,
  interests TEXT,
  about TEXT,
  city TEXT,
  palette TEXT,
  onboarded_at TEXT,
  bot_socket TEXT,                 -- the user's bot control socket on this server
  bot_enabled INTEGER DEFAULT 0,   -- bot run by this server (utils/botManager.js)
  bot_phone TEXT,
  bot_key_enc TEXT                 -- Anthropic key, encrypted (utils/secrets.js)
);

CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  type TEXT CHECK(type IN ('academic','project','personal_dev')) DEFAULT 'academic',
  due_date TEXT,
  priority TEXT CHECK(priority IN ('low','medium','high','urgent')) DEFAULT 'medium',
  status TEXT CHECK(status IN ('pending','in_progress','completed')) DEFAULT 'pending',
  location TEXT,
  chapters TEXT,
  estimated_hours REAL,
  created_at TEXT DEFAULT (datetime('now')),
  completed_at TEXT,
  checklist TEXT,
  labels TEXT,
  position INTEGER DEFAULT 0,
  source TEXT DEFAULT 'manual',
  source_ref TEXT,
  archived INTEGER DEFAULT 0,
  archived_at TEXT,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_tasks_user ON tasks(user_id);
CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(due_date);
CREATE INDEX IF NOT EXISTS idx_tasks_archived ON tasks(user_id, archived);

CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  content TEXT NOT NULL,
  source TEXT DEFAULT 'manual',
  pinned INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_notes_user ON notes(user_id, pinned DESC, created_at DESC);

-- Finance: monthly plan, real transactions, budgets, debts and savings goals.
-- "period" on transactions and goal moves is the month the plan item belongs to,
-- even when a salary lands before the previous month ends.
CREATE TABLE IF NOT EXISTS fin_goals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  target REAL,
  target_date TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS fin_debts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  person TEXT NOT NULL,
  direction TEXT CHECK(direction IN ('lent','borrowed')) NOT NULL,
  amount REAL NOT NULL,
  date TEXT NOT NULL,
  due_date TEXT,
  note TEXT,
  source TEXT DEFAULT 'manual',
  closed_at TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS fin_recurring (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  kind TEXT CHECK(kind IN ('income','expense','saving')) NOT NULL,
  title TEXT NOT NULL,
  amount REAL NOT NULL,
  category TEXT,
  day INTEGER,
  once_date TEXT,
  goal_id INTEGER,
  start_month TEXT NOT NULL,
  end_month TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  debt_id INTEGER REFERENCES fin_debts(id) ON DELETE CASCADE,  -- an instalment paid towards a debt
  next_month INTEGER DEFAULT 0,    -- income paid late in the month that funds the next one
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY(goal_id) REFERENCES fin_goals(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS fin_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  type TEXT CHECK(type IN ('bank','card','cash','savings')) DEFAULT 'bank',
  last4 TEXT,
  balance_base REAL NOT NULL DEFAULT 0,
  base_date TEXT NOT NULL,
  is_default INTEGER DEFAULT 0,
  archived INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS fin_transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  kind TEXT CHECK(kind IN ('income','expense')) NOT NULL,
  amount REAL NOT NULL,
  title TEXT NOT NULL,
  category TEXT,
  date TEXT NOT NULL,
  recurring_id INTEGER,
  period TEXT,
  source TEXT DEFAULT 'manual',
  created_at TEXT DEFAULT (datetime('now')),
  account_id INTEGER REFERENCES fin_accounts(id) ON DELETE SET NULL,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS fin_goal_moves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  goal_id INTEGER NOT NULL,
  amount REAL NOT NULL,
  date TEXT NOT NULL,
  recurring_id INTEGER,
  period TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY(goal_id) REFERENCES fin_goals(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS fin_budgets (
  user_id INTEGER NOT NULL,
  category TEXT NOT NULL,
  amount REAL NOT NULL,
  PRIMARY KEY(user_id, category),
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS fin_debt_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  debt_id INTEGER NOT NULL,
  amount REAL NOT NULL,
  date TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  recurring_id INTEGER,
  period TEXT,
  FOREIGN KEY(debt_id) REFERENCES fin_debts(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS fin_transfers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  from_account INTEGER NOT NULL,
  to_account INTEGER NOT NULL,
  amount REAL NOT NULL,
  date TEXT NOT NULL,
  note TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY(from_account) REFERENCES fin_accounts(id) ON DELETE CASCADE,
  FOREIGN KEY(to_account) REFERENCES fin_accounts(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_fin_tx_user ON fin_transactions(user_id, date);
CREATE INDEX IF NOT EXISTS idx_fin_recurring_user ON fin_recurring(user_id);
CREATE INDEX IF NOT EXISTS idx_fin_debts_user ON fin_debts(user_id, closed_at);
CREATE INDEX IF NOT EXISTS idx_fin_goals_user ON fin_goals(user_id);
CREATE INDEX IF NOT EXISTS idx_fin_accounts_user ON fin_accounts(user_id);
CREATE INDEX IF NOT EXISTS idx_fin_transfers_user ON fin_transfers(user_id, date);

-- Real estate: buildings, units (tenant, contract, rent every N months) and received rent.
CREATE TABLE IF NOT EXISTS re_properties (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  city TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS re_units (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  property_id INTEGER NOT NULL,
  label TEXT NOT NULL,
  tenant_name TEXT,
  tenant_phone TEXT,
  rent REAL,
  period_months INTEGER DEFAULT 12,
  contract_start TEXT,
  contract_end TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY(property_id) REFERENCES re_properties(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS re_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  unit_id INTEGER NOT NULL,
  due_date TEXT NOT NULL,
  amount REAL NOT NULL,
  paid_at TEXT NOT NULL,
  transaction_id INTEGER,
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE(unit_id, due_date),
  FOREIGN KEY(unit_id) REFERENCES re_units(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_re_units_user ON re_units(user_id);
CREATE INDEX IF NOT EXISTS idx_re_pay_unit ON re_payments(unit_id, due_date);
