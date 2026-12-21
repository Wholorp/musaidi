// نافذة تسجيل عملية من تحت الشاشة: المبلغ أول شي بخط كبير، ثم الفئة بضغطة، واليوم.
// نفس النافذة تعدّل عملية موجودة وتحذفها.
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  X, Trash2, Home, Receipt, UtensilsCrossed, Car, ShoppingBag, HeartPulse, GraduationCap, Popcorn,
  Repeat, CreditCard, Gift, MoreHorizontal, Briefcase, Laptop, Award, Coins, Building2
} from 'lucide-react';
import api from '../../utils/api.js';
import { money, todayKey, dayLabel } from '../../utils/finance.js';

export const CATEGORY_ICONS = {
  'أكل': UtensilsCrossed, 'مواصلات': Car, 'فواتير': Receipt, 'سكن': Home, 'تسوق': ShoppingBag, 'صحة': HeartPulse,
  'اشتراكات': Repeat, 'أقساط': CreditCard, 'أهل وهدايا': Gift, 'ترفيه': Popcorn, 'تعليم': GraduationCap, 'أخرى': MoreHorizontal,
  'راتب': Briefcase, 'عمل حر': Laptop, 'إيجارات': Building2, 'مكافأة': Award, 'دخل آخر': Coins,
};
// الأكثر استخداماً أول
const EXPENSE = ['أكل', 'مواصلات', 'فواتير', 'تسوق', 'سكن', 'صحة', 'اشتراكات', 'أقساط', 'أهل وهدايا', 'ترفيه', 'تعليم', 'أخرى'];
const INCOME = ['راتب', 'عمل حر', 'إيجارات', 'مكافأة', 'دخل آخر'];

const shift = (date, days) => {
  const [y, m, d] = date.split('-').map(Number);
  const x = new Date(y, m - 1, d + days);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
// يقبل الأرقام العربية والفاصلة العربية
const toNumber = (v) => Number(String(v).replace(/[٠-٩]/g, (c) => c.charCodeAt(0) - 0x0660).replace(/[٫,]/g, '.'));

export default function EntrySheet({ open, entry, onClose, run }) {
  return (
    <AnimatePresence>
      {open && <Sheet key={entry?.id ?? 'new'} entry={entry} onClose={onClose} run={run} />}
    </AnimatePresence>
  );
}

function Sheet({ entry, onClose, run }) {
  const editing = Boolean(entry?.id);
  const today = todayKey();
  const [kind, setKind] = useState(entry?.kind || 'expense');
  const [amount, setAmount] = useState(entry?.amount ? String(entry.amount) : '');
  const [category, setCategory] = useState(entry?.category || '');
  const [title, setTitle] = useState(entry?.title && entry.title !== entry.category ? entry.title : '');
  const [date, setDate] = useState(entry?.date || today);
  const [busy, setBusy] = useState(false);
  const amountRef = useRef(null);
  const value = toNumber(amount);
  const valid = Number.isFinite(value) && value > 0;

  useEffect(() => {
    if (!editing) setTimeout(() => amountRef.current?.focus(), 250);
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const save = async (e) => {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    const body = { kind, amount: value, title: title.trim() || category || (kind === 'income' ? 'دخل' : 'مصروف'), category: category || null, date };
    const ok = await run(editing ? api.put(`/finance/transactions/${entry.id}`, body) : api.post('/finance/transactions', body));
    setBusy(false);
    if (ok) onClose();
  };

  const remove = async () => {
    if (busy || !confirm(`حذف "${entry.title}"؟`)) return;
    setBusy(true);
    const ok = await run(api.delete(`/finance/transactions/${entry.id}`));
    setBusy(false);
    if (ok) onClose();
  };

  const categories = kind === 'income' ? INCOME : EXPENSE;
  const dates = [[today, 'اليوم'], [shift(today, -1), 'أمس']];

  return (
    <motion.div
      className="fixed inset-0 z-50 bg-black/60"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      onClick={onClose}
    >
      <motion.form
        onSubmit={save}
        onClick={(e) => e.stopPropagation()}
        initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }}
        transition={{ type: 'spring', stiffness: 380, damping: 36 }}
        className="absolute inset-x-0 bottom-0 max-h-[92dvh] overflow-y-auto bg-ink-800 border-t border-white/10 rounded-t-3xl px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:max-w-lg sm:mx-auto"
        aria-label={editing ? 'تعديل العملية' : 'عملية جديدة'}
      >
        <div className="w-10 h-1.5 rounded-full bg-white/15 mx-auto mb-3" aria-hidden />
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-bold">{editing ? 'تعديل العملية' : 'عملية جديدة'}</h2>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="w-11 h-11 -me-2 flex items-center justify-center rounded-xl text-white/60"><X size={22} /></button>
        </div>

        {/* مصروف أو دخل */}
        <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-white/[0.04]" role="radiogroup">
          {[['expense', 'مصروف'], ['income', 'دخل']].map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => { setKind(k); if (!(k === 'income' ? INCOME : EXPENSE).includes(category)) setCategory(''); }}
              className={`h-11 rounded-xl text-[15px] transition ${kind === k ? (k === 'income' ? 'bg-emerald-500/20 text-emerald-200 font-semibold' : 'bg-rose-500/20 text-rose-200 font-semibold') : 'text-white/55'}`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* المبلغ */}
        <label className="block mt-4">
          <span className="sr-only">المبلغ</span>
          <div className="flex items-baseline justify-center gap-2 py-2" dir="ltr">
            <input
              ref={amountRef}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              inputMode="decimal"
              enterKeyHint="done"
              placeholder="0"
              aria-label="المبلغ"
              className="w-full max-w-[14rem] bg-transparent text-center text-5xl font-bold tabular outline-none !shadow-none !border-0 placeholder:text-white/20"
            />
            <span className="text-lg text-white/50 shrink-0">ر.س</span>
          </div>
        </label>

        {/* الفئة */}
        <div className="mt-2">
          <div className="text-sm text-white/60 mb-2">{kind === 'income' ? 'من وين؟' : 'على وش؟'}</div>
          <div className="grid grid-cols-4 gap-2">
            {categories.map((c) => {
              const Icon = CATEGORY_ICONS[c] || MoreHorizontal;
              const active = category === c;
              return (
                <button
                  key={c}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCategory(active ? '' : c)}
                  className={`min-h-[4.25rem] rounded-2xl border flex flex-col items-center justify-center gap-1 px-1 text-xs transition ${
                    active ? 'bg-brand/15 border-brand/60 text-white' : 'bg-white/[0.03] border-white/10 text-white/70'
                  }`}
                >
                  <Icon size={20} strokeWidth={1.75} className={active ? 'text-brand-300' : 'text-white/55'} />
                  <span className="leading-tight text-center">{c}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* ملاحظة واليوم */}
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={kind === 'income' ? 'ملاحظة (اختياري)' : 'وش اشتريت؟ (اختياري)'}
          maxLength={120}
          className="mt-4 w-full h-12 px-4 rounded-xl bg-white/[0.04] border border-white/10 text-base"
        />
        <div className="flex gap-2 mt-3">
          {dates.map(([d, label]) => (
            <button
              key={d}
              type="button"
              aria-pressed={date === d}
              onClick={() => setDate(d)}
              className={`h-11 px-4 rounded-xl border text-sm ${date === d ? 'bg-brand/15 border-brand/60' : 'bg-white/[0.03] border-white/10 text-white/70'}`}
            >
              {label}
            </button>
          ))}
          <label className={`flex-1 h-11 rounded-xl border flex items-center px-3 text-sm ${dates.some(([d]) => d === date) ? 'bg-white/[0.03] border-white/10 text-white/60' : 'bg-brand/15 border-brand/60'}`}>
            <span className="sr-only">تاريخ آخر</span>
            <input type="date" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} className="w-full bg-transparent outline-none !shadow-none !border-0 text-sm" />
          </label>
        </div>

        <button disabled={!valid || busy} className="btn-primary w-full h-14 rounded-2xl text-lg mt-5">
          {busy ? 'لحظة…' : valid ? `سجّل ${kind === 'income' ? 'دخل' : 'مصروف'} ${money(value)}` : 'اكتب المبلغ'}
        </button>
        {editing && (
          <button type="button" onClick={remove} disabled={busy} className="w-full h-12 mt-2 rounded-2xl text-rose-300 flex items-center justify-center gap-2">
            <Trash2 size={18} /> حذف العملية
          </button>
        )}
        {!editing && <p className="text-xs text-white/40 text-center mt-3">{dayLabel(date)} · أو قلها للسكرتير في الواتساب: «صرفت 40 بنزين»</p>}
      </motion.form>
    </motion.div>
  );
}
