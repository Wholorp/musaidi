// السلف: اللي لك عند الناس واللي عليك، مع السداد على دفعات
import { useEffect, useState } from 'react';
import { Plus, Trash2, Check, X, ChevronDown, MessageCircle, Bell, CalendarClock } from 'lucide-react';
import api from '../../utils/api.js';
import { money, dayLabel, daysFrom, todayKey, monthKey, inputClass } from '../../utils/finance.js';

export default function Debts({ run }) {
  const [debts, setDebts] = useState(null);
  const [showClosed, setShowClosed] = useState(false);
  const load = () => api.get('/finance/debts').then(({ data }) => setDebts(data));
  useEffect(() => { load(); }, []);

  if (!debts) return <div className="glass rounded-xl p-6 text-center text-white/50 text-sm">جاري التحميل…</div>;

  const open = debts.filter((d) => !d.closed_at);
  const closed = debts.filter((d) => d.closed_at);
  const total = (direction) => open.filter((d) => d.direction === direction).reduce((t, d) => t + d.remaining, 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <div className="glass rounded-xl p-4">
          <div className="text-xs text-white/55">لك عند الناس</div>
          <div className="text-xl font-bold tabular text-emerald-400 mt-1">{money(total('lent'))}</div>
        </div>
        <div className="glass rounded-xl p-4">
          <div className="text-xs text-white/55">عليك للناس</div>
          <div className="text-xl font-bold tabular text-rose-400 mt-1">{money(total('borrowed'))}</div>
        </div>
      </div>

      <DebtForm run={run} reload={load} />

      {open.length === 0 ? (
        <div className="glass rounded-xl p-8 text-center text-white/50 text-sm">ما فيه سلف مفتوحة.</div>
      ) : (
        <div className="grid md:grid-cols-2 gap-3">
          {open.map((d) => <DebtCard key={d.id} debt={d} run={run} reload={load} />)}
        </div>
      )}

      {closed.length > 0 && (
        <div>
          <button onClick={() => setShowClosed(!showClosed)} className="text-sm text-white/55 hover:text-white flex items-center gap-1.5">
            <ChevronDown size={15} className={`transition ${showClosed ? 'rotate-180' : ''}`} /> المسددة ({closed.length})
          </button>
          {showClosed && (
            <div className="grid md:grid-cols-2 gap-3 mt-3">
              {closed.map((d) => <DebtCard key={d.id} debt={d} run={run} reload={load} />)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function DebtForm({ run, reload }) {
  const [direction, setDirection] = useState('lent');
  const [person, setPerson] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayKey());
  const [due, setDue] = useState('');
  const [note, setNote] = useState('');
  const [monthly, setMonthly] = useState(false);
  const [installment, setInstallment] = useState('');
  const [day, setDay] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    const body = { direction, person, amount: Number(amount), date, due_date: due || null, note };
    if (monthly) Object.assign(body, { installment_amount: Number(installment), installment_day: day || null, installment_start: monthKey(new Date()) });
    const ok = await run(api.post('/finance/debts', body), reload);
    if (ok) { setPerson(''); setAmount(''); setDue(''); setNote(''); setMonthly(false); setInstallment(''); setDay(''); }
  };

  return (
    <form onSubmit={submit} className="glass rounded-xl p-4 space-y-3">
      <div className="flex gap-1.5">
        {[['lent', 'سلّفت أحد'], ['borrowed', 'تسلّفت من أحد']].map(([k, label]) => (
          <button key={k} type="button" onClick={() => setDirection(k)}
            className={`min-h-11 px-3 rounded-lg text-sm border transition ${direction === k ? 'bg-brand/10 border-brand/40 text-white' : 'border-white/8 text-white/55'}`}>
            {label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        <input required value={person} onChange={(e) => setPerson(e.target.value)} placeholder="مين؟" className={inputClass} />
        <input required value={amount} onChange={(e) => setAmount(e.target.value)} type="number" min="0" step="any" inputMode="decimal" placeholder="المبلغ" className={`${inputClass} tabular`} />
        <label className="flex flex-col gap-1 text-xs text-white/45">
          تاريخها
          <input required type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
        </label>
        {!monthly && (
          <label className="flex flex-col gap-1 text-xs text-white/45">
            موعد الرد (اختياري)
            <input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={inputClass} />
          </label>
        )}
      </div>
      <label className="min-h-11 flex items-center gap-2 text-sm text-white/70">
        <input type="checkbox" checked={monthly} onChange={(e) => setMonthly(e.target.checked)} className="w-5 h-5 accent-brand shrink-0" />
        بالأقساط الشهرية
      </label>
      {monthly && (
        <div className="grid grid-cols-2 gap-2">
          <input required value={installment} onChange={(e) => setInstallment(e.target.value)} type="number" min="0" step="any" inputMode="decimal" placeholder="القسط الشهري" className={`${inputClass} tabular`} />
          <input value={day} onChange={(e) => setDay(e.target.value)} type="number" min="1" max="31" inputMode="numeric" placeholder="يوم كم في الشهر؟" className={`${inputClass} tabular`} />
        </div>
      )}
      <div className="flex gap-2">
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="ملاحظة (اختياري)" className={`${inputClass} flex-1`} />
        <button className="btn-primary px-4 rounded-lg text-sm flex items-center gap-1.5"><Plus size={15} /> سجل</button>
      </div>
      <p className="text-xs text-white/40 flex items-center gap-1.5">
        <Bell size={11} /> {monthly
          ? 'القسط ينضاف لخطة كل شهر، والبوت يذكرك قبله بيوم. يوقف لحاله لما تخلص السلفة.'
          : 'البوت يذكرك قبل الموعد بيوم وفي يومه، وبعدها كل أسبوع. بدون موعد يذكرك كل 30 يوم.'}
      </p>
    </form>
  );
}

// القسط الشهري للسلفة: عرضه، تغييره، أو إيقافه
function InstallmentLine({ debt, run, reload }) {
  const current = debt.installment;
  const [editing, setEditing] = useState(false);
  const [amount, setAmount] = useState(current ? String(current.amount) : '');
  const [day, setDay] = useState(current?.day ? String(current.day) : '');
  const save = (body) => run(api.put(`/finance/debts/${debt.id}/installment`, { ...body, start_month: monthKey(new Date()) }), reload);

  const submit = async (e) => {
    e.preventDefault();
    if (await save({ amount: Number(amount), day: day || null })) setEditing(false);
  };

  if (editing) {
    return (
      <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
        <input autoFocus required value={amount} onChange={(e) => setAmount(e.target.value)} type="number" min="0" step="any" inputMode="decimal" placeholder="القسط" className={`${inputClass} w-24 tabular`} />
        <input value={day} onChange={(e) => setDay(e.target.value)} type="number" min="1" max="31" inputMode="numeric" placeholder="اليوم" className={`${inputClass} w-20 tabular`} />
        <button className="w-10 h-10 shrink-0 flex items-center justify-center rounded-lg text-brand" aria-label="حفظ"><Check size={16} /></button>
        <button type="button" onClick={() => setEditing(false)} className="w-10 h-10 shrink-0 flex items-center justify-center rounded-lg text-white/40" aria-label="إلغاء"><X size={16} /></button>
      </form>
    );
  }

  if (!current) {
    return (
      <button onClick={() => setEditing(true)} className="min-h-10 text-xs text-brand hover:underline">قسّطها شهرياً</button>
    );
  }

  const left = Math.ceil(debt.remaining / current.amount);
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-white/55">
      <CalendarClock size={12} className="text-brand" />
      <span>قسط {money(current.amount)} شهرياً{current.day ? ` يوم ${current.day}` : ''} · باقي {left} {left === 1 ? 'قسط' : 'أقساط'}</span>
      <button onClick={() => setEditing(true)} className="min-h-10 px-1.5 text-brand hover:underline">تعديل</button>
      <button onClick={() => confirm('إيقاف القسط الشهري؟ السلفة تبقى.') && save({ amount: null })} className="min-h-10 px-1.5 text-white/40 hover:text-rose-400">إيقاف</button>
    </div>
  );
}

function DebtCard({ debt, run, reload }) {
  const [paying, setPaying] = useState(false);
  const [amount, setAmount] = useState(String(debt.remaining));
  const [showPayments, setShowPayments] = useState(false);
  const today = todayKey();
  const late = !debt.closed_at && debt.due_date && debt.due_date < today ? daysFrom(debt.due_date, today) : 0;
  const lent = debt.direction === 'lent';

  const pay = async (e) => {
    e.preventDefault();
    if (await run(api.post(`/finance/debts/${debt.id}/payments`, { amount: Number(amount), date: today }), reload)) setPaying(false);
  };

  return (
    <div className={`glass rounded-xl p-4 space-y-3 min-w-0 ${debt.closed_at ? 'opacity-70' : ''}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-semibold text-sm truncate">{debt.person}</div>
          <div className="text-xs text-white/45 flex flex-wrap items-center gap-1.5">
            <span className={lent ? 'text-emerald-400' : 'text-rose-400'}>{lent ? 'عليه لك' : 'له عليك'}</span>
            · {dayLabel(debt.date)}
            {debt.source === 'whatsapp' && <span className="flex items-center gap-1 text-emerald-400/80"><MessageCircle size={10} /> واتساب</span>}
          </div>
        </div>
        <button onClick={() => confirm(`حذف سلفة ${debt.person} نهائياً؟`) && run(api.delete(`/finance/debts/${debt.id}`), reload)} className="w-10 h-10 shrink-0 flex items-center justify-center rounded-lg text-white/30 hover:text-rose-400" aria-label="حذف">
          <Trash2 size={16} />
        </button>
      </div>

      <div>
        <div className="flex justify-between text-xs mb-1.5">
          <span className="text-white/55">{debt.closed_at ? `سُددت ${dayLabel(debt.closed_at)}` : `باقي ${money(debt.remaining)}`}</span>
          <span className="tabular text-white/70">{money(debt.paid)} / {money(debt.amount)}</span>
        </div>
        <div className="h-1.5 bg-white/5 rounded-full overflow-hidden">
          <div className="h-full progress-fill rounded-full" style={{ width: `${Math.min(100, (debt.paid / debt.amount) * 100)}%` }} />
        </div>
      </div>

      {!debt.closed_at && !debt.installment && (
        <div className={`text-xs ${late ? 'text-rose-400' : 'text-white/45'}`}>
          {debt.due_date ? `موعد الرد ${dayLabel(debt.due_date)}${late ? ` · متأخر ${late} يوم` : ''}` : 'بدون موعد رد'}
        </div>
      )}
      {!debt.closed_at && <InstallmentLine debt={debt} run={run} reload={reload} />}
      {debt.note && <p className="text-xs text-white/60 whitespace-pre-wrap break-words">{debt.note}</p>}

      {!debt.closed_at && (paying ? (
        <form onSubmit={pay} className="flex items-center gap-2">
          <input autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} type="number" min="0" step="any" inputMode="decimal" className={`${inputClass} w-28 tabular`} />
          <button className="w-10 h-10 shrink-0 flex items-center justify-center rounded-lg text-brand" aria-label="تأكيد"><Check size={16} /></button>
          <button type="button" onClick={() => setPaying(false)} className="w-10 h-10 shrink-0 flex items-center justify-center rounded-lg text-white/40" aria-label="إلغاء"><X size={16} /></button>
        </form>
      ) : (
        <button onClick={() => setPaying(true)} className="min-h-10 text-sm px-3 rounded-lg bg-white/5 hover:bg-white/10">
          {lent ? 'رجّع لي' : 'سددت'}
        </button>
      ))}

      {debt.payments.length > 0 && (
        <div>
          <button onClick={() => setShowPayments(!showPayments)} className="min-h-10 text-xs text-white/45 hover:text-white">
            الدفعات ({debt.payments.length})
          </button>
          {showPayments && (
            <div className="mt-1.5 space-y-1">
              {debt.payments.map((p) => (
                <div key={p.id} className="flex items-center justify-between text-xs text-white/65">
                  <span>{dayLabel(p.date)}</span>
                  <span className="flex items-center gap-1.5">
                    <span className="tabular">{money(p.amount)}</span>
                    <button onClick={() => confirm('حذف هذه الدفعة؟') && run(api.delete(`/finance/debts/${debt.id}/payments/${p.id}`), reload)} className="w-10 h-10 -my-2 -me-2 flex items-center justify-center rounded-lg text-white/30 hover:text-rose-400" aria-label="حذف الدفعة">
                      <X size={15} />
                    </button>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
