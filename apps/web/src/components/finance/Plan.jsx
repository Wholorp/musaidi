// الخطة الثابتة: الدخل ومواعيده، الالتزامات الشهرية، والادخار الشهري
import { useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, TrendingUp, TrendingDown, PiggyBank, X, Save } from 'lucide-react';
import api from '../../utils/api.js';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, money, dayLabel, monthKey, monthLabel, inputClass } from '../../utils/finance.js';

const GROUPS = [
  { kind: 'income', label: 'الدخل', hint: 'الراتب وأي دخل له موعد', icon: TrendingUp, color: 'text-emerald-400' },
  { kind: 'expense', label: 'الالتزامات الثابتة', hint: 'إيجار، فواتير، أقساط، اشتراكات', icon: TrendingDown, color: 'text-rose-400' },
  { kind: 'saving', label: 'الادخار الشهري', hint: 'مبلغ تحطه كل شهر في هدف', icon: PiggyBank, color: 'text-brand' }
];

const EMPTY = { kind: 'income', title: '', amount: '', category: '', day: '', once: false, once_date: '', goal_id: '', next_month: false };

export default function Plan({ run }) {
  const [items, setItems] = useState(null);
  const [goals, setGoals] = useState([]);
  const [form, setForm] = useState(null);

  const load = () => Promise.all([api.get('/finance/plan'), api.get('/finance/goals')])
    .then(([p, g]) => { setItems(p.data); setGoals(g.data); });
  useEffect(() => { load(); }, []);

  const thisMonth = monthKey(new Date());
  const remove = (item) =>
    confirm(item.once_date ? `حذف "${item.title}"؟` : `إيقاف "${item.title}" من هذا الشهر؟ الشهور السابقة تبقى كما هي.`) &&
    run(api.delete(`/finance/plan/${item.id}`, { params: { month: thisMonth } }), load);

  if (!items) return <div className="glass rounded-xl p-6 text-center text-white/50 text-sm">جاري التحميل…</div>;

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center gap-3">
        <p className="text-sm text-white/50">اللي يتكرر كل شهر أو له موعد. يظهر في ملخص كل شهر وتعلّم عليه لما يصير، والبوت يذكرك بمواعيده.</p>
        <button onClick={() => setForm(EMPTY)} className="btn-primary h-11 px-4 rounded-lg flex items-center gap-2 text-sm shrink-0">
          <Plus size={15} /> بند جديد
        </button>
      </div>

      {form && <PlanForm initial={form} goals={goals} onClose={() => setForm(null)} run={run} reload={load} />}

      <div className="grid lg:grid-cols-3 gap-3">
        {GROUPS.map(({ kind, label, hint, icon: Icon, color }) => {
          const list = items.filter((i) => i.kind === kind && (!i.once_date || i.once_date.slice(0, 7) >= thisMonth));
          return (
            <section key={kind} className="glass rounded-xl p-4 min-w-0">
              <h2 className="font-semibold text-sm flex items-center gap-2"><Icon size={16} className={color} /> {label}</h2>
              <p className="text-xs text-white/40 mt-0.5 mb-3">{hint}</p>
              {list.length === 0 && <div className="text-xs text-white/40 py-2">لا بنود.</div>}
              <div className="space-y-1">
                {list.map((item) => (
                  <div key={item.id} className="flex items-center gap-2 px-2 py-2 rounded-md hover:bg-white/[0.03]">
                    <div className="flex-1 min-w-0">
                      <div className="text-sm truncate">{item.title}</div>
                      <div className="text-xs text-white/45 truncate">
                        {item.once_date ? `مرة وحدة · ${dayLabel(item.once_date)}` : item.day ? `كل شهر يوم ${item.day}` : 'كل شهر · بدون موعد'}
                        {item.category && ` · ${item.category}`}
                        {item.goal_title && ` · ${item.goal_title}`}
                        {item.debt_id && ' · قسط سلفة، يُعدَّل من السلف'}
                        {Boolean(item.next_month) && ' · يُحسب للشهر الجاي'}
                        {item.start_month > thisMonth && ` · يبدأ ${monthLabel(item.start_month)}`}
                      </div>
                    </div>
                    <span className="text-sm tabular text-white/80 shrink-0">{money(item.amount)}</span>
                    {!item.debt_id && <button
                      onClick={() => setForm({ ...EMPTY, ...item, amount: String(item.amount), day: item.day ?? '', once: Boolean(item.once_date), once_date: item.once_date || '', goal_id: item.goal_id ?? '', category: item.category || '', next_month: Boolean(item.next_month) })}
                      className="w-10 h-10 shrink-0 flex items-center justify-center rounded-lg text-white/30 hover:text-white" aria-label="تعديل"
                    >
                      <Pencil size={16} />
                    </button>}
                    <button onClick={() => remove(item)} className="w-10 h-10 shrink-0 flex items-center justify-center rounded-lg text-white/30 hover:text-rose-400" aria-label="حذف"><Trash2 size={16} /></button>
                  </div>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function PlanForm({ initial, goals, onClose, run, reload }) {
  const [f, setF] = useState(initial);
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const categories = f.kind === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;

  const submit = async (e) => {
    e.preventDefault();
    const body = {
      kind: f.kind,
      title: f.title,
      amount: Number(f.amount),
      category: f.kind === 'saving' ? null : f.category || null,
      day: f.once || f.day === '' ? null : Number(f.day),
      once_date: f.once ? f.once_date : null,
      goal_id: f.kind === 'saving' ? Number(f.goal_id) || null : null,
      next_month: f.kind === 'income' && !f.once && f.next_month
    };
    const request = f.id ? api.put(`/finance/plan/${f.id}`, body) : api.post('/finance/plan', { ...body, start_month: monthKey(new Date()) });
    if (await run(request, reload)) onClose();
  };

  return (
    <form onSubmit={submit} className="glass rounded-xl p-4 space-y-3 border-brand/20">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-sm">{f.id ? 'تعديل البند' : 'بند جديد'}</h3>
        <button type="button" onClick={onClose} className="w-10 h-10 -my-2 -me-2 flex items-center justify-center rounded-lg text-white/50 hover:text-white" aria-label="إغلاق"><X size={20} /></button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {GROUPS.map(({ kind, label }) => (
          <button key={kind} type="button" onClick={() => set({ kind, category: '' })}
            className={`min-h-11 px-3 rounded-lg text-sm border transition ${f.kind === kind ? 'bg-brand/10 border-brand/40 text-white' : 'border-white/8 text-white/55'}`}>
            {label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        <input required value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder={f.kind === 'income' ? 'مثال: الراتب' : f.kind === 'expense' ? 'مثال: الإيجار' : 'مثال: ادخار شهري'} className={`${inputClass} col-span-2 md:col-span-1`} />
        <input required value={f.amount} onChange={(e) => set({ amount: e.target.value })} type="number" min="0" step="any" inputMode="decimal" placeholder="المبلغ" className={`${inputClass} tabular`} />
        {f.kind === 'saving' ? (
          <select required value={f.goal_id} onChange={(e) => set({ goal_id: e.target.value })} className={inputClass}>
            <option value="">في أي هدف؟</option>
            {goals.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}
          </select>
        ) : (
          <select value={f.category} onChange={(e) => set({ category: e.target.value })} className={inputClass}>
            <option value="">الفئة…</option>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        )}
        {f.once ? (
          <input required type="date" value={f.once_date} onChange={(e) => set({ once_date: e.target.value })} className={`${inputClass} col-span-2 md:col-span-1`} />
        ) : (
          <input value={f.day} onChange={(e) => set({ day: e.target.value })} type="number" min="1" max="31" inputMode="numeric" placeholder="يوم كم في الشهر؟" className={`${inputClass} tabular col-span-2 md:col-span-1`} />
        )}
      </div>
      {f.kind === 'saving' && goals.length === 0 && <p className="text-xs text-amber-400">أنشئ هدف ادخار أول من تبويب "الادخار".</p>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="min-h-11 flex items-center gap-2 text-sm text-white/70">
          <input type="checkbox" checked={f.once} onChange={(e) => set({ once: e.target.checked })} className="w-5 h-5 accent-brand shrink-0" />
          مرة وحدة بتاريخ محدد (مثل دفعة مشروع)
        </label>
        {f.kind === 'income' && !f.once && (
          <label className="min-h-11 flex items-center gap-2 text-sm text-white/70">
            <input type="checkbox" checked={f.next_month} onChange={(e) => set({ next_month: e.target.checked })} className="w-5 h-5 accent-brand shrink-0" />
            يُحسب للشهر الجاي (مثل الراتب يوم 27)
          </label>
        )}
        <button className="btn-primary h-11 px-5 rounded-lg text-sm flex items-center gap-2"><Save size={15} /> حفظ</button>
      </div>
    </form>
  );
}
