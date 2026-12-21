// شكل المستخدم اللي يرجع للواجهة، والتحقق من بيانات ملفه
import db from '../models/db.js';

export const OCCUPATIONS = ['student', 'employee', 'business', 'freelancer', 'other'];
export const INTERESTS = ['tasks', 'money', 'reminders', 'customers', 'notes', 'study'];
export const PALETTES = ['iris', 'amber', 'coral', 'ocean'];

const parseList = (text) => {
  try { const list = JSON.parse(text || '[]'); return Array.isArray(list) ? list : []; } catch { return []; }
};

export function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    points: row.points || 0,
    fullName: row.full_name || '',
    phone: row.phone || '',
    occupation: row.occupation || '',
    interests: parseList(row.interests),
    about: row.about || '',
    city: row.city || '',
    palette: PALETTES.includes(row.palette) ? row.palette : 'iris',
    onboarded: Boolean(row.onboarded_at),
    botLinked: Boolean(row.bot_socket)
  };
}

export const findUser = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id);

// يحوّل أي رقم سعودي أو دولي لصيغة 9665xxxxxxxx، ويرجع null لو ما يشبه رقم
export function normalizePhone(value) {
  const digits = String(value || '')
    .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
    .replace(/\D/g, '');
  let n = digits.replace(/^00/, '');
  if (/^05\d{8}$/.test(n)) n = `966${n.slice(1)}`;
  else if (/^5\d{8}$/.test(n)) n = `966${n}`;
  return /^\d{10,15}$/.test(n) ? n : null;
}

const clean = (value, max) => String(value ?? '').trim().slice(0, max);

// يرجع { values } أو { error }. يقبل جزء من الحقول، فينفع لكل خطوة في الترحيب.
export function validateProfile(body = {}) {
  const values = {};
  if ('fullName' in body) {
    const name = clean(body.fullName, 60);
    if (name.length < 2) return { error: 'اكتب اسمك' };
    values.full_name = name;
  }
  if ('phone' in body) {
    if (!String(body.phone || '').trim()) values.phone = null;
    else {
      const phone = normalizePhone(body.phone);
      if (!phone) return { error: 'رقم الجوال غير صحيح. مثال: 0551234567' };
      values.phone = phone;
    }
  }
  if ('occupation' in body) {
    if (body.occupation && !OCCUPATIONS.includes(body.occupation)) return { error: 'اختيار غير معروف' };
    values.occupation = body.occupation || null;
  }
  if ('interests' in body) {
    const list = Array.isArray(body.interests) ? [...new Set(body.interests.filter((i) => INTERESTS.includes(i)))] : [];
    values.interests = JSON.stringify(list);
  }
  if ('about' in body) values.about = clean(body.about, 400) || null;
  if ('city' in body) values.city = clean(body.city, 40) || null;
  if ('palette' in body) {
    if (!PALETTES.includes(body.palette)) return { error: 'لون غير معروف' };
    values.palette = body.palette;
  }
  return { values };
}
