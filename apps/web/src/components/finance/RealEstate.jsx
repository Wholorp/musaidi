// العقارات: العماير والوحدات والمستأجرين، ومواعيد الإيجار، والمتأخر، وتسجيل الاستلام.
// كل استلام ينسجل دخل في المالية بفئة «إيجارات»، والسكرتير يذكّرك في رسالة الصباح.
import { useCallback, useEffect, useState } from 'react';
import { Building2, Plus, Check, MessageCircle, Pencil, Trash2, CalendarClock, AlertTriangle, Home, FileClock, ChevronDown } from 'lucide-react';
import api from '../../utils/api.js';
import Sheet from '../ui/Sheet.jsx';
import { ErrorNote } from '../ui/Field.jsx';
import { money, dayLabel, todayKey, errorText } from '../../utils/finance.js';

const PERIODS = [[1, 'شهري'], [3, 'كل 3 شهور'], [4, 'كل 4 شهور'], [6, 'كل 6 شهور'], [12, 'سنوي']];
const periodLabel = (n) => PERIODS.find(([k]) => k === n)?.[1] || '';
const input = 'w-full h-12 px-4 rounded-xl bg-white/[0.04] border border-white/10 text-base';
const shift = (date, days) => {
  const [y, m, d] = date.split('-').map(Number);
  const x = new Date(y, m - 1, d + days);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
const waNumber = (phone) => {
  const d = String(phone || '').replace(/\D/g, '').replace(/^00/, '');
  return /^05\d{8}$/.test(d) ? `966${d.slice(1)}` : d;
};

export default function RealEstate({ run: runSummary }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [sheet, setSheet] = useState(null); // { kind: 'property'|'unit'|'pay', value }

  const load = useCallback(() => api.get('/finance/realestate')
    .then(({ data }) => { setData(data); setError(''); })
    .catch((err) => setError(errorText(err))), []);
  useEffect(() => { load(); }, [load]);

  // كل تعديل يحدّث العقارات وملخص المالية، لأن الاستلام دخل
  const run = async (request) => {
    const ok = await runSummary(request);
    if (ok) await load();
    return ok;
  };
  const close = () => setSheet(null);

  if (error && !data) return <div className="glass rounded-2xl p-6 text-center text-rose-300 text-sm">{error}</div>;
  if (!data) return <div className="glass rounded-2xl p-6 text-center text-white/50 text-sm">لحظة…</div>;

  const empty = data.properties.length === 0;

  return (
    <div className="space-y-4">
      {empty ? (
        <section className="glass rounded-3xl p-6 text-center">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-brand/15 text-brand-300 flex items-center justify-center"><Building2 size={28} /></div>
          <h2 className="text-xl font-bold mt-4">عندك عماير أو شقق مؤجرة؟</h2>
          <p className="text-white/60 mt-2 leading-relaxed">أضفها هنا، ونذكرك بموعد كل إيجار، ونطلع لك المتأخر، وتسجل الاستلام بضغطة.</p>
          <button onClick={() => setSheet({ kind: 'property', value: {} })} className="btn-primary h-12 px-6 rounded-xl text-[15px] mt-5 inline-flex items-center gap-2">
            <Plus size={18} /> أضف أول عقار
          </button>
        </section>
      ) : (
        <>
          <Summary totals={data.totals} />
          <DueList title="متأخرة" icon={AlertTriangle} tone="text-rose-300" items={data.overdue} onPay={(due) => setSheet({ kind: 'pay', value: due })} />
          <DueList title="الجاية" icon={CalendarClock} tone="text-brand-300" items={data.upcoming} onPay={(due) => setSheet({ kind: 'pay', value: due })}
            empty="ما فيه إيجارات خلال 45 يوم." />
          {data.expiring.length > 0 && <Expiring units={data.expiring} />}
          <Properties
            properties={data.properties}
            onAddProperty={() => setSheet({ kind: 'property', value: {} })}
            onEditProperty={(p) => setSheet({ kind: 'property', value: p })}
            onAddUnit={(p) => setSheet({ kind: 'unit', value: { property_id: p.id, property_name: p.name } })}
            onEditUnit={(u) => setSheet({ kind: 'unit', value: u })}
          />
        </>
      )}

      <Sheet open={sheet?.kind === 'property'} title={sheet?.value?.id ? 'تعديل العقار' : 'عقار جديد'} onClose={close}>
        {sheet?.kind === 'property' && <PropertyForm value={sheet.value} run={run} onDone={close} />}
      </Sheet>
      <Sheet open={sheet?.kind === 'unit'} title={sheet?.value?.id ? 'تعديل الوحدة' : `وحدة جديدة في ${sheet?.value?.property_name || ''}`} onClose={close}>
        {sheet?.kind === 'unit' && <UnitForm value={sheet.value} run={run} onDone={close} />}
      </Sheet>
      <Sheet open={sheet?.kind === 'pay'} title="استلام إيجار" onClose={close}>
        {sheet?.kind === 'pay' && <PayForm due={sheet.value} run={run} onDone={close} />}
      </Sheet>
    </div>
  );
}

function Summary({ totals }) {
  const ratio = totals.expected_month > 0 ? Math.min(1, totals.collected_month / totals.expected_month) : 0;
  return (
    <section className="glass rounded-3xl p-5">
      <div className="text-sm text-white/55">إيجارات هالشهر</div>
      <div className="flex items-baseline gap-2 mt-1">
        <span className="text-3xl font-bold tabular">{money(totals.collected_month)}</span>
        <span className="text-white/50 text-sm tabular">من {money(totals.expected_month)}</span>
      </div>
      {totals.expected_month > 0 && (
        <div className="h-2.5 bg-white/[0.06] rounded-full overflow-hidden mt-3">
          <div className="h-full rounded-full progress-fill" style={{ width: `${ratio * 100}%` }} />
        </div>
      )}
      <div className="grid grid-cols-2 gap-2 mt-4">
        <div className={`rounded-2xl p-3 ${totals.overdue > 0 ? 'bg-rose-500/10' : 'bg-white/[0.03]'}`}>
          <div className="text-xs text-white/55">متأخر</div>
          <div className={`text-lg font-bold tabular mt-0.5 ${totals.overdue > 0 ? 'text-rose-300' : ''}`}>{money(totals.overdue)}</div>
          <div className="text-xs text-white/45">{totals.overdue_count ? `${totals.overdue_count} دفعة` : 'ولا دفعة'}</div>
        </div>
        <div className="rounded-2xl p-3 bg-white/[0.03]">
          <div className="text-xs text-white/55">دخل الإيجارات بالسنة</div>
          <div className="text-lg font-bold tabular mt-0.5 text-emerald-300">{money(totals.yearly)}</div>
          <div className="text-xs text-white/45">من العقود الحالية</div>
        </div>
      </div>
    </section>
  );
}

function DueList({ title, icon: Icon, tone, items, onPay, empty }) {
  if (!items.length && !empty) return null;
  return (
    <section className="glass rounded-2xl p-4">
      <h2 className={`font-semibold text-[15px] flex items-center gap-2 mb-2 ${tone}`}><Icon size={17} /> {title} <span className="text-white/40 tabular">{items.length || ''}</span></h2>
      {!items.length && <p className="text-sm text-white/50 py-2">{empty}</p>}
      <div className="divide-y divide-white/5">
        {items.map((d) => <DueRow key={`${d.unit_id}:${d.due_date}`} due={d} onPay={() => onPay(d)} />)}
      </div>
    </section>
  );
}

function DueRow({ due, onPay }) {
  const when = due.late_days > 0 ? `متأخر ${due.late_days} يوم` : due.in_days === 0 ? 'اليوم' : due.in_days === 1 ? 'بكرة' : `بعد ${due.in_days} يوم`;
  const reminder = due.phone && `https://wa.me/${waNumber(due.phone)}?text=${encodeURIComponent(
    `السلام عليكم ${due.tenant || ''}، تذكير بإيجار ${due.unit} (${money(due.amount)}) المستحق ${dayLabel(due.due_date)}. شاكرين لك.`
  )}`;
  return (
    <div className="py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[15px] font-semibold">{due.unit} · {due.property}</div>
          <div className="text-sm text-white/55 mt-0.5">
            {due.tenant || 'بدون مستأجر'} · {dayLabel(due.due_date)} · <span className={due.late_days > 0 ? 'text-rose-300' : 'text-brand-200'}>{when}</span>
          </div>
        </div>
        <span className="text-[15px] font-bold tabular shrink-0">{money(due.amount)}</span>
      </div>
      <div className="flex gap-2 mt-2.5">
        {reminder && (
          <a href={reminder} target="_blank" rel="noreferrer"
            className="flex-1 h-11 rounded-xl bg-emerald-500/10 text-emerald-300 text-sm flex items-center justify-center gap-1.5">
            <MessageCircle size={17} /> ذكّره بالواتساب
          </a>
        )}
        <button onClick={onPay} className="flex-1 h-11 rounded-xl bg-brand/15 text-brand-200 text-sm flex items-center justify-center gap-1.5"><Check size={17} /> استلمت</button>
      </div>
    </div>
  );
}

function Expiring({ units }) {
  return (
    <section className="glass rounded-2xl p-4">
      <h2 className="font-semibold text-[15px] flex items-center gap-2 mb-2 text-amber-300"><FileClock size={17} /> عقود تخلص قريب</h2>
      {units.map((u) => (
        <div key={u.id} className="py-2 flex items-center justify-between gap-3 text-[15px]">
          <span className="truncate">{u.label} · {u.property_name}{u.tenant_name ? ` (${u.tenant_name})` : ''}</span>
          <span className="text-sm text-amber-200 shrink-0">{u.contract_days_left === 0 ? 'اليوم' : `بعد ${u.contract_days_left} يوم`}</span>
        </div>
      ))}
      <p className="text-xs text-white/45 mt-1">جدد العقد أو دوّر مستأجر قبل ما يخلص.</p>
    </section>
  );
}

function Properties({ properties, onAddProperty, onEditProperty, onAddUnit, onEditUnit }) {
  const [open, setOpen] = useState(() => new Set(properties.length === 1 ? [properties[0].id] : []));
  const toggle = (id) => setOpen((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-[15px]">عقاراتي</h2>
        <button onClick={onAddProperty} className="h-11 px-3 text-sm text-brand-300 flex items-center gap-1"><Plus size={16} /> عقار</button>
      </div>
      {properties.map((p) => (
        <div key={p.id} className="glass rounded-2xl">
          <div className="flex items-center gap-2 p-3">
            <button onClick={() => toggle(p.id)} className="flex-1 min-w-0 flex items-center gap-3 text-start" aria-expanded={open.has(p.id)}>
              <span className="w-10 h-10 rounded-xl bg-white/[0.05] text-white/70 flex items-center justify-center shrink-0"><Building2 size={19} /></span>
              <span className="min-w-0">
                <span className="block text-[15px] font-semibold truncate">{p.name}</span>
                <span className="block text-xs text-white/50">{p.units.length} وحدة{p.city ? ` · ${p.city}` : ''}{p.units.some((u) => u.late_count) ? ' · فيها متأخر' : ''}</span>
              </span>
              <ChevronDown size={18} className={`text-white/40 ms-auto transition ${open.has(p.id) ? 'rotate-180' : ''}`} />
            </button>
            <button onClick={() => onEditProperty(p)} aria-label={`تعديل ${p.name}`} className="w-10 h-10 rounded-xl flex items-center justify-center text-white/45"><Pencil size={16} /></button>
          </div>
          {open.has(p.id) && (
            <div className="px-3 pb-3 space-y-1.5">
              {p.units.map((u) => (
                <button key={u.id} onClick={() => onEditUnit(u)} className="w-full rounded-xl bg-white/[0.03] px-3 py-2.5 flex items-center gap-3 text-start">
                  <Home size={17} className="text-white/45 shrink-0" />
                  <span className="flex-1 min-w-0">
                    <span className="block text-[15px] truncate">{u.label}{u.tenant_name ? ` · ${u.tenant_name}` : ''}</span>
                    <span className="block text-xs text-white/50 mt-0.5">
                      {u.rent ? `${money(u.rent)} ${periodLabel(u.period_months)}` : 'بدون إيجار'}
                      {u.next_due && ` · الجاي ${dayLabel(u.next_due)}`}
                      {u.late_count > 0 && <span className="text-rose-300"> · متأخر {money(u.late_amount)}</span>}
                    </span>
                  </span>
                </button>
              ))}
              <button onClick={() => onAddUnit(p)} className="w-full h-11 rounded-xl border border-dashed border-white/15 text-sm text-white/60 flex items-center justify-center gap-1.5">
                <Plus size={16} /> شقة أو محل
              </button>
            </div>
          )}
        </div>
      ))}
    </section>
  );
}

function PropertyForm({ value, run, onDone }) {
  const [name, setName] = useState(value.name || '');
  const [city, setCity] = useState(value.city || '');
  const [err, setErr] = useState('');
  const save = async (e) => {
    e.preventDefault();
    if (!name.trim()) return setErr('اكتب اسم العقار');
    const body = { name, city };
    if (await run(value.id ? api.put(`/finance/realestate/properties/${value.id}`, body) : api.post('/finance/realestate/properties', body))) onDone();
  };
  const remove = async () => {
    if (!confirm(`حذف «${value.name}» وكل وحداته؟ الدخل اللي انسجل يبقى في المالية.`)) return;
    if (await run(api.delete(`/finance/realestate/properties/${value.id}`))) onDone();
  };
  return (
    <form onSubmit={save} className="space-y-3">
      <input value={name} onChange={(e) => { setName(e.target.value); setErr(''); }} placeholder="اسم العقار (مثل عمارة النخيل)" className={input} autoFocus />
      <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="المدينة أو الحي (اختياري)" className={input} />
      <ErrorNote>{err}</ErrorNote>
      <button className="btn-primary w-full h-12 rounded-xl text-[15px]">حفظ</button>
      {value.id && <button type="button" onClick={remove} className="w-full h-11 text-rose-300 text-sm flex items-center justify-center gap-2"><Trash2 size={16} /> حذف العقار</button>}
    </form>
  );
}

function UnitForm({ value, run, onDone }) {
  const editing = Boolean(value.id);
  const [f, setF] = useState({
    label: value.label || '', tenant_name: value.tenant_name || '', tenant_phone: value.tenant_phone || '',
    rent: value.rent ? String(value.rent) : '', period_months: value.period_months || 12,
    contract_start: value.contract_start || '', contract_end: value.contract_end || '', past_paid: true,
  });
  const [err, setErr] = useState('');
  const set = (patch) => { setErr(''); setF((x) => ({ ...x, ...patch })); };
  const started = f.contract_start && f.contract_start < todayKey();

  const save = async (e) => {
    e.preventDefault();
    if (!f.label.trim()) return setErr('اكتب اسم الوحدة، مثل شقة 3');
    const body = { ...f, rent: f.rent ? Number(String(f.rent).replace(/[٠-٩]/g, (c) => c.charCodeAt(0) - 0x0660)) : null, property_id: value.property_id };
    if (await run(editing ? api.put(`/finance/realestate/units/${value.id}`, body) : api.post('/finance/realestate/units', body))) onDone();
  };
  const remove = async () => {
    if (!confirm(`حذف «${value.label}»؟ الدخل اللي انسجل منها يبقى في المالية.`)) return;
    if (await run(api.delete(`/finance/realestate/units/${value.id}`))) onDone();
  };

  return (
    <form onSubmit={save} className="space-y-3">
      <input value={f.label} onChange={(e) => set({ label: e.target.value })} placeholder="الوحدة (شقة 3، محل 1، دور أرضي…)" className={input} autoFocus={!editing} />
      <div className="grid grid-cols-2 gap-2">
        <input value={f.tenant_name} onChange={(e) => set({ tenant_name: e.target.value })} placeholder="اسم المستأجر" className={input} />
        <input value={f.tenant_phone} onChange={(e) => set({ tenant_phone: e.target.value })} placeholder="جواله" type="tel" inputMode="tel" dir="ltr" className={input} />
      </div>
      <div>
        <label className="block text-sm text-white/65 mb-1.5">الإيجار لكل دفعة</label>
        <input value={f.rent} onChange={(e) => set({ rent: e.target.value })} inputMode="decimal" placeholder="المبلغ" dir="ltr" className={`${input} tabular`} />
      </div>
      <div>
        <div className="text-sm text-white/65 mb-1.5">يدفع</div>
        <div className="grid grid-cols-5 gap-1.5" role="radiogroup">
          {PERIODS.map(([k, label]) => (
            <button key={k} type="button" role="radio" aria-checked={f.period_months === k} onClick={() => set({ period_months: k })}
              className={`h-12 rounded-xl border text-sm leading-tight px-1 ${f.period_months === k ? 'bg-brand/15 border-brand/60' : 'bg-white/[0.03] border-white/10 text-white/70'}`}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="block min-w-0">
          <span className="block text-sm text-white/65 mb-1.5">بداية العقد</span>
          <input type="date" value={f.contract_start} onChange={(e) => set({ contract_start: e.target.value })} className={input} />
        </label>
        <label className="block min-w-0">
          <span className="block text-sm text-white/65 mb-1.5">نهايته (اختياري)</span>
          <input type="date" value={f.contract_end} onChange={(e) => set({ contract_end: e.target.value })} className={input} />
        </label>
      </div>
      <p className="text-xs text-white/45">أول دفعة يوم بداية العقد، وبعدها {periodLabel(f.period_months)}.</p>
      {!editing && started && (
        <label className="flex items-center gap-3 min-h-12 rounded-xl bg-white/[0.03] px-3 text-[15px]">
          <input type="checkbox" checked={f.past_paid} onChange={(e) => set({ past_paid: e.target.checked })} className="w-5 h-5 accent-brand shrink-0" />
          الدفعات اللي قبل اليوم استلمتها
        </label>
      )}
      <ErrorNote>{err}</ErrorNote>
      <button className="btn-primary w-full h-12 rounded-xl text-[15px]">حفظ</button>
      {editing && <button type="button" onClick={remove} className="w-full h-11 text-rose-300 text-sm flex items-center justify-center gap-2"><Trash2 size={16} /> حذف الوحدة</button>}
    </form>
  );
}

function PayForm({ due, run, onDone }) {
  const today = todayKey();
  const [amount, setAmount] = useState(String(due.amount));
  const [date, setDate] = useState(today);
  const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    const ok = await run(api.post(`/finance/realestate/units/${due.unit_id}/pay`, { due_date: due.due_date, amount: Number(amount), date }));
    setBusy(false);
    if (ok) onDone();
  };
  return (
    <form onSubmit={save} className="space-y-4">
      <p className="text-[15px] text-white/75">{due.unit} · {due.property}{due.tenant ? ` · ${due.tenant}` : ''}<br /><span className="text-sm text-white/50">دفعة {dayLabel(due.due_date)}</span></p>
      <div className="flex items-baseline justify-center gap-2" dir="ltr">
        <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" aria-label="المبلغ المستلم"
          className="w-full max-w-[14rem] bg-transparent text-center text-4xl font-bold tabular outline-none !shadow-none !border-0" />
        <span className="text-white/50">ر.س</span>
      </div>
      <div className="flex gap-2">
        {[[today, 'اليوم'], [shift(today, -1), 'أمس']].map(([d, label]) => (
          <button key={d} type="button" aria-pressed={date === d} onClick={() => setDate(d)}
            className={`h-11 px-4 rounded-xl border text-sm ${date === d ? 'bg-brand/15 border-brand/60' : 'bg-white/[0.03] border-white/10 text-white/70'}`}>{label}</button>
        ))}
        <input type="date" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} className="flex-1 h-11 rounded-xl bg-white/[0.03] border border-white/10 px-3 text-sm" aria-label="تاريخ الاستلام" />
      </div>
      <button disabled={busy || !(Number(amount) > 0)} className="btn-primary w-full h-12 rounded-xl text-[15px]">{busy ? 'لحظة…' : `استلمت ${money(Number(amount) || 0)}`}</button>
      <p className="text-xs text-white/45 text-center">ينسجل دخل في المالية بفئة «إيجارات».</p>
    </form>
  );
}
