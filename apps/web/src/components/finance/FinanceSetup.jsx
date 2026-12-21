// أول مرة يفتح المالية: ثلاث أسئلة بسيطة (الراتب، الالتزامات، الادخار) تبني له خطة الشهر،
// بدل ما يشوف أصفار ومصطلحات ما يعرفها.
import { useState } from 'react';
import { ArrowLeft, Check, Home, Zap, Smartphone, Wifi, Repeat, CreditCard, Plus, Briefcase, PiggyBank, Receipt } from 'lucide-react';
import api from '../../utils/api.js';
import { money, monthKey } from '../../utils/finance.js';

export const SKIP_KEY = 'fin_setup_skipped';

// أول مرة: ما فيه خطة ولا عمليات في الشهر الحالي، وما ضغط «تخطي»
export function isFirstTime(summary, month) {
  if (!summary) return false;
  let skipped = false;
  try { skipped = localStorage.getItem(SKIP_KEY) === '1'; } catch { /* التخزين مقفل */ }
  const plan = summary.planView || summary.plan || [];
  return !skipped && plan.length === 0 && summary.transactions.length === 0 && month === monthKey(new Date());
}

const BILLS = [
  { key: 'rent', title: 'الإيجار', category: 'سكن', icon: Home },
  { key: 'power', title: 'الكهرباء', category: 'فواتير', icon: Zap },
  { key: 'phone', title: 'الجوال', category: 'فواتير', icon: Smartphone },
  { key: 'net', title: 'الإنترنت', category: 'فواتير', icon: Wifi },
  { key: 'subs', title: 'اشتراكات', category: 'اشتراكات', icon: Repeat },
  { key: 'loan', title: 'قسط', category: 'أقساط', icon: CreditCard },
];
const PAYDAYS = [1, 25, 27, 28];
const num = (v) => Number(String(v).replace(/[٠-٩]/g, (c) => c.charCodeAt(0) - 0x0660).replace(/[٫,]/g, '.'));
const amountInput = 'h-12 px-3 rounded-xl bg-white/[0.04] border border-white/10 text-base tabular';

export default function FinanceSetup({ run, goTo }) {
  const [step, setStep] = useState(0);
  const [salary, setSalary] = useState('');
  const [payday, setPayday] = useState(27);
  const [bills, setBills] = useState({});
  const [other, setOther] = useState({ title: '', amount: '' });
  const [saving, setSaving] = useState('');
  const [busy, setBusy] = useState(false);

  const salaryValue = num(salary);
  const billList = [
    ...BILLS.filter((b) => num(bills[b.key]) > 0).map((b) => ({ title: b.title, category: b.category, amount: num(bills[b.key]) })),
    ...(other.title.trim() && num(other.amount) > 0 ? [{ title: other.title.trim(), category: 'أخرى', amount: num(other.amount) }] : []),
  ];
  const billTotal = billList.reduce((t, b) => t + b.amount, 0);
  const savingValue = num(saving) > 0 ? num(saving) : 0;
  const left = salaryValue > 0 ? salaryValue - billTotal - savingValue : null;

  const skip = () => {
    try { localStorage.setItem(SKIP_KEY, '1'); } catch { /* التخزين مقفل */ }
    goTo('transactions');
  };

  const finish = async () => {
    setBusy(true);
    const start_month = monthKey(new Date());
    const ok = await run((async () => {
      if (salaryValue > 0) {
        // الراتب اللي ينزل آخر الشهر يُصرف على الشهر اللي بعده
        await api.post('/finance/plan', { kind: 'income', title: 'الراتب', amount: salaryValue, category: 'راتب', day: payday, next_month: payday >= 20, start_month });
      }
      for (const b of billList) {
        await api.post('/finance/plan', { kind: 'expense', title: b.title, amount: b.amount, category: b.category, day: null, start_month });
      }
      if (savingValue > 0) {
        const { data } = await api.post('/finance/goals', { title: 'ادخار' });
        await api.post('/finance/plan', { kind: 'saving', title: 'ادخار شهري', amount: savingValue, goal_id: data.id, start_month });
      }
    })());
    setBusy(false);
    if (ok && !(salaryValue > 0 || billList.length || savingValue)) skip();
  };

  const steps = [
    {
      icon: Briefcase,
      title: 'كم دخلك بالشهر؟',
      subtitle: 'الراتب أو أي دخل ثابت. نحسب منه كم يبقى لك.',
      body: (
        <div className="space-y-4">
          <div className="flex items-baseline justify-center gap-2" dir="ltr">
            <input value={salary} onChange={(e) => setSalary(e.target.value)} inputMode="decimal" placeholder="0" aria-label="الدخل الشهري" autoFocus
              className="w-full max-w-[13rem] bg-transparent text-center text-5xl font-bold tabular outline-none !shadow-none !border-0 placeholder:text-white/20" />
            <span className="text-lg text-white/50">ر.س</span>
          </div>
          <div>
            <div className="text-sm text-white/60 mb-2">ينزل يوم كم؟</div>
            <div className="grid grid-cols-4 gap-2">
              {PAYDAYS.map((d) => (
                <button key={d} type="button" aria-pressed={payday === d} onClick={() => setPayday(d)}
                  className={`h-12 rounded-xl border text-base tabular ${payday === d ? 'bg-brand/15 border-brand/60' : 'bg-white/[0.03] border-white/10 text-white/70'}`}>
                  {d}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 mt-2 text-sm text-white/60">
              يوم ثاني:
              <input type="number" min="1" max="31" inputMode="numeric" value={PAYDAYS.includes(payday) ? '' : payday}
                onChange={(e) => { const d = Number(e.target.value); if (d >= 1 && d <= 31) setPayday(d); }}
                className="w-20 h-11 px-3 rounded-xl bg-white/[0.04] border border-white/10 text-base tabular" />
            </label>
            {payday >= 20 && <p className="text-xs text-white/45 mt-2">لأنه ينزل آخر الشهر، نحسبه لمصاريف الشهر اللي بعده.</p>}
          </div>
        </div>
      ),
    },
    {
      icon: Receipt,
      title: 'وش تدفع كل شهر؟',
      subtitle: 'اكتب مبلغ اللي عندك بس، والباقي اتركه فاضي.',
      body: (
        <div className="space-y-2">
          {BILLS.map(({ key, title, icon: Icon }) => (
            <label key={key} className="flex items-center gap-3 rounded-2xl bg-white/[0.03] border border-white/10 ps-3 pe-1.5 py-1.5">
              <Icon size={20} className="text-white/55 shrink-0" />
              <span className="flex-1 text-[15px]">{title}</span>
              <input value={bills[key] || ''} onChange={(e) => setBills({ ...bills, [key]: e.target.value })} inputMode="decimal" placeholder="المبلغ" aria-label={`مبلغ ${title}`} dir="ltr"
                className={`${amountInput} w-28 text-center`} />
            </label>
          ))}
          <div className="flex items-center gap-2 rounded-2xl bg-white/[0.03] border border-white/10 ps-3 pe-1.5 py-1.5">
            <Plus size={20} className="text-white/55 shrink-0" />
            <input value={other.title} onChange={(e) => setOther({ ...other, title: e.target.value })} placeholder="شي ثاني؟"
              className="flex-1 min-w-0 h-12 bg-transparent outline-none !shadow-none !border-0 text-[15px]" />
            <input value={other.amount} onChange={(e) => setOther({ ...other, amount: e.target.value })} inputMode="decimal" placeholder="المبلغ" dir="ltr"
              className={`${amountInput} w-28 text-center`} />
          </div>
          {billTotal > 0 && <p className="text-sm text-white/60 pt-1">المجموع <b className="tabular text-white">{money(billTotal)}</b> بالشهر</p>}
        </div>
      ),
    },
    {
      icon: PiggyBank,
      title: 'تبي تدخر كل شهر؟',
      subtitle: 'اختياري. نذكرك تحطه أول ما ينزل الراتب.',
      body: (
        <div className="space-y-4">
          <div className="flex items-baseline justify-center gap-2" dir="ltr">
            <input value={saving} onChange={(e) => setSaving(e.target.value)} inputMode="decimal" placeholder="0" aria-label="الادخار الشهري"
              className="w-full max-w-[13rem] bg-transparent text-center text-5xl font-bold tabular outline-none !shadow-none !border-0 placeholder:text-white/20" />
            <span className="text-lg text-white/50">ر.س</span>
          </div>
          {left !== null && (
            <div className={`rounded-2xl p-4 text-center ${left < 0 ? 'bg-rose-500/10 text-rose-200' : 'bg-white/[0.04]'}`}>
              <div className="text-sm text-white/60">يبقى لك للمصاريف اليومية</div>
              <div className="text-2xl font-bold tabular mt-1">{money(left)}</div>
              {left > 0 && <div className="text-sm text-white/55 mt-1">تقريباً {money(Math.floor(left / 30))} باليوم</div>}
              {left < 0 && <div className="text-sm mt-1">التزاماتك أكثر من دخلك</div>}
            </div>
          )}
        </div>
      ),
    },
  ];

  const current = steps[step];
  const Icon = current.icon;
  const last = step === steps.length - 1;

  return (
    <section className="glass rounded-3xl p-5 space-y-5">
      <div className="flex items-center gap-2" aria-hidden>
        {steps.map((_, i) => <span key={i} className={`h-1.5 flex-1 rounded-full ${i <= step ? 'bg-brand' : 'bg-white/10'}`} />)}
      </div>
      <div>
        <div className="w-11 h-11 rounded-2xl bg-brand/15 text-brand-300 flex items-center justify-center"><Icon size={22} /></div>
        <h2 className="text-2xl font-bold mt-3">{current.title}</h2>
        <p className="text-[15px] text-white/55 mt-1">{current.subtitle}</p>
      </div>
      {current.body}
      <div className="space-y-2 pt-1">
        <button
          onClick={() => (last ? finish() : setStep(step + 1))}
          disabled={busy}
          className="btn-primary w-full h-12 rounded-xl text-base flex items-center justify-center gap-2"
        >
          {busy ? 'لحظة…' : last ? <><Check size={18} /> خلصنا</> : <>التالي <ArrowLeft size={18} /></>}
        </button>
        <div className="flex justify-between">
          {step > 0 ? <button onClick={() => setStep(step - 1)} className="h-11 px-2 text-sm text-white/55">رجوع</button> : <span />}
          <button onClick={skip} className="h-11 px-2 text-sm text-white/55">تخطي، بسجل مصاريفي بس</button>
        </div>
      </div>
    </section>
  );
}
