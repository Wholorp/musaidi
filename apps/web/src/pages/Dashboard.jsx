import { useEffect, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { Plus, ArrowLeft, AlertCircle, CalendarDays, Sun, Wallet, Building2 } from 'lucide-react';
import api from '../utils/api.js';
import { money, monthKey } from '../utils/finance.js';
import PageHeader, { PrimaryAction } from '../components/ui/PageHeader.jsx';
import { Link } from 'react-router-dom';
import useTasks from '../hooks/useTasks.js';
import TaskCard from '../components/TaskCard.jsx';
import TaskDetail from '../components/TaskDetail.jsx';
import TaskForm from '../components/TaskForm.jsx';
import QuickAdd from '../components/QuickAdd.jsx';
import { useAuth } from '../contexts/AuthContext.jsx';
import { byDue } from '../utils/tasks.js';
import { dayKey } from '../utils/due.js';
import { defaultTaskType, firstName, greeting } from '../utils/user.js';

export default function Dashboard() {
  const { user } = useAuth();
  const { tasks, loading, toggle, create, fetch, archive, update } = useTasks();
  const [showForm, setShowForm] = useState(false);
  const [selected, setSelected] = useState(null);

  // اليوم مقسوم: المتأخر أولاً لأنه أهم شي، ثم اليوم وبكرة وباقي الأسبوع.
  const open = tasks.filter((t) => t.status !== 'completed' && t.due_date).sort(byDue);
  const now = new Date();
  const todayKey = dayKey(now);
  const tomorrowKey = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  const weekKey = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7));
  const groups = [
    { key: 'late', title: 'متأخرة', tone: 'text-rose-400', items: open.filter((t) => t.due_date.slice(0, 10) < todayKey) },
    { key: 'today', title: 'اليوم', tone: 'text-brand', items: open.filter((t) => t.due_date.slice(0, 10) === todayKey) },
    { key: 'tomorrow', title: 'بكرة', tone: '', items: open.filter((t) => t.due_date.slice(0, 10) === tomorrowKey) },
    { key: 'week', title: 'هذا الأسبوع', tone: '', items: open.filter((t) => t.due_date.slice(0, 10) > tomorrowKey && t.due_date.slice(0, 10) <= weekKey) },
  ].filter((g) => g.items.length);
  const snooze = (t, due) => update(t.id, { due_date: due });
  const count = (key) => groups.find((g) => g.key === key)?.items.length || 0;

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <PageHeader
        title={`${greeting()} ${firstName(user)}`.trim()}
        subtitle="هذا يومك باختصار."
        action={<PrimaryAction icon={Plus} onClick={() => setShowForm(true)}>مهمة جديدة</PrimaryAction>}
      />

      {/* نظرة سريعة: المهام أولاً، ثم الفلوس والإيجارات لو يستخدمها */}
      <div className="grid grid-cols-3 lg:flex gap-2.5">
        <StatCard icon={AlertCircle} label="متأخرة" value={count('late')} tone={count('late') ? 'text-rose-300' : ''} />
        <StatCard icon={Sun} label="اليوم" value={count('today')} />
        <StatCard icon={CalendarDays} label="هالأسبوع" value={count('tomorrow') + count('week')} />
        <MoneyCards />
      </div>


      <QuickAdd />

      <section>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">يومك</h2>
          <Link to="/tasks" className="text-sm text-brand hover:text-brand-300 flex items-center gap-1 py-2 px-1">
            الكل <ArrowLeft size={12} />
          </Link>
        </div>

        {loading ? (
          <div className="glass rounded-xl p-6 text-center text-white/50 text-sm">جاري التحميل…</div>
        ) : groups.length === 0 ? (
          <div className="glass rounded-2xl p-10 text-center">
            <p className="text-white/70 text-base font-semibold">ما عندك شي هذا الأسبوع</p>
            <p className="text-white/50 mt-2 text-sm leading-relaxed">اكتب مهمتك في السطر اللي فوق، أو أرسلها للبوت على الواتساب.</p>
          </div>
        ) : (
          <div className="space-y-5">
            {groups.map((g) => (
              <div key={g.key}>
                <h3 className={`text-sm font-semibold mb-2 ${g.tone}`}>
                  {g.title} <span className="tabular text-white/40 font-normal">{g.items.length}</span>
                </h3>
                <div className="grid md:grid-cols-2 gap-3">
                  {g.items.map((t) => (
                    <TaskCard key={t.id} task={t} showType onToggle={toggle} onArchive={(tt) => archive(tt.id)} onSnooze={snooze} onOpen={setSelected} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {showForm && (
        <TaskForm
          defaultType={defaultTaskType(user)}
          onClose={() => setShowForm(false)}
          onSubmit={async (p) => { await create(p); setShowForm(false); }}
        />
      )}

      <AnimatePresence>
        {selected && (
          <TaskDetail
            task={selected}
            onClose={() => setSelected(null)}
            onUpdated={(u) => { setSelected(u); fetch(); }}
            onDeleted={() => { setSelected(null); fetch(); }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

// كم باقي هالشهر، والإيجارات المتأخرة. ما تطلع إلا لو فيه بيانات
function MoneyCards() {
  const [budget, setBudget] = useState(null);
  const [rent, setRent] = useState(null);
  useEffect(() => {
    api.get('/finance/summary', { params: { month: monthKey(new Date()) } })
      .then(({ data }) => { if (data?.budget && (data.budget.income?.total || data.budget.expenses?.total)) setBudget(data.budget); })
      .catch(() => {});
    api.get('/finance/realestate')
      .then(({ data }) => { if (data?.properties?.some((p) => p.units?.length)) setRent(data.totals); })
      .catch(() => {});
  }, []);
  return (
    <>
      {budget && (
        <StatCard to="/finance" icon={Wallet} label="باقي هالشهر" value={money(budget.remaining)} tone={budget.remaining < 0 ? 'text-rose-300' : ''} wide />
      )}
      {rent && (
        <StatCard to="/finance" icon={Building2} label={rent.overdue_count ? 'إيجارات متأخرة' : 'محصّل من الإيجار'} value={money(rent.overdue_count ? rent.overdue : rent.collected_month)} tone={rent.overdue_count ? 'text-rose-300' : ''} wide />
      )}
    </>
  );
}

function StatCard({ icon: Icon, label, value, tone = '', to, wide = false }) {
  const Box = to ? Link : 'div';
  return (
    <Box to={to} className={`glass rounded-2xl p-3.5 block lg:flex-1 ${wide ? 'col-span-3 sm:col-span-1' : ''} ${to ? 'hover:border-brand/30 transition' : ''}`}>
      <Icon className="text-brand-300/80 mb-2" size={18} strokeWidth={1.75} />
      <div className={`text-2xl font-bold tabular ${tone}`}>{value}</div>
      <div className="text-sm text-white/55 mt-0.5">{label}</div>
    </Box>
  );
}
