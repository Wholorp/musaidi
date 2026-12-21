// عمليات الشهر: ما وصلك وما صرفته، مجمعة باليوم. اضغط أي عملية تعدلها أو تحذفها.
import { Plus, MessageCircle, CalendarClock, MessageSquareText, MoreHorizontal } from 'lucide-react';
import QuickEntry from './QuickEntry.jsx';
import { CATEGORY_ICONS } from './EntrySheet.jsx';
import { money, dayLabel } from '../../utils/finance.js';

export default function Transactions({ summary, run, onAdd, onEdit }) {
  const byDate = new Map();
  for (const t of summary.transactions) byDate.set(t.date, [...(byDate.get(t.date) || []), t]);
  const sum = (kind) => summary.transactions.filter((t) => t.kind === kind).reduce((total, t) => total + t.amount, 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5">
        <div className="glass rounded-2xl p-3.5">
          <div className="text-sm text-white/55">صرفت هالشهر</div>
          <div className="text-xl font-bold tabular text-rose-300 mt-0.5">{money(sum('expense'))}</div>
        </div>
        <div className="glass rounded-2xl p-3.5">
          <div className="text-sm text-white/55">وصلك هالشهر</div>
          <div className="text-xl font-bold tabular text-emerald-300 mt-0.5">{money(sum('income'))}</div>
        </div>
      </div>

      <QuickEntry run={run} />

      {summary.transactions.length === 0 ? (
        <div className="glass rounded-2xl p-8 text-center space-y-4">
          <p className="text-white/60 text-[15px]">ما سجلت شي هالشهر.</p>
          <button onClick={onAdd} className="btn-primary h-12 px-6 rounded-xl text-[15px] inline-flex items-center gap-2"><Plus size={18} /> سجّل أول عملية</button>
        </div>
      ) : (
        <div className="glass rounded-2xl p-2 space-y-3">
          {[...byDate].map(([day, list]) => (
            <div key={day}>
              <div className="flex items-center justify-between text-xs text-white/45 px-2 pt-1 mb-1">
                <span>{dayLabel(day)}</span>
                <span className="tabular">{money(list.filter((t) => t.kind === 'expense').reduce((s, t) => s + t.amount, 0))}</span>
              </div>
              {list.map((t) => {
                const Icon = CATEGORY_ICONS[t.category] || MoreHorizontal;
                return (
                  <button
                    key={t.id}
                    onClick={() => onEdit(t)}
                    className="w-full flex items-center gap-3 px-2 py-2.5 rounded-xl text-start active:bg-white/[0.05] hover:bg-white/[0.03]"
                  >
                    <span className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${t.kind === 'income' ? 'bg-emerald-500/10 text-emerald-300' : 'bg-white/[0.05] text-white/65'}`}>
                      <Icon size={18} strokeWidth={1.75} />
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-[15px] truncate">{t.title}</span>
                      <span className="flex items-center gap-1.5 text-xs text-white/45 mt-0.5">
                        {t.category || 'بدون فئة'}
                        {t.recurring_id && <span className="flex items-center gap-1"><CalendarClock size={11} /> من الخطة</span>}
                        {t.source === 'whatsapp' && <span className="flex items-center gap-1 text-emerald-300/80"><MessageCircle size={11} /> واتساب</span>}
                        {t.source === 'sms' && <span className="flex items-center gap-1 text-sky-300/80"><MessageSquareText size={11} /> رسالة البنك</span>}
                      </span>
                    </span>
                    <span className={`text-[15px] tabular shrink-0 ${t.kind === 'income' ? 'text-emerald-300' : 'text-white/85'}`}>
                      {t.kind === 'income' ? '+' : '−'}{money(t.amount)}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
