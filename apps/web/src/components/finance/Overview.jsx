// ملخص الشهر: الأرقام، مواعيد الخطة، السلف، والصرف مقابل الميزانية
import { useState } from 'react';
import { TrendingUp, TrendingDown, PiggyBank, Check, X, Undo2, HandCoins, Pencil, ChevronDown, CalendarRange } from 'lucide-react';
import api from '../../utils/api.js';
import Forecast from './Forecast.jsx';
import FinanceSetup, { isFirstTime } from './FinanceSetup.jsx';
import { EXPENSE_CATEGORIES, money, dayLabel, daysFrom, todayKey, monthKey, inputClass } from '../../utils/finance.js';

const KIND = {
  income: { icon: TrendingUp, color: 'text-emerald-400', action: 'وصل' },
  expense: { icon: TrendingDown, color: 'text-rose-400', action: 'دفعت' },
  saving: { icon: PiggyBank, color: 'text-brand', action: 'ادخرت' }
};

export default function Overview({ summary, month, run, goTo }) {
  const { categories, debts, budget } = summary;
  const plan = summary.planView || summary.plan;
  const today = todayKey();
  // أول مرة: ما فيه خطة ولا عمليات، فنسأله عن راتبه والتزاماته بدل ما نعرض أصفار
  if (isFirstTime(summary, month)) return <FinanceSetup run={run} goTo={goTo} />;

  return (
    <div className="space-y-4">
      <Hero budget={budget} month={month} />


      <Breakdown budget={budget} />

      <div className="grid lg:grid-cols-5 gap-3">
        <section className="glass rounded-xl p-4 lg:col-span-3 min-w-0">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-semibold text-sm">خطة الشهر</h2>
            <button onClick={() => goTo('plan')} className="min-h-10 px-2 -my-2 -me-2 text-xs text-brand hover:underline">تعديل الخطة</button>
          </div>
          {plan.length === 0 ? (
            <p className="text-sm text-white/50 py-3">
              ما فيه خطة بعد. أضف راتبك وموعده والفواتير الثابتة من تبويب "الدخل والالتزامات".
            </p>
          ) : (
            <div className="space-y-1">
              {plan.map((item) => <PlanRow key={item.id} item={item} month={month} today={today} run={run} />)}
            </div>
          )}
        </section>

        <section className="glass rounded-xl p-4 lg:col-span-2 min-w-0">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-semibold text-sm flex items-center gap-2"><HandCoins size={16} className="text-brand" /> السلف</h2>
            <button onClick={() => goTo('debts')} className="min-h-10 px-2 -my-2 -me-2 text-xs text-brand hover:underline">التفاصيل</button>
          </div>
          {debts.open === 0 ? (
            <p className="text-sm text-white/50 py-3">ما فيه سلف مفتوحة.</p>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-lg bg-white/[0.03] p-3">
                <div className="text-xs text-white/50">لك عند الناس</div>
                <div className="font-bold tabular text-emerald-400 mt-1">{money(debts.lent)}</div>
              </div>
              <div className="rounded-lg bg-white/[0.03] p-3">
                <div className="text-xs text-white/50">عليك للناس</div>
                <div className="font-bold tabular text-rose-400 mt-1">{money(debts.borrowed)}</div>
              </div>
            </div>
          )}
        </section>
      </div>

      <Budgets categories={categories} run={run} />

      <Upcoming />
    </div>
  );
}

// الرقم الأهم: كم باقي لك، وكم تقدر تصرف باليوم لين آخر الشهر
function Hero({ budget, month }) {
  const now = new Date();
  const current = month === monthKey(now);
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const daysLeft = daysInMonth - now.getDate() + 1;
  const remaining = budget.remaining;
  const daily = current && remaining > 0 ? Math.floor(remaining / daysLeft) : null;
  const income = budget.income.total;
  const used = budget.expenses.total + budget.saving.total;
  const ratio = income > 0 ? Math.min(1, used / income) : used > 0 ? 1 : 0;
  const bar = ratio >= 1 ? 'bg-rose-500' : ratio > 0.85 ? 'bg-amber-400' : 'progress-fill';

  return (
    <section className="glass rounded-3xl p-5">
      <div className="text-sm text-white/55">{current ? 'باقي لك هالشهر' : 'المتبقي في هالشهر'}</div>
      <div className={`text-4xl font-bold tabular mt-1 ${remaining < 0 ? 'text-rose-300' : ''}`}>{money(remaining)}</div>
      {daily !== null && (
        <p className="text-[15px] text-white/70 mt-1.5">
          يعني تقدر تصرف تقريباً <b className="text-white tabular">{money(daily)}</b> باليوم لين آخر الشهر ({daysLeft} يوم)
        </p>
      )}
      {remaining < 0 && <p className="text-[15px] text-rose-300 mt-1.5">مصاريفك وادخارك أكثر من دخلك هالشهر.</p>}
      {income > 0 && (
        <div className="mt-4">
          <div className="h-2.5 bg-white/[0.06] rounded-full overflow-hidden">
            <div className={`h-full rounded-full ${bar}`} style={{ width: `${ratio * 100}%` }} />
          </div>
          <div className="text-xs text-white/45 mt-1.5">راح {Math.round(ratio * 100)}% من دخلك على المصاريف والادخار</div>
        </div>
      )}
      <div className="grid grid-cols-3 gap-2 mt-4">
        <Mini icon={TrendingUp} color="text-emerald-300" label="الدخل" value={budget.income.total}
          note={budget.income.received < budget.income.total ? `وصل ${money(budget.income.received)}` : 'وصل كله'} />
        <Mini icon={TrendingDown} color="text-rose-300" label="المصاريف" value={budget.expenses.total}
          note={budget.expenses.pending > 0 ? `باقي تدفع ${money(budget.expenses.pending)}` : 'دفعت كلها'} />
        <Mini icon={PiggyBank} color="text-brand-300" label="الادخار" value={budget.saving.total}
          note={budget.saving.planned > budget.saving.total ? `المخطط ${money(budget.saving.planned)}` : budget.saving.total ? 'انحط' : 'ما فيه'} />
      </div>
    </section>
  );
}

function Mini({ icon: Icon, color, label, value, note }) {
  return (
    <div className="rounded-2xl bg-white/[0.03] p-2.5 min-w-0">
      <div className="flex items-center gap-1 text-xs text-white/55"><Icon size={13} className={color} /> {label}</div>
      {/* الرقم كامل دايم: لو ما فيه مكان في عرض الجوال (ثلاث بطاقات جنب بعض) تنزل العملة سطر */}
      <div className={`flex flex-wrap items-baseline gap-x-1 text-[15px] font-bold tabular mt-1 ${color}`}>
        <span>{money(value).replace(/ ر\.س$/, '')}</span><span className="text-[11px] font-normal opacity-70">ر.س</span>
      </div>
      <div className="text-xs leading-tight text-white/45 mt-0.5">{note}</div>
    </div>
  );
}

// الشهور الجاية والسلف، مطوية عشان ما تزحم الملخص
function Upcoming() {
  const [open, setOpen] = useState(false);
  return (
    <section className="glass rounded-2xl p-4">
      <button onClick={() => setOpen(!open)} className="w-full min-h-10 -my-2 flex items-center justify-between text-[15px] font-semibold" aria-expanded={open}>
        <span className="flex items-center gap-2"><CalendarRange size={17} className="text-brand-300" /> الشهور الجاية</span>
        <ChevronDown size={18} className={`text-white/50 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <div className="mt-4"><Forecast /></div>}
    </section>
  );
}

// كيف انحسب المتبقي: كل بند بمبلغه، و✓ للي وصل أو اندفع
function Breakdown({ budget }) {
  const [open, setOpen] = useState(false);
  const parts = [
    { title: 'الدخل', color: 'text-emerald-400', part: budget.income },
    { title: 'المصاريف', color: 'text-rose-400', part: budget.expenses },
    { title: 'الادخار (اللي انحط فعلاً)', color: 'text-brand', part: budget.saving },
  ];
  return (
    <section className="glass rounded-xl p-4">
      <button onClick={() => setOpen(!open)} className="w-full min-h-10 -my-2 flex items-center justify-between text-sm font-semibold">
        <span>كيف انحسب المتبقي</span>
        <span className="text-xs text-brand">{open ? 'إخفاء' : 'عرض البنود'}</span>
      </button>
      {open && (
        <div className="grid md:grid-cols-3 gap-4 mt-3">
          {parts.map(({ title, color, part }) => (
            <div key={title} className="min-w-0">
              <div className={`text-xs mb-1.5 ${color}`}>{title} · {money(part.total)}</div>
              {part.lines.length === 0 && <div className="text-xs text-white/40">لا شيء</div>}
              {part.lines.map((l, i) => (
                <div key={i} className="flex items-center justify-between gap-2 text-[13px] py-0.5">
                  <span className={`truncate ${l.done ? 'text-white/55' : ''}`}>
                    {l.done && <Check size={11} className="inline text-brand ml-1" />}
                    {l.title}
                    {l.from_last_month && <span className="text-xs text-white/40"> · من الشهر الماضي</span>}
                  </span>
                  <span className="tabular text-white/75 shrink-0">{money(l.amount)}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}


function PlanRow({ item, month: viewMonth, today, run }) {
  const month = item.period || viewMonth;
  const { icon: Icon, color, action } = KIND[item.kind];
  const [confirming, setConfirming] = useState(false);
  const [amount, setAmount] = useState(String(item.amount));
  const [busy, setBusy] = useState(false);
  const late = !item.done && item.due && item.due < today ? daysFrom(item.due, today) : 0;

  const complete = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    let duplicate = false;
    const request = api.post(`/finance/plan/${item.id}/done`, { month, amount: Number(amount), date: today })
      .catch((err) => { duplicate = err.response?.status === 409; throw err; });
    const ok = await run(request);
    // 409: البند مسجل من قبل. الرسالة طلعت، نقفل النموذج ونحدّث الملخص
    if (ok || duplicate) setConfirming(false);
    if (duplicate) await run(Promise.resolve());
    setBusy(false);
  };
  const undo = async () => {
    if (busy || !confirm(`إلغاء تسجيل "${item.title}" لهذا الشهر؟`)) return;
    setBusy(true);
    await run(api.delete(`/finance/plan/${item.id}/done`, { params: { month } }));
    setBusy(false);
  };

  return (
    <div className={`rounded-lg px-2.5 py-2 ${late ? 'bg-rose-500/[0.06]' : 'hover:bg-white/[0.03]'}`}>
      <div className="flex items-center gap-2.5">
        <Icon size={16} className={`${color} shrink-0`} />
        <div className="flex-1 min-w-0">
          <div className={`text-sm truncate ${item.done ? 'text-white/50 line-through' : ''}`}>{item.title}</div>
          <div className={`text-xs ${late ? 'text-rose-400' : 'text-white/45'}`}>
            {item.done ? `سُجّل ${dayLabel(item.done.date)}${item.done.matched ? ' (عملية مسجلة)' : ''}` : dayLabel(item.due)}
            {late > 0 && ` · متأخر ${late} يوم`}
            {item.next_month && item.period !== viewMonth && ' · من الشهر الماضي'}
            {item.kind === 'saving' && item.goal_title && ` · ${item.goal_title}`}
            {item.debt_id && !item.done && ` · باقي ${money(item.debt_remaining)}`}
          </div>
        </div>
        <span className="text-sm tabular text-white/80 shrink-0">{money(item.done ? item.done.amount : item.amount)}</span>
        {item.done?.matched ? (
          <span className="w-10 flex justify-center shrink-0 text-brand" title="تغطيه عملية مسجلة بنفس المبلغ"><Check size={17} /></span>
        ) : item.done ? (
          <button onClick={undo} disabled={busy} className="w-10 h-10 -my-1.5 shrink-0 flex items-center justify-center rounded-lg text-brand hover:text-white disabled:opacity-40" aria-label="إلغاء التسجيل" title="إلغاء التسجيل"><Undo2 size={17} /></button>
        ) : (
          <button onClick={() => setConfirming(!confirming)} className="min-h-10 -my-1.5 text-sm px-3 rounded-lg bg-white/5 hover:bg-white/10 shrink-0">{action}</button>
        )}
      </div>
      {confirming && (
        <form onSubmit={complete} className="flex items-center gap-2 mt-2 pr-6">
          <span className="text-xs text-white/50">المبلغ</span>
          <input autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} type="number" min="0" step="any" inputMode="decimal" className={`${inputClass} w-28 text-base tabular`} />
          <button disabled={busy} className="w-11 h-11 shrink-0 flex items-center justify-center rounded-lg bg-brand/15 text-brand disabled:opacity-40" aria-label="تأكيد"><Check size={18} /></button>
          <button type="button" onClick={() => setConfirming(false)} className="w-11 h-11 shrink-0 flex items-center justify-center rounded-lg text-white/40" aria-label="إلغاء"><X size={18} /></button>
        </form>
      )}
    </div>
  );
}

function Budgets({ categories, run }) {
  const [adding, setAdding] = useState(false);
  const [category, setCategory] = useState('');
  const [amount, setAmount] = useState('');
  const unused = EXPENSE_CATEGORIES.filter((c) => !categories.some((x) => x.category === c && x.budget));

  const save = async (e) => {
    e.preventDefault();
    if (!category || !amount) return;
    if (await run(api.put('/finance/budgets', { category, amount: Number(amount) }))) { setAdding(false); setCategory(''); setAmount(''); }
  };

  return (
    <section className="glass rounded-xl p-4">
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-semibold text-sm">الصرف حسب الفئة</h2>
        <button onClick={() => setAdding(!adding)} className="min-h-10 px-2 -my-2 -me-2 text-xs text-brand hover:underline">حدد ميزانية</button>
      </div>
      {adding && (
        <form onSubmit={save} className="flex flex-wrap gap-2 mb-3">
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={`${inputClass} flex-1`}>
            <option value="">الفئة…</option>
            {unused.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <input value={amount} onChange={(e) => setAmount(e.target.value)} type="number" min="0" step="any" inputMode="decimal" placeholder="الحد الشهري" className={`${inputClass} w-32 tabular`} />
          <button className="btn-primary h-11 px-4 rounded-lg text-sm">حفظ</button>
        </form>
      )}
      {categories.length === 0 ? (
        <p className="text-sm text-white/50 py-2">ما فيه صرف مسجل هذا الشهر.</p>
      ) : (
        <div className="grid md:grid-cols-2 gap-x-6 gap-y-3">
          {categories.map((c) => <BudgetRow key={c.category} row={c} run={run} />)}
        </div>
      )}
    </section>
  );
}

function BudgetRow({ row, run }) {
  const [editing, setEditing] = useState(false);
  const [amount, setAmount] = useState(row.budget ? String(row.budget) : '');
  const ratio = row.budget ? row.spent / row.budget : 0;
  const bar = ratio > 1 ? 'bg-rose-500' : ratio > 0.8 ? 'bg-amber-400' : 'progress-fill';

  const save = async (e) => {
    e.preventDefault();
    if (await run(api.put('/finance/budgets', { category: row.category, amount: amount ? Number(amount) : null }))) setEditing(false);
  };

  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-2 text-sm mb-1.5">
        <span className="truncate">{row.category}</span>
        {editing ? (
          <form onSubmit={save} className="flex items-center gap-1">
            <input autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} type="number" min="0" step="any" inputMode="decimal" placeholder="بدون حد" className={`${inputClass} w-24 text-base tabular`} />
            <button className="w-10 h-10 flex items-center justify-center rounded-lg text-brand" aria-label="حفظ"><Check size={17} /></button>
          </form>
        ) : (
          <span className="flex items-center gap-1.5 shrink-0">
            <span className="tabular text-white/80">{money(row.spent)}</span>
            {row.budget && <span className="text-white/40 tabular text-xs">/ {money(row.budget)}</span>}
            <button onClick={() => setEditing(true)} className="w-10 h-10 -my-2.5 -me-2 flex items-center justify-center rounded-lg text-white/40 hover:text-white" aria-label="تعديل الميزانية"><Pencil size={15} /></button>
          </span>
        )}
      </div>
      {row.budget ? (
        <div className="h-1.5 bg-white/5 rounded-full overflow-hidden">
          <div className={`h-full rounded-full ${bar}`} style={{ width: `${Math.min(100, ratio * 100)}%` }} />
        </div>
      ) : null}
      {ratio > 1 && <div className="text-xs text-rose-400 mt-1">تجاوزت الميزانية بـ {money(row.spent - row.budget)}</div>}
    </div>
  );
}
