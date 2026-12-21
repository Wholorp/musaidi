// تشفير الأسرار المحفوظة في القاعدة (مثل مفتاح Claude لكل مستخدم) بـ AES-256-GCM.
// المفتاح من SECRET_KEY، وإذا ما انحط يُشتق من JWT_SECRET. تغييرهم يخلي المفاتيح المحفوظة ما تنفك.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

function key() {
  const base = process.env.SECRET_KEY || process.env.JWT_SECRET;
  if (!base || base.length < 32) throw new Error('SECRET_KEY or JWT_SECRET (32+ chars) is required');
  return Buffer.from(hkdfSync('sha256', base, 'musaidi', 'stored-secrets', 32));
}

export function encrypt(text) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join(':');
}

// يرجع null لو النص مو مشفر بالمفتاح الحالي
export function decrypt(stored) {
  try {
    const [version, iv, tag, data] = String(stored || '').split(':');
    if (version !== 'v1') return null;
    const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}
