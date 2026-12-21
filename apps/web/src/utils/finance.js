// أدوات مشتركة لصفحة المالية

export const EXPENSE_CATEGORIES = ['سكن', 'فواتير', 'أكل', 'مواصلات', 'تسوق', 'صحة', 'تعليم', 'ترفيه', 'اشتراكات', 'أقساط', 'أهل وهدايا', 'أخرى'];
export const INCOME_CATEGORIES = ['راتب', 'عمل حر', 'إيجارات', 'مكافأة', 'دخل آخر'];

const pad = (n) => String(n).padStart(2, '0');
const AR = 'ar-SA-u-ca-gregory-nu-latn';

export const monthKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
export const todayKey = () => {
  const d = new Date();
  return `${monthKey(d)}-${pad(d.getDate())}`;
};

export function shiftMonth(month, delta) {
  const [y, m] = month.split('-').map(Number);
  return monthKey(new Date(y, m - 1 + delta, 1));
}

export function monthLabel(month) {
  const [y, m] = month.split('-').map(Number);
  return new Intl.DateTimeFormat(AR, { month: 'long', year: 'numeric' }).format(new Date(y, m - 1, 1));
}

export function dayLabel(date) {
  if (!date) return 'بدون موعد';
  const [y, m, d] = date.split('-').map(Number);
  return new Intl.DateTimeFormat(AR, { day: 'numeric', month: 'long' }).format(new Date(y, m - 1, d));
}

export const daysFrom = (from, to) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);

// السالب بعلامة ناقص ثابتة قبل الرقم، حتى ما تنقلب مكانها داخل النص العربي
export const money = (n) => {
  const value = Number(n || 0);
  const digits = Math.abs(value).toLocaleString('en-US', { maximumFractionDigits: 2 });
  return `${value < 0 ? '\u200E−' : ''}${digits} ر.س`;
};
export const errorText = (err) => {
  if (err?.response?.data?.error) return err.response.data.error;
  if (err?.response) return 'صار خطأ بالخادم، جرّب بعد شوي';
  return navigator.onLine === false ? 'ما فيه اتصال بالنت' : 'ما قدرنا نوصل للخادم، جرّب مرة ثانية';
};

export const inputClass = 'h-11 px-3 rounded-lg bg-white/[0.03] border border-white/8 text-sm min-w-0';
