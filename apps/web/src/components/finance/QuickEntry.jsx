// تسجيل عملية بسطر واحد ("بنزين 50"، "+3600 راتب"، "غداء 35 أمس")، أو لصق رسالة البنك.
import { useState } from 'react';
import { Zap, MessageSquareText, Check, X } from 'lucide-react';
import api from '../../utils/api.js';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, money, dayLabel, inputClass, errorText } from '../../utils/finance.js';
import { financeParse, looksLikeBankSms } from '../../utils/financeParse.js';
import { useToast } from '../../contexts/ToastContext.jsx';

export default function QuickEntry({ run }) {
  const [text, setText] = useState('');
  const [draft, setDraft] = useState(null); // من رسالة بنك: تُراجع قبل الحفظ
  const [reading, setReading] = useState(false);
  const toast = useToast();
  const live = text.trim() ? financeParse(text) : null;

  const save = async (entry) => {
    const ok = await run(api.post('/finance/transactions', {
      kind: entry.kind, amount: Number(entry.amount), title: entry.title, category: entry.category || null,
      date: entry.date,
    }));
    if (ok) {
      toast.info(`${entry.kind === 'income' ? 'دخل' : 'مصروف'} ${money(entry.amount)}${entry.title ? ` · ${entry.title}` : ''}`);
      setText('');
      setDraft(null);
    }
  };

  const readSms = async (message) => {
    setReading(true);
    try {
      const { data } = await api.post('/finance/parse-sms', { text: message });
      setDraft({ ...data, title: data.title || '', category: data.category || '' });
      setText('');
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setReading(false);
    }
  };

  const submit = (e) => {
    e.preventDefault();
    if (looksLikeBankSms(text)) return readSms(text);
    if (live?.amount) save(live);
  };

  const onPaste = (e) => {
    const pasted = e.clipboardData.getData('text');
    if (looksLikeBankSms(pasted)) {
      e.preventDefault();
      readSms(pasted);
    }
  };

  return (
    <div className="glass rounded-xl p-2 space-y-2">
      <form onSubmit={submit} className="flex items-center gap-2">
        <Zap size={17} className="text-brand shrink-0 mr-1" />
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onPaste={onPaste}
          placeholder={reading ? 'أقرأ الرسالة…' : 'بنزين 50 · غداء 35 أمس · +3600 راتب · أو الصق رسالة البنك'}
          disabled={reading}
          className="flex-1 min-w-0 bg-transparent outline-none !shadow-none py-2 text-sm placeholder:text-white/35"
          enterKeyHint="done"
        />
        <button disabled={reading || (!live?.amount && !looksLikeBankSms(text))} className="btn-primary shrink-0 h-11 px-4 rounded-lg text-sm">سجل</button>
      </form>

      {live && !draft && (
        <div className="flex flex-wrap items-center gap-1.5 px-1 text-xs">
          {looksLikeBankSms(text) ? (
            <span className="text-white/55 flex items-center gap-1"><MessageSquareText size={12} /> شكلها رسالة بنك، اضغط سجل وأقرأها</span>
          ) : live.amount ? (
            <>
              <Chip tone={live.kind === 'income' ? 'in' : 'out'}>{live.kind === 'income' ? 'دخل' : 'مصروف'} {money(live.amount)}</Chip>
              {live.title && <Chip>{live.title}</Chip>}
              {live.category && <Chip>{live.category}</Chip>}
              <Chip>{dayLabel(live.date)}</Chip>
            </>
          ) : (
            <span className="text-white/45">اكتب المبلغ</span>
          )}
        </div>
      )}

      {draft && <Draft draft={draft} setDraft={setDraft} onSave={() => save(draft)} />}
    </div>
  );
}

function Draft({ draft, setDraft, onSave }) {
  const set = (patch) => setDraft({ ...draft, ...patch });
  const categories = draft.kind === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  return (
    <div className="rounded-lg bg-white/[0.03] p-2.5 space-y-2">
      <div className="text-xs text-white/55">قريت من الرسالة، راجعها وسجل:</div>
      <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
        <select value={draft.kind} onChange={(e) => set({ kind: e.target.value, category: '' })} className={inputClass}>
          <option value="expense">مصروف</option>
          <option value="income">دخل</option>
        </select>
        <input value={draft.amount} onChange={(e) => set({ amount: e.target.value })} type="number" step="any" inputMode="decimal" className={`${inputClass} tabular`} />
        <input value={draft.title} onChange={(e) => set({ title: e.target.value })} placeholder="الجهة" className={inputClass} />
        <select value={draft.category} onChange={(e) => set({ category: e.target.value })} className={inputClass}>
          <option value="">الفئة…</option>
          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <input value={draft.date} onChange={(e) => set({ date: e.target.value })} type="date" className={inputClass} />
      </div>
      <div className="flex gap-2">
        <button type="button" onClick={onSave} disabled={!(Number(draft.amount) > 0)} className="btn-primary h-11 px-4 rounded-lg text-sm flex items-center gap-1.5"><Check size={14} /> سجل</button>
        <button type="button" onClick={() => setDraft(null)} className="btn-ghost h-11 px-3 rounded-lg text-sm flex items-center gap-1.5"><X size={14} /> إلغاء</button>
      </div>
    </div>
  );
}

function Chip({ tone, children }) {
  const style = tone === 'in' ? 'bg-emerald-500/10 text-emerald-400' : tone === 'out' ? 'bg-rose-500/10 text-rose-400' : 'bg-white/5 text-white/70';
  return <span className={`px-2 py-0.5 rounded-md ${style}`}>{children}</span>;
}
