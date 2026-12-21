// يفهم سطراً سريعاً مثل "بنزين 50" أو "غداء 35 أمس #الراجحي" أو "+3600 راتب" بدون انتظار.
// المبلغ أول رقم، والفئة من الكلمات، والحساب بعد # أو آخر 4 أرقام البطاقة.
const DAY_MS = 24 * 60 * 60 * 1000;
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toLatin = (s) => s.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660)).replace(/٫/g, '.').replace(/٬/g, ',');
const plain = (v) => String(v || '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');

const INCOME_WORDS = /(دخل|راتب|مكاف[أا][ةه]|وصلني|استلمت|حوال[ةه] وارد[ةه]|تحويل من|ربح|بيع|عمل حر)/;
const CATEGORIES = [
  ['مواصلات', /(بنزين|وقود|محط[ةه]|اوبر|أوبر|كريم|تاكسي|مواقف|غسيل سياره|صيان[ةه] سياره)/],
  ['أكل', /(غداء|غدا|عشاء|عشا|فطور|مطعم|قهو[ةه]|كوفي|مقهى|ستاربكس|هنقرستيشن|جاهز|طلبات|بقال[ةه]|سوبرماركت|تموينات|الدانوب|بنده|العثيم|كارفور|لولو|خبز|حلا)/],
  ['صحة', /(صيدلي[ةه]|دواء|مستشفى|عياد[ةه]|دكتور|تحاليل|نهدي|الدواء)/],
  ['فواتير', /(فاتور[ةه]|كهرباء|ماء|مياه|جوال|انترنت|نت|stc|زين|موبايلي|سلام|ياقوت|الحارس)/],
  ['سكن', /(ايجار|إيجار|سكن|شق[ةه])/],
  ['اشتراكات', /(نتفلكس|شاهد|اشتراك|سبوتيفاي|spotify|يوتيوب|ابل|icloud|chatgpt|claude)/],
  ['تسوق', /(ملابس|امازون|أمازون|نون|شي ان|تسوق|جزم[ةه]|عطر|اكسسوار|ايكيا)/],
  ['أقساط', /(قسط|تمارا|تابي|تمويل)/],
  ['أهل وهدايا', /(هدي[ةه]|الوالد|الوالده|امي|ابوي|اخوي|اختي|عيدي[ةه])/],
  ['ترفيه', /(سينما|لعب[ةه]|بلايستيشن|ملاهي|رحل[ةه]|سفر)/],
  ['تعليم', /(كتاب|دور[ةه]|رسوم|جامع[ةه]|مكتب[ةه])/],
];
const INCOME_CATEGORIES = [['راتب', /راتب/], ['مكافأة', /مكاف[أا][ةه]/], ['عمل حر', /(عمل حر|مشروع|عميل|تصميم|برمج[ةه])/]];

export function financeParse(input, accounts = [], now = new Date()) {
  let text = ` ${toLatin(String(input || '')).replace(/\s+/g, ' ')} `;
  const take = (re) => {
    const m = text.match(re);
    if (m) text = text.replace(m[0], ' ');
    return m;
  };
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  let kind = null;
  if (take(/\s\+(?=\d)/)) kind = 'income';

  // الحساب: #اسم أو آخر 4 أرقام بعد بطاقة/*
  let account = null;
  let m = take(/\s#(\S+)(?=\s)/);
  if (m) {
    const q = plain(m[1]);
    account = accounts.find((a) => plain(a.name) === q) || accounts.find((a) => plain(a.name).includes(q)) || null;
  }
  if (!account && (m = take(/\s(?:بطاق[ةه]\s*|\*)(\d{4})(?=\s)/))) account = accounts.find((a) => a.last4 === m[1]) || null;

  // التاريخ
  let date = today;
  if (take(/\s(قبل امس|قبل أمس|اول امس|أول أمس)(?=\s)/)) date = new Date(today.getTime() - 2 * DAY_MS);
  else if (take(/\s(امس|أمس|البارح[ةه])(?=\s)/)) date = new Date(today.getTime() - DAY_MS);
  else if ((m = take(/\sقبل\s+(\d{1,2})\s*(يوم|ايام|أيام)(?=\s)/))) date = new Date(today.getTime() - Number(m[1]) * DAY_MS);
  else if ((m = take(/\s(\d{1,2})[/\-](\d{1,2})(?=\s)/))) {
    date = new Date(today.getFullYear(), Number(m[2]) - 1, Number(m[1]));
    if (date > today) date = new Date(today.getFullYear() - 1, Number(m[2]) - 1, Number(m[1]));
  } else take(/\s(اليوم)(?=\s)/);

  // المبلغ: أول رقم
  m = take(/\s(\d[\d,]*(?:\.\d+)?)\s*(?:ريال|ر\.?س|sar)?(?=\s)/i);
  const amount = m ? Number(m[1].replace(/,/g, '')) : null;

  const title = text.replace(/\s+/g, ' ').trim();
  const p = plain(title);
  if (!kind) kind = INCOME_WORDS.test(p) ? 'income' : 'expense';
  const list = kind === 'income' ? INCOME_CATEGORIES : CATEGORIES;
  const category = list.find(([, re]) => re.test(p))?.[0] || (kind === 'income' ? 'دخل آخر' : null);

  return { kind, amount: amount > 0 ? amount : null, title, category, date: dayKey(date), account_id: account?.id ?? null, account_name: account?.name ?? null };
}

// رسالة بنك تُرسل لـ Claude في الموقع بدل القراءة المحلية
export const looksLikeBankSms = (text) =>
  /\n/.test(text.trim()) || text.length > 70 || /(شراء|خصم|مبلغ|SAR|POS|Purchase|بطاقة مدى|نقاط البيع|حوالة|إيداع)/i.test(text);
