// التوقعات: الرصيد المتوقع آخر كل شهر، ومتى تخلص كل سلفة.
import { useEffect, useState } from 'react';
import { TrendingUp, HandCoins, Info } from 'lucide-react';
import api from '../../utils/api.js';
import { money, monthLabel, errorText } from '../../utils/finance.js';

export default function Forecast() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    api.get('/finance/forecast', { params: { months: 6 } }).then((r) => setData(r.data)).catch((err) => setError(errorText(err)));
  }, []);

  if (error) return <div className="glass rounded-xl p-6 text-center text-rose-400 text-sm">{error}</div>;
  if (!data) return <div className="glass rounded-xl p-6 text-center text-white/50 text-sm">جاري الحساب…</div>;
  const hasBalance = data.start_balance !== null;
  const low = data.months.find((m) => m.end_balance !== null && m.end_balance < 0);

  return (
    <div className="space-y-4">
      <section className="glass rounded-xl p-4">
        <h2 className="font-semibold text-sm flex items-center gap-2 mb-1"><TrendingUp size={16} className="text-brand" /> الشهور الجاية</h2>
        <p className="text-xs text-white/45 mb-3">
          {hasBalance
            ? `من رصيدك المتاح الحين ${money(data.start_balance)}: نضيف الدخل ونطرح المصاريف والادخار المخطط لكل شهر.`
            : 'من خطتك الثابتة والأقساط والسلف.'}
        </p>
        {low && (
          <div className="rounded-lg bg-rose-500/[0.07] text-rose-400 text-xs px-3 py-2 mb-3 flex items-center gap-2">
            <Info size={14} /> رصيدك المتوقع ينزل تحت الصفر في {monthLabel(low.month)}.
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-white/45 text-right">
                <th className="font-normal py-1.5">الشهر</th>
                <th className="font-normal">الدخل</th>
                <th className="font-normal">المصاريف</th>
                <th className="font-normal">الادخار</th>
                <th className="font-normal">صافي الشهر</th>
                {hasBalance && <th className="font-normal">الرصيد آخر الشهر</th>}
              </tr>
            </thead>
            <tbody className="tabular">
              {data.months.map((m, i) => (
                <tr key={m.month} className="border-t border-white/5">
                  <td className="py-2 whitespace-nowrap font-cairo">{monthLabel(m.month)}{i === 0 && <span className="text-xs text-white/40"> (الباقي منه)</span>}</td>
                  <td className="text-emerald-400 whitespace-nowrap">{money(m.income)}</td>
                  <td className="text-rose-400 whitespace-nowrap">{money(m.expenses)}</td>
                  <td className="text-brand whitespace-nowrap">{money(m.saving)}</td>
                  <td className={`whitespace-nowrap ${m.net < 0 ? 'text-rose-400' : ''}`}>{money(m.net)}</td>
                  {hasBalance && <td className={`whitespace-nowrap font-semibold ${m.end_balance < 0 ? 'text-rose-400' : ''}`}>{money(m.end_balance)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="glass rounded-xl p-4">
        <h2 className="font-semibold text-sm flex items-center gap-2 mb-3"><HandCoins size={16} className="text-brand" /> متى تخلص السلف</h2>
        {data.debts.length === 0 ? (
          <p className="text-sm text-white/50">ما فيه سلف مفتوحة.</p>
        ) : (
          <div className="space-y-3">
            {data.debts.map((d) => {
              const pct = d.amount ? Math.min(100, Math.round((d.paid / d.amount) * 100)) : 0;
              return (
                <div key={d.id}>
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="truncate">{d.direction === 'lent' ? `${d.person} عليه لك` : `لـ${d.person}`}</span>
                    <span className="tabular text-white/75 shrink-0">باقي {money(d.remaining)}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-white/5 mt-1.5 overflow-hidden">
                    <div className="h-full progress-fill rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="text-xs text-white/45 mt-1">
                    {d.installment
                      ? `قسط ${money(d.installment)} بالشهر · ${d.months_left} ${d.months_left === 1 ? 'قسط' : 'أقساط'} · تخلص ${monthLabel(d.ends)}`
                      : d.ends ? `موعدها ${monthLabel(d.ends)} دفعة وحدة` : 'بدون موعد ولا قسط'}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
