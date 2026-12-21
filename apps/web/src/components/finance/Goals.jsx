// أهداف الادخار: كم جمعت لكل هدف، مع إيداع وسحب
import { useEffect, useState } from 'react';
import { Plus, Trash2, PiggyBank } from 'lucide-react';
import api from '../../utils/api.js';
import { money, dayLabel, todayKey, inputClass } from '../../utils/finance.js';

export default function Goals({ run }) {
  const [goals, setGoals] = useState(null);
  const [title, setTitle] = useState('');
  const [target, setTarget] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const load = () => api.get('/finance/goals').then(({ data }) => setGoals(data));
  useEffect(() => { load(); }, []);

  const add = async (e) => {
    e.preventDefault();
    const ok = await run(api.post('/finance/goals', { title, target: target ? Number(target) : null, target_date: targetDate || null }), load);
    if (ok) { setTitle(''); setTarget(''); setTargetDate(''); }
  };

  if (!goals) return <div className="glass rounded-xl p-6 text-center text-white/50 text-sm">جاري التحميل…</div>;
  const total = goals.reduce((t, g) => t + g.saved, 0);

  return (
    <div className="space-y-4">
      <div className="glass rounded-xl px-4 py-3 flex items-center justify-between gap-2">
        <span className="text-sm text-white/60 flex items-center gap-2"><PiggyBank size={16} className="text-brand" /> مجموع ادخارك</span>
        <span className="font-bold tabular text-brand text-lg">{money(total)}</span>
      </div>

      <form onSubmit={add} className="glass rounded-xl p-4 grid grid-cols-2 md:grid-cols-4 gap-2">
        <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="هدف جديد (مثال: سيارة)" className={`${inputClass} col-span-2 md:col-span-1`} />
        <input value={target} onChange={(e) => setTarget(e.target.value)} type="number" min="0" step="any" inputMode="decimal" placeholder="المبلغ المطلوب (اختياري)" className={`${inputClass} tabular`} />
        <input value={targetDate} onChange={(e) => setTargetDate(e.target.value)} type="date" title="متى تبي توصله (اختياري)" className={inputClass} />
        <button className="btn-primary rounded-lg text-sm flex items-center justify-center gap-1.5 h-11 col-span-2 md:col-span-1"><Plus size={15} /> أضف الهدف</button>
      </form>

      {goals.length === 0 ? (
        <div className="glass rounded-xl p-8 text-center text-white/50 text-sm">ما فيه أهداف بعد.</div>
      ) : (
        <div className="grid md:grid-cols-2 gap-3">
          {goals.map((g) => <GoalCard key={g.id} goal={g} run={run} reload={load} />)}
        </div>
      )}
    </div>
  );
}

// كم لازم تحط شهرياً لتوصل الهدف في موعده
function monthlyNeed(goal) {
  if (!goal.target || !goal.target_date || goal.saved >= goal.target) return null;
  const now = new Date();
  const [y, m] = goal.target_date.split('-').map(Number);
  const months = (y - now.getFullYear()) * 12 + (m - 1 - now.getMonth()) + 1;
  return months > 0 ? (goal.target - goal.saved) / months : null;
}

function GoalCard({ goal, run, reload }) {
  const [amount, setAmount] = useState('');
  const pct = goal.target ? Math.min(100, Math.round((goal.saved / goal.target) * 100)) : null;
  const need = monthlyNeed(goal);

  const move = async (sign) => {
    if (!amount) return;
    if (await run(api.post(`/finance/goals/${goal.id}/moves`, { amount: sign * Number(amount), date: todayKey() }), reload)) setAmount('');
  };

  return (
    <div className="glass rounded-xl p-4 space-y-3 min-w-0">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-semibold text-sm truncate">{goal.title}</h3>
          {goal.target_date && <div className="text-xs text-white/45">الموعد {dayLabel(goal.target_date)}</div>}
        </div>
        <button onClick={() => confirm(`حذف هدف "${goal.title}" وكل حركاته؟`) && run(api.delete(`/finance/goals/${goal.id}`), reload)} className="w-10 h-10 shrink-0 flex items-center justify-center rounded-lg text-white/30 hover:text-rose-400" aria-label="حذف">
          <Trash2 size={16} />
        </button>
      </div>

      <div>
        <div className="flex justify-between text-xs mb-1.5">
          <span className="font-bold tabular text-brand">{money(goal.saved)}</span>
          {goal.target && <span className="tabular text-white/55">{pct}% من {money(goal.target)}</span>}
        </div>
        {goal.target && (
          <div className="h-2 bg-white/5 rounded-full overflow-hidden">
            <div className="h-full progress-fill rounded-full" style={{ width: `${pct}%` }} />
          </div>
        )}
        {need && <div className="text-xs text-white/45 mt-1.5">توصله في موعده إذا حطيت {money(Math.ceil(need))} كل شهر</div>}
      </div>

      <div className="flex gap-2">
        <input value={amount} onChange={(e) => setAmount(e.target.value)} type="number" min="0" step="any" inputMode="decimal" placeholder="مبلغ" className={`${inputClass} flex-1 tabular`} />
        <button onClick={() => move(1)} className="h-11 text-sm px-4 rounded-lg bg-brand/15 text-brand-300 hover:bg-brand/25">إيداع</button>
        <button onClick={() => move(-1)} className="h-11 text-sm px-4 rounded-lg bg-white/5 hover:bg-white/10">سحب</button>
      </div>
    </div>
  );
}
