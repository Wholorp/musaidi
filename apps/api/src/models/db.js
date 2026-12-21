// قاعدة بيانات SQLite: تفتح الملف وتطبّق أي هجرة جديدة
import Database from 'better-sqlite3';
import { mkdirSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { migrate } from './migrate.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = process.env.DATABASE_PATH || path.join(__dirname, '../../database.sqlite');

// أول تشغيل: مجلد القاعدة (data/ مثلاً) ما يكون موجود في نسخة جديدة
if (dbPath !== ':memory:') mkdirSync(path.dirname(dbPath), { recursive: true });
const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// الجداول تنبني وتتحدّث من ملفات models/migrations بالترتيب (انظر migrate.js)
migrate(db);

export default db;
