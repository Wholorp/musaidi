// الحسابات: رصيد كل حساب = رصيده لما انضاف + الدخل − المصروف + التحويلات الداخلة − الخارجة بعدها.
// العملية المسجلة على الحساب تُحسب دائماً حتى لو تاريخها قبل، والعملية بدون حساب تُحسب على الافتراضي
// إذا انسجلت بعد إضافته، فما يتكرر شي سجلته قبل ما تضيف الحساب.
import db from '../models/db.js';
import { isDate, toAmount } from './finance.js';
import { localDate } from './time.js';

const round = (n) => Math.round(n * 100) / 100;
const text = (v, max) => String(v ?? '').trim().slice(0, max);
const today = () => localDate();
export const ACCOUNT_TYPES = ['bank', 'card', 'cash', 'savings'];


export function listAccounts(userId, { archived = false } = {}) {
  return db.prepare(`
    SELECT a.*,
      a.balance_base
      + COALESCE((SELECT SUM(CASE t.kind WHEN 'income' THEN t.amount ELSE -t.amount END) FROM fin_transactions t
          WHERE t.user_id = a.user_id AND (t.account_id = a.id OR (t.account_id IS NULL AND a.is_default = 1 AND t.created_at >= a.created_at))), 0)
      + COALESCE((SELECT SUM(x.amount) FROM fin_transfers x WHERE x.to_account = a.id), 0)
      - COALESCE((SELECT SUM(x.amount) FROM fin_transfers x WHERE x.from_account = a.id), 0) AS balance
    FROM fin_accounts a
    WHERE a.user_id = ? ${archived ? '' : 'AND a.archived = 0'}
    ORDER BY a.archived, a.is_default DESC, a.id
  `).all(userId).map((a) => ({ ...a, balance: round(a.balance), is_default: Boolean(a.is_default), archived: Boolean(a.archived) }));
}

// المتاح للصرف: كل الحسابات ما عدا حسابات الادخار
export function availableBalance(accounts) {
  if (!accounts.length) return null;
  return round(accounts.filter((a) => a.type !== 'savings').reduce((t, a) => t + a.balance, 0));
}

export function defaultAccountId(userId) {
  return db.prepare('SELECT id FROM fin_accounts WHERE user_id = ? AND is_default = 1 AND archived = 0').get(userId)?.id ?? null;
}

const plain = (v) => String(v || '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim();

// يجد الحساب بالاسم (أو جزء منه) أو بآخر 4 أرقام أو برقمه. يرجع null إذا ما تحدد.
export function findAccount(userId, ref) {
  if (ref === undefined || ref === null || ref === '') return null;
  const accounts = listAccounts(userId);
  if (Number.isInteger(Number(ref)) && accounts.some((a) => a.id === Number(ref))) return accounts.find((a) => a.id === Number(ref));
  const digits = String(ref).replace(/\D/g, '');
  if (digits.length === 4) {
    const byCard = accounts.filter((a) => a.last4 === digits);
    if (byCard.length === 1) return byCard[0];
  }
  const q = plain(ref);
  const exact = accounts.filter((a) => plain(a.name) === q);
  if (exact.length === 1) return exact[0];
  const partial = accounts.filter((a) => plain(a.name).includes(q) || (q.length >= 3 && q.includes(plain(a.name))));
  return partial.length === 1 ? partial[0] : null;
}

function readAccount(body, existing = {}) {
  const b = { ...existing, ...body };
  const name = text(b.name, 60);
  const type = ACCOUNT_TYPES.includes(b.type) ? b.type : 'bank';
  const last4 = b.last4 ? String(b.last4).replace(/\D/g, '').slice(-4) : null;
  if (!name) return { error: 'اسم الحساب مطلوب' };
  if (b.last4 && last4.length !== 4) return { error: 'آخر 4 أرقام من البطاقة أو الحساب' };
  return { name, type, last4 };
}

export function addAccount(userId, body) {
  const a = readAccount(body);
  if (a.error) return { ...a, status: 400 };
  const balance = Number(body.balance ?? 0);
  if (!Number.isFinite(balance)) return { error: 'الرصيد غير صالح', status: 400 };
  const first = !db.prepare('SELECT 1 FROM fin_accounts WHERE user_id = ? AND archived = 0').get(userId);
  const makeDefault = first || Boolean(body.is_default);
  return db.transaction(() => {
    if (makeDefault) db.prepare('UPDATE fin_accounts SET is_default = 0 WHERE user_id = ?').run(userId);
    const info = db.prepare(`
      INSERT INTO fin_accounts (user_id, name, type, last4, balance_base, base_date, is_default) VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(userId, a.name, a.type, a.last4, round(balance), today(), makeDefault ? 1 : 0);
    return { id: Number(info.lastInsertRowid), name: a.name };
  })();
}

export function updateAccount(userId, id, body) {
  const existing = db.prepare('SELECT * FROM fin_accounts WHERE id = ? AND user_id = ?').get(id, userId);
  if (!existing) return { error: 'الحساب غير موجود', status: 404 };
  const a = readAccount(body, existing);
  if (a.error) return { ...a, status: 400 };
  return db.transaction(() => {
    if (body.is_default) db.prepare('UPDATE fin_accounts SET is_default = 0 WHERE user_id = ?').run(userId);
    const archived = body.archived === undefined ? existing.archived : body.archived ? 1 : 0;
    const isDefault = archived ? 0 : body.is_default ? 1 : existing.is_default;
    db.prepare('UPDATE fin_accounts SET name = ?, type = ?, last4 = ?, is_default = ?, archived = ? WHERE id = ?')
      .run(a.name, a.type, a.last4, isDefault, archived, id);
    return { ok: true };
  })();
}

// "رصيدي الحين كذا": يصحح الرصيد بالفرق، والعمليات المسجلة تبقى كما هي.
export function setBalance(userId, id, value) {
  const account = listAccounts(userId).find((a) => a.id === Number(id));
  if (!account) return { error: 'الحساب غير موجود', status: 404 };
  const target = Number(value);
  if (!Number.isFinite(target)) return { error: 'الرصيد غير صالح', status: 400 };
  db.prepare('UPDATE fin_accounts SET balance_base = balance_base + ? WHERE id = ?').run(round(target - account.balance), account.id);
  return { id: account.id, name: account.name, balance: round(target), change: round(target - account.balance) };
}

export function addTransfer(userId, body) {
  const from = findAccount(userId, body.from);
  const to = findAccount(userId, body.to);
  if (!from || !to) return { error: 'حدد الحسابين بالاسم', status: 400 };
  if (from.id === to.id) return { error: 'الحسابين نفس الحساب', status: 400 };
  const amount = toAmount(body.amount);
  const date = body.date || today();
  if (amount === null || !isDate(date)) return { error: 'بيانات غير صالحة', status: 400 };
  const info = db.prepare('INSERT INTO fin_transfers (user_id, from_account, to_account, amount, date, note) VALUES (?, ?, ?, ?, ?, ?)')
    .run(userId, from.id, to.id, amount, date, text(body.note, 120) || null);
  return { id: Number(info.lastInsertRowid), from: from.name, to: to.name, amount };
}

export function transfersFor(userId, month) {
  return db.prepare(`
    SELECT x.*, f.name AS from_name, t.name AS to_name FROM fin_transfers x
      JOIN fin_accounts f ON f.id = x.from_account JOIN fin_accounts t ON t.id = x.to_account
    WHERE x.user_id = ? AND substr(x.date, 1, 7) = ? ORDER BY x.date DESC, x.id DESC
  `).all(userId, month);
}

export function deleteTransfer(userId, id) {
  const info = db.prepare('DELETE FROM fin_transfers WHERE id = ? AND user_id = ?').run(id, userId);
  return info.changes ? { ok: true } : { error: 'غير موجود', status: 404 };
}
