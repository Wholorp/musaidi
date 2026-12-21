// المالية: ملخص الشهر، العمليات، الخطة الثابتة، السلف، أهداف الادخار
import { useCallback, useEffect, useRef, useState } from 'react';
import { Wallet, ChevronRight, ChevronLeft, LayoutGrid, Receipt, CalendarClock, HandCoins, PiggyBank, RotateCw, Plus, Building2 } from 'lucide-react';
import api from '../utils/api.js';
import { useToast } from '../contexts/ToastContext.jsx';
import { monthKey, shiftMonth, monthLabel, errorText } from '../utils/finance.js';
import Overview from '../components/finance/Overview.jsx';
import Transactions from '../components/finance/Transactions.jsx';
import Plan from '../components/finance/Plan.jsx';
import Debts from '../components/finance/Debts.jsx';
import Goals from '../components/finance/Goals.jsx';
import EntrySheet from '../components/finance/EntrySheet.jsx';
import RealEstate from '../components/finance/RealEstate.jsx';
import { isFirstTime } from '../components/finance/FinanceSetup.jsx';
import PageHeader, { PrimaryAction } from '../components/ui/PageHeader.jsx';
import Tabs from '../components/ui/Tabs.jsx';

// الأقسام مجموعة: وش صار هالشهر، وش مخطط له، ووش عليك أو لك
const groups = [
  { label: 'الشهر', items: [
    { key: 'overview', label: 'الملخص', icon: LayoutGrid },
    { key: 'transactions', label: 'العمليات', icon: Receipt },
  ] },
  { label: 'التخطيط', items: [
    { key: 'plan', label: 'الخطة', icon: CalendarClock },
    { key: 'goals', label: 'الادخار', icon: PiggyBank },
  ] },
  { label: 'الالتزامات', items: [
    { key: 'debts', label: 'السلف', icon: HandCoins },
    { key: 'realestate', label: 'العقارات', icon: Building2 },
  ] },
];

export default function Finance() {
  const thisMonth = monthKey(new Date());
  const [tab, setTab] = useState('overview');
  const [month, setMonth] = useState(thisMonth);
  const [summary, setSummary] = useState(null);
  const [loadError, setLoadError] = useState('');
  // نافذة التسجيل: null مقفلة، {} جديدة، أو عملية للتعديل
  const [entry, setEntry] = useState(null);
  const toast = useToast();
  // رقم آخر طلب: لو تنقلت بين الشهور بسرعة، الرد القديم ما يغطي على الجديد
  const lastRequest = useRef(0);
  const shown = useRef(null);
  shown.current = summary;

  const reload = useCallback(() => {
    const id = ++lastRequest.current;
    return api.get('/finance/summary', { params: { month } })
      .then(({ data }) => {
        if (id !== lastRequest.current) return;
        setSummary(data);
        setLoadError('');
      })
      .catch((err) => {
        if (id !== lastRequest.current) return;
        // أول تحميل يطلع شاشة إعادة المحاولة، وبعدها تكفي رسالة
        if (shown.current) toast.error(errorText(err));
        else setLoadError(errorText(err));
      });
  }, [month]);

  useEffect(() => { setSummary(null); setLoadError(''); reload(); }, [reload]);

  // كل تعديل يرسل الطلب ثم يعيد تحميل الملخص. يرجع true عند النجاح.
  const run = useCallback(async (request, after = reload) => {
    try {
      await request;
      await after();
      return true;
    } catch (err) {
      toast.error(errorText(err));
      return false;
    }
  }, [reload]);

  const monthTabs = tab === 'overview' || tab === 'transactions';
  // زر التسجيل يختفي وقت أسئلة أول مرة
  const canRecord = tab === 'transactions' || (tab === 'overview' && summary && !isFirstTime(summary, month));

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      <PageHeader
        icon={Wallet}
        title="المالية"
        subtitle="كم باقي لك، ووين راحت فلوسك."
        action={canRecord && <PrimaryAction icon={Plus} onClick={() => setEntry({})}>سجّل عملية</PrimaryAction>}
      >
        <Tabs groups={groups} value={tab} onChange={setTab} label="أقسام المالية" />
      </PageHeader>

      {monthTabs && (
        <div className="glass rounded-xl p-2 flex items-center justify-between gap-2">
          <button onClick={() => setMonth(shiftMonth(month, -1))} className="w-11 h-11 flex items-center justify-center rounded-lg text-white/60 hover:text-white hover:bg-white/5" aria-label="الشهر السابق">
            <ChevronRight size={20} />
          </button>
          <div className="text-center min-w-0">
            <div className="font-semibold">{monthLabel(month)}</div>
            {month !== thisMonth && (
              <button onClick={() => setMonth(thisMonth)} className="min-h-10 px-2 text-xs text-brand hover:underline">ارجع لهذا الشهر</button>
            )}
          </div>
          <button onClick={() => setMonth(shiftMonth(month, 1))} className="w-11 h-11 flex items-center justify-center rounded-lg text-white/60 hover:text-white hover:bg-white/5" aria-label="الشهر التالي">
            <ChevronLeft size={20} />
          </button>
        </div>
      )}

      {monthTabs && !summary && loadError ? (
        <div className="glass rounded-xl p-6 text-center space-y-3">
          <p className="text-rose-300 text-sm">ما قدرنا نجيب ملخص الشهر. {loadError}</p>
          <button onClick={() => { setLoadError(''); reload(); }} className="btn-ghost h-11 px-5 rounded-lg text-sm inline-flex items-center gap-1.5">
            <RotateCw size={15} /> حاول مرة ثانية
          </button>
        </div>
      ) : monthTabs && !summary ? (
        <div className="glass rounded-xl p-6 text-center text-white/50 text-sm">جاري التحميل…</div>
      ) : (
        <>
          {tab === 'overview' && <Overview summary={summary} month={month} run={run} goTo={setTab} />}
          {tab === 'transactions' && <Transactions summary={summary} run={run} onAdd={() => setEntry({})} onEdit={setEntry} />}
          {tab === 'plan' && <Plan run={run} />}
          {tab === 'debts' && <Debts run={run} />}
          {tab === 'goals' && <Goals run={run} />}
          {tab === 'realestate' && <RealEstate run={run} />}
        </>
      )}

      <EntrySheet open={entry !== null} entry={entry} onClose={() => setEntry(null)} run={run} />
    </div>
  );
}
