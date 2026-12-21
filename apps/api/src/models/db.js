// تهيئة قاعدة بيانات SQLite + إنشاء الجداول عند أول تشغيل
import Database from 'better-sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = process.env.DATABASE_PATH || path.join(__dirname, '../../database.sqlite');

const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// الجداول الأساسية
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    points INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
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
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );


  CREATE INDEX IF NOT EXISTS idx_tasks_user ON tasks(user_id);
  CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(due_date);
`);

// هجرة أعمدة إضافية (Trello experience)
const existing = db.prepare('PRAGMA table_info(tasks)').all().map((c) => c.name);
if (!existing.includes('checklist')) db.exec("ALTER TABLE tasks ADD COLUMN checklist TEXT");
if (!existing.includes('labels'))    db.exec("ALTER TABLE tasks ADD COLUMN labels TEXT");
if (!existing.includes('position'))  db.exec("ALTER TABLE tasks ADD COLUMN position INTEGER DEFAULT 0");
if (!existing.includes('source'))    db.exec("ALTER TABLE tasks ADD COLUMN source TEXT DEFAULT 'manual'");
if (!existing.includes('source_ref'))db.exec("ALTER TABLE tasks ADD COLUMN source_ref TEXT");
if (!existing.includes('archived'))    db.exec("ALTER TABLE tasks ADD COLUMN archived INTEGER DEFAULT 0");
if (!existing.includes('archived_at')) db.exec("ALTER TABLE tasks ADD COLUMN archived_at TEXT");
// ring = 1: التطبيق على الجوال يرن وقت الموعد مثل المكالمة لين يقفله المستخدم
if (!existing.includes('ring'))        db.exec("ALTER TABLE tasks ADD COLUMN ring INTEGER DEFAULT 0");
db.exec("CREATE INDEX IF NOT EXISTS idx_tasks_archived ON tasks(user_id, archived)");

// هجرة ربط Gmail
const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
if (!userCols.includes('webhook_token'))      db.exec("ALTER TABLE users ADD COLUMN webhook_token TEXT");
if (!userCols.includes('calendar_token'))     db.exec("ALTER TABLE users ADD COLUMN calendar_token TEXT");

// ملف المستخدم: يعبّيه بنفسه أول ما يدخل، والبوت يقرأ منه اسمه ونبذته
for (const [name, type] of [
  ['full_name', 'TEXT'], ['phone', 'TEXT'], ['occupation', 'TEXT'], ['interests', 'TEXT'],
  ['about', 'TEXT'], ['city', 'TEXT'], ['palette', 'TEXT'], ['onboarded_at', 'TEXT'],
  // مسار منفذ بوت المستخدم على الخادم (scripts/link-bot.js)
  ['bot_socket', 'TEXT']
]) {
  if (!userCols.includes(name)) db.exec(`ALTER TABLE users ADD COLUMN ${name} ${type}`);
}

// المالية الشهرية والملاحظات
db.exec(`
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
`);

// النظام المالي: الخطة الشهرية الثابتة، والعمليات الفعلية، والميزانيات، والسلف، وأهداف الادخار.
// period في العمليات وحركات الادخار هو الشهر الذي يخصه بند الخطة، حتى لو وصل الراتب قبل نهاية الشهر السابق.
db.exec(`
  CREATE TABLE IF NOT EXISTS fin_goals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    target REAL,
    target_date TEXT,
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
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(goal_id) REFERENCES fin_goals(id) ON DELETE SET NULL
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

  CREATE TABLE IF NOT EXISTS fin_debt_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    debt_id INTEGER NOT NULL,
    amount REAL NOT NULL,
    date TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY(debt_id) REFERENCES fin_debts(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS fin_migrations (name TEXT PRIMARY KEY, done_at TEXT DEFAULT (datetime('now')));

  CREATE INDEX IF NOT EXISTS idx_fin_tx_user ON fin_transactions(user_id, date);
  CREATE INDEX IF NOT EXISTS idx_fin_recurring_user ON fin_recurring(user_id);
  CREATE INDEX IF NOT EXISTS idx_fin_debts_user ON fin_debts(user_id, closed_at);
  CREATE INDEX IF NOT EXISTS idx_fin_goals_user ON fin_goals(user_id);
`);

// الأقساط: بند في الخطة مربوط بسلفة، وكل دفعة منه تُسجَّل على السلفة لشهرها
const recurringCols = db.prepare('PRAGMA table_info(fin_recurring)').all().map((c) => c.name);
if (!recurringCols.includes('debt_id')) db.exec('ALTER TABLE fin_recurring ADD COLUMN debt_id INTEGER REFERENCES fin_debts(id) ON DELETE CASCADE');
// دخل يُصرف آخر الشهر (مثل مكافأة يوم 27) ويُحسب في ميزانية الشهر الذي بعده
if (!recurringCols.includes('next_month')) db.exec('ALTER TABLE fin_recurring ADD COLUMN next_month INTEGER DEFAULT 0');

// الحسابات: بنك وبطاقة وكاش وحساب ادخار، ورصيد كل حساب = رصيده عند إضافته + ما دخل − ما طلع بعدها.
db.exec(`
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

  CREATE INDEX IF NOT EXISTS idx_fin_accounts_user ON fin_accounts(user_id);
  CREATE INDEX IF NOT EXISTS idx_fin_transfers_user ON fin_transfers(user_id, date);
`);
const txCols = db.prepare('PRAGMA table_info(fin_transactions)').all().map((c) => c.name);
if (!txCols.includes('account_id')) db.exec('ALTER TABLE fin_transactions ADD COLUMN account_id INTEGER REFERENCES fin_accounts(id) ON DELETE SET NULL');
// رسائل البنك من الجوال: بصمة نص الرسالة تمنع تسجيلها مرتين
const paymentCols = db.prepare('PRAGMA table_info(fin_debt_payments)').all().map((c) => c.name);
if (!paymentCols.includes('recurring_id')) db.exec('ALTER TABLE fin_debt_payments ADD COLUMN recurring_id INTEGER');
if (!paymentCols.includes('period')) db.exec('ALTER TABLE fin_debt_payments ADD COLUMN period TEXT');


export default db;
