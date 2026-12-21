// صفحة السكرتير: حالته، مزاياه (تشغيل وإطفاء)، آخر ما سوّاه، التجاهل، وشخصيته
import { useCallback, useEffect, useState } from 'react';
import {
  Bot, Pause, Play, Send, RefreshCw, Save, X, UserX, Eye, Wifi, WifiOff, MessageCircle, QrCode,
  Users, MessagesSquare, BadgeDollarSign, Sunrise, BellRing, Moon, Gauge, UserCheck, Minus, Plus
} from 'lucide-react';
import api from '../utils/api.js';
import { useToast } from '../contexts/ToastContext.jsx';
import { errorText } from '../utils/finance.js';
import PageHeader, { PrimaryAction, SecondaryAction } from '../components/ui/PageHeader.jsx';
import BotSetup, { BotControls, useBotSetup } from '../components/bot/BotSetup.jsx';

const REASONS = {
  replied: 'رد', handoff: 'حوّلها لك', handoff_no_neutral_reply: 'حوّلها لك بدون رد', ignored: 'متجاهل', owner_takeover: 'أنت ترد عليه',
  owner_took_over: 'رديت أنت', quiet_hours: 'وقت الهدوء', limit_hour: 'وصل حد الساعة', limit_day: 'وصل حد اليوم', limit_number: 'وصل حد الشخص',
  persona_empty: 'الشخصية فاضية', unsupported_type: 'نوع رسالة غير مدعوم', no_reply_needed: 'ما يحتاج رد', claude_failed: 'تعذر الرد',
  send_failed: 'تعذر الإرسال', bot_paused: 'السكرتير موقوف', secretary_off: 'الرد على الناس مطفي', resumed_after_restart: 'كمّل بعد إعادة التشغيل',
  reminder_sent: 'تذكير', finance_saved: 'مالية', control_saved: 'تعديل', note_saved: 'ملاحظة', task_created: 'مهمة جديدة',
};
const EVENTS = { ready: 'اتصل بواتساب', shutdown: 'توقف', disconnected: 'انقطع الاتصال', qr: 'يحتاج مسح QR', claude_error: 'خطأ بالرد', send_error: 'خطأ إرسال', voice_error: 'تعذر سماع فويس', persona_empty: 'الشخصية فاضية' };

const SPEEDS = [['fast', 'سريع'], ['normal', 'عادي'], ['slow', 'هادي']];
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const hourLabel = (h) => (h === 0 ? '12 الليل' : h < 12 ? `${h} الصبح` : h === 12 ? '12 الظهر' : `${h - 12} ${h < 18 ? 'العصر' : 'الليل'}`);

const phone = (n) => (/^9665\d{8}$/.test(n) ? `0${n.slice(3)}` : n);
const clock = (at) => at?.slice(11, 16) ?? '';
const reasonLabel = (r) => REASONS[r] || (r?.startsWith('agent_') ? 'تعديل' : r?.includes('_retry_') ? 'يعيد المحاولة' : r || '');

export default function BotPage() {
  const toast = useToast();
  const [status, setStatus] = useState(null);
  const [activity, setActivity] = useState([]);
  const [error, setError] = useState(null);
  const [notLinked, setNotLinked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [setup, setSetup, reloadSetup] = useBotSetup();

  const load = useCallback(async () => {
    try {
      const [s, a] = await Promise.all([api.get('/bot/status'), api.get('/bot/activity')]);
      setStatus(s.data.status);
      setActivity(a.data.activity || []);
      setError(null);
    } catch (err) {
      if (err.response?.data?.code === 'not_linked') setNotLinked(true);
      // يبين الخطأ حتى لو فيه حالة قديمة، عشان ما يقول "يعمل" والسكرتير طايح
      setError(errorText(err));
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 30_000);
    return () => clearInterval(timer);
  }, [load]);

  // أول ما ينربط الواتساب من خطوات التفعيل، نجيب صفحة السكرتير العادية
  useEffect(() => {
    if (setup?.connected) { setNotLinked(false); load(); }
  }, [setup?.connected, load]);

  // يرجع true لو نجح
  const act = async (fn, done) => {
    setBusy(true);
    try {
      const { data } = await fn();
      if (done) toast.info(typeof done === 'function' ? done(data) : done);
      await load();
      return true;
    } catch (err) {
      toast.error(errorText(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  // الموقع يشغّل البوت بنفسه: خطوات التفعيل لين ينربط الواتساب
  // بوت يشغّله الموقع (له رقم محفوظ) وما هو متصل: نرجع لخطوات التشغيل بدل رسالة الخطأ
  const managed = setup?.hosting && Boolean(setup.phone);
  if (setup?.hosting && !setup.connected && (notLinked || managed)) {
    return (
      <div className="max-w-6xl mx-auto space-y-6">
        <PageHeader icon={Bot} title="السكرتير" subtitle="فعّله من هنا بثلاث خطوات، وبعدها يرد على الناس في الواتساب وأنت مشغول." />
        <BotSetup setup={setup} setSetup={setSetup} reload={reloadSetup} onLinked={reloadSetup} />
      </div>
    );
  }
  if (notLinked && !setup?.connected) return <WaitingForLink setup={setup} />;

  if (error && !status) {
    return (
      <div className="max-w-xl mx-auto glass rounded-2xl p-8 text-center space-y-4 mt-6">
        <Bot className="mx-auto text-white/40" size={36} />
        <p className="text-white/75 text-base">{error}</p>
        <button onClick={load} className="btn-ghost h-11 px-5 rounded-xl text-sm inline-flex items-center gap-2"><RefreshCw size={16} /> جرّب مرة ثانية</button>
      </div>
    );
  }

  const today = status?.today;
  const ignored = status?.ignored ?? [];
  const watched = status?.watched ?? [];

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <PageHeader
        icon={Bot}
        title="السكرتير"
        subtitle="يرد على الناس في الواتساب وأنت مشغول."
        action={status && (
          <>
            <SecondaryAction icon={Send} disabled={busy} onClick={() => act(() => api.post('/bot/summary'), (d) => d.message)}>ملخص اليوم</SecondaryAction>
            {status.paused
              ? <PrimaryAction icon={Play} disabled={busy} onClick={() => act(() => api.post('/bot/resume'), 'رجع يشتغل')}>شغّله</PrimaryAction>
              : <SecondaryAction icon={Pause} disabled={busy} onClick={() => act(() => api.post('/bot/pause'), 'أوقفته')}>أوقفه</SecondaryAction>}
          </>
        )}
      >
        {error && <div className="text-sm text-rose-200 bg-rose-500/10 border border-rose-500/25 rounded-xl px-4 py-3">{error}</div>}
        {status && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className={`px-2.5 py-1 rounded-lg ${status.paused ? 'bg-amber-500/10 text-amber-300' : 'bg-brand/10 text-brand-300'}`}>
              {status.paused ? 'موقوف' : 'يشتغل'}
            </span>
            <span className={`px-2.5 py-1 rounded-lg flex items-center gap-1.5 ${status.connected ? 'bg-white/5 text-white/70' : 'bg-rose-500/10 text-rose-300'}`}>
              {status.connected ? <Wifi size={14} /> : <WifiOff size={14} />} {status.connected ? 'متصل بواتساب' : 'غير متصل'}
            </span>
            {status.persona?.empty && <span className="px-2.5 py-1 rounded-lg bg-rose-500/10 text-rose-300">الشخصية فاضية: ما يرد على أحد</span>}
          </div>
        )}
      </PageHeader>

      {today && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
          <Stat label="ردود اليوم" value={`${today.replies} / ${today.maxPerDay}`} />
          <Stat label="آخر ساعة" value={`${today.lastHour} / ${today.maxPerHour}`} />
          <Stat label="أشخاص اليوم" value={today.people} />
          <Stat label="حوّلها لك" value={today.handoffs} />
        </div>
      )}

      <Features />
      {managed && <BotControls setup={setup} setSetup={setSetup} />}

      <div className="grid lg:grid-cols-5 gap-4">
        <section className="lg:col-span-3 glass rounded-2xl p-4">
          <div className="flex items-center justify-between mb-2">
            <h2 className="font-semibold text-lg flex items-center gap-2"><MessageCircle size={18} className="text-brand-300" /> آخر ما سوّاه</h2>
            <button onClick={load} className="w-11 h-11 rounded-xl flex items-center justify-center text-white/55 hover:text-brand" aria-label="تحديث"><RefreshCw size={18} /></button>
          </div>
          {activity.length === 0 ? (
            <p className="text-sm text-white/50 py-6 text-center">ما فيه نشاط اليوم.</p>
          ) : (
            <ul className="divide-y divide-white/5">
              {activity.map((e, i) => (
                <li key={i} className="py-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-white/50">
                    <span className="tabular">{clock(e.at)}</span>
                    {e.kind === 'system' ? (
                      <span className={/error|disconnected|qr/.test(e.event) ? 'text-rose-300' : ''}>{EVENTS[e.event] || e.event}</span>
                    ) : (
                      <>
                        <span className="tabular" dir="ltr">{phone(e.number)}</span>
                        <span className={`px-1.5 py-0.5 rounded ${e.reason === 'handoff' ? 'bg-amber-500/10 text-amber-300' : 'bg-white/5'}`}>{reasonLabel(e.reason)}</span>
                      </>
                    )}
                  </div>
                  {e.kind === 'message' && e.incoming && <p className="text-white/85 mt-1 text-[15px] line-clamp-2">{e.incoming}</p>}
                  {e.kind === 'message' && e.reply && <p className="text-brand-200/90 mt-1 line-clamp-2 text-sm">↩ {e.reply}</p>}
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="lg:col-span-2 space-y-4">
          <IgnoreList ignored={ignored} busy={busy} act={act} />
          {watched.length > 0 && (
            <section className="glass rounded-2xl p-4">
              <h2 className="font-semibold flex items-center gap-2 mb-3"><Eye size={18} className="text-brand-300" /> أتابع طلباتهم</h2>
              <div className="flex flex-wrap gap-2">
                {watched.map((n) => <span key={n} className="bg-white/5 rounded-lg px-2.5 py-1.5 text-sm tabular" dir="ltr">{phone(n)}</span>)}
              </div>
            </section>
          )}
        </div>
      </div>

      <Persona />
    </div>
  );
}

// قبل ربط الواتساب: وش الخطوة الجاية
function WaitingForLink({ setup }) {
  return (
    <div className="max-w-xl mx-auto space-y-5 pt-2">
      <PageHeader icon={Bot} title="السكرتير" />
      <section className="glass rounded-2xl p-6 text-center">
        <div className="mx-auto w-16 h-16 rounded-2xl bg-brand/15 text-brand-300 flex items-center justify-center"><QrCode size={30} /></div>
        <h2 className="text-xl font-bold mt-4">باقي ربط الواتساب</h2>
        <p className="text-white/60 mt-2 leading-relaxed">{setup?.hostingReason === 'not_allowed' ? 'تشغيل البوت من الموقع مو متاح لحسابك. كلّم مدير الخادم.' : 'تشغيل البوت من الموقع مقفل على هالخادم. مدير الخادم يفعّله بـ BOT_HOSTING=on، أو يربط بوتك يدوياً بـ apps/api/scripts/link-bot.js.'}</p>
      </section>
    </div>
  );
}

// مزايا السكرتير: كل تغيير ينحفظ على طول ويسري من الرسالة الجاية
function Features() {
  const toast = useToast();
  const [features, setFeatures] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    api.get('/bot/features').then(({ data }) => setFeatures(data.features)).catch(() => setFailed(true));
  }, []);

  const change = async (patch) => {
    const before = features;
    const next = { ...features, ...patch, quiet: { ...features.quiet, ...(patch.quiet || {}) } };
    setFeatures(next);
    try {
      const { data } = await api.put('/bot/features', { features: next });
      setFeatures(data.features);
    } catch (err) {
      setFeatures(before);
      toast.error(errorText(err));
    }
  };

  if (failed) return null;
  if (!features) return <section className="glass rounded-2xl p-4 text-sm text-white/50">لحظة…</section>;

  return (
    <section className="glass rounded-2xl p-4 sm:p-5">
      <h2 className="font-semibold text-lg">مزايا السكرتير</h2>
      <p className="text-sm text-white/50 mt-0.5 mb-3">شغّل اللي تبيه وطفّ الباقي. يسري على طول.</p>
      <div className="divide-y divide-white/5">
        <Toggle icon={MessagesSquare} title="يرد على الناس" note="يرد على اللي يراسلون رقمك وأنت مشغول" on={features.strangers} onChange={(v) => change({ strangers: v })} />
        <Toggle icon={BadgeDollarSign} title="يحوّل لك أسئلة السعر" note="أي سؤال فيه «سعر» أو «كم» يوصلك أنت بدل ما يرد" on={features.priceHandoff} onChange={(v) => change({ priceHandoff: v })} />
        <Toggle icon={Users} title="يرد في القروبات" note="بس القروبات اللي فعّلته فيها" on={features.groups} onChange={(v) => change({ groups: v })} />
        <Toggle icon={Sunrise} title="ملخص الصباح" note="رسالة كل صباح فيها مهام يومك" on={features.morningSummary} onChange={(v) => change({ morningSummary: v })} />
        <Toggle icon={BellRing} title="تذكير قبل المواعيد" note="ينبهك قبل أي موعد بيوم" on={features.dueAlerts} onChange={(v) => change({ dueAlerts: v })} />
        <div>
          <Toggle icon={Moon} title="وقت الهدوء" note="ما يرد على أحد بهالوقت" on={features.quiet.on} onChange={(v) => change({ quiet: { on: v } })} />
          {features.quiet.on && (
            <div className="grid grid-cols-2 gap-2 pb-4 ps-12">
              <HourSelect label="من" value={features.quiet.start} onChange={(start) => change({ quiet: { start } })} />
              <HourSelect label="إلى" value={features.quiet.end} onChange={(end) => change({ quiet: { end } })} />
            </div>
          )}
        </div>
        <Row icon={Gauge} title="سرعة الرد" note="الهادي يبين كأنك ترد بنفسك">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-white/[0.04] w-full sm:w-auto" role="radiogroup">
            {SPEEDS.map(([key, label]) => (
              <button
                key={key}
                role="radio"
                aria-checked={features.speed === key}
                onClick={() => change({ speed: key })}
                className={`h-10 px-3 rounded-lg text-sm ${features.speed === key ? 'bg-brand/20 text-white font-semibold' : 'text-white/60'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </Row>
        <Row icon={UserCheck} title="ردود لكل شخص باليوم" note="بعدها يسكت لين بكرة">
          <div className="flex items-center gap-2">
            <button aria-label="أقل" disabled={features.perPersonDaily <= 1} onClick={() => change({ perPersonDaily: features.perPersonDaily - 1 })} className="btn-ghost w-11 h-11 rounded-xl flex items-center justify-center"><Minus size={18} /></button>
            <span className="w-8 text-center text-lg font-bold tabular">{features.perPersonDaily}</span>
            <button aria-label="أكثر" disabled={features.perPersonDaily >= 30} onClick={() => change({ perPersonDaily: features.perPersonDaily + 1 })} className="btn-ghost w-11 h-11 rounded-xl flex items-center justify-center"><Plus size={18} /></button>
          </div>
        </Row>
      </div>
    </section>
  );
}

function Toggle({ icon, title, note, on, onChange }) {
  return (
    <Row icon={icon} title={title} note={note} onClick={() => onChange(!on)} role="switch" aria-checked={on}>
      <span
        aria-hidden
        className={`relative w-12 h-7 rounded-full transition shrink-0 ${on ? 'bg-brand' : 'bg-white/15'}`}
      >
        <span className={`absolute top-0.5 w-6 h-6 rounded-full bg-white shadow transition-all ${on ? 'start-[1.375rem]' : 'start-0.5'}`} />
      </span>
    </Row>
  );
}

function Row({ icon: Icon, title, note, children, onClick, ...rest }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag type={onClick ? 'button' : undefined} onClick={onClick} {...rest} className="w-full flex flex-wrap sm:flex-nowrap items-center gap-3 py-3.5 text-start">
      <span className="w-9 h-9 rounded-xl bg-white/[0.05] text-white/70 flex items-center justify-center shrink-0"><Icon size={18} /></span>
      <span className="flex-1 min-w-0">
        <span className="block text-[15px] text-white">{title}</span>
        {note && <span className="block text-sm text-white/50 mt-0.5">{note}</span>}
      </span>
      {children}
    </Tag>
  );
}

function HourSelect({ label, value, onChange }) {
  return (
    <label className="block">
      <span className="block text-xs text-white/50 mb-1">{label}</span>
      <select value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full h-11 px-3 rounded-xl bg-ink-800 border border-white/10 text-base">
        {HOURS.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
      </select>
    </label>
  );
}

function IgnoreList({ ignored, busy, act }) {
  const [number, setNumber] = useState('');
  const add = async (e) => {
    e.preventDefault();
    if (!number.trim()) return;
    if (await act(() => api.post('/bot/ignore', { number }), 'أضفته لقائمة التجاهل')) setNumber('');
  };
  return (
    <section className="glass rounded-2xl p-4">
      <h2 className="font-semibold flex items-center gap-2 mb-1"><UserX size={18} className="text-brand-300" /> لا ترد عليهم</h2>
      <p className="text-sm text-white/50 mb-3">السكرتير ما يرد على هالأرقام أبداً.</p>
      <form onSubmit={add} className="flex gap-2 mb-3">
        <input value={number} onChange={(e) => setNumber(e.target.value)} placeholder="05xxxxxxxx" type="tel" inputMode="tel" dir="ltr" className="flex-1 min-w-0 h-11 bg-white/[0.04] border border-white/10 rounded-xl px-3 text-base tabular" />
        <button disabled={busy || !number.trim()} className="btn-ghost h-11 px-4 rounded-xl text-sm">أضف</button>
      </form>
      <div className="flex flex-wrap gap-2">
        {ignored.length === 0 && <span className="text-sm text-white/40">ما فيه أحد</span>}
        {ignored.map((n) => (
          <span key={n} className="inline-flex items-center bg-white/5 rounded-lg ps-3 text-sm tabular" dir="ltr">
            {phone(n)}
            <button onClick={() => act(() => api.delete(`/bot/ignore/${n}`), 'شلته من القائمة')} className="w-10 h-10 flex items-center justify-center text-white/45 hover:text-rose-300" aria-label={`إزالة ${phone(n)}`}><X size={16} /></button>
          </span>
        ))}
      </div>
    </section>
  );
}

// الشخصية: ما ينحفظ شي لو ما قدرنا نقرأها، عشان ما نمسح الموجودة بالغلط
function Persona() {
  const toast = useToast();
  const [text, setText] = useState('');
  const [saved, setSaved] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get('/bot/persona').then(({ data }) => { setText(data.text); setSaved(data.text); }).catch(() => setSaved(null));
  }, []);

  const save = async () => {
    setBusy(true);
    try {
      await api.put('/bot/persona', { text });
      setSaved(text);
      toast.info('انحفظت، تسري من الرسالة الجاية');
    } catch (err) {
      toast.error(errorText(err));
    } finally { setBusy(false); }
  };

  if (saved === null) return null;
  return (
    <section className="glass rounded-2xl p-4">
      <div className="flex items-center justify-between gap-3 mb-2">
        <h2 className="font-semibold text-lg">شخصية السكرتير</h2>
        <button disabled={busy || text === saved} onClick={save} className="btn-primary h-11 px-4 rounded-xl text-sm flex items-center gap-2">
          <Save size={16} /> حفظ
        </button>
      </div>
      <p className="text-sm text-white/50 mb-3 leading-relaxed">
        كيف يرد على الناس باسمك. اكتب: من أنت، كيف ترد، وش ما يرد عليه، ومتى يحوّل لك. وفي الأخير سطر يبدأ بـ «الرد المحايد:».
      </p>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={12} dir="rtl" className="w-full bg-white/[0.04] border border-white/10 rounded-xl p-3 text-base leading-7 font-cairo" />
    </section>
  );
}

function Stat({ label, value }) {
  return (
    <div className="glass rounded-2xl p-3.5">
      <div className="text-xl font-bold tabular">{value}</div>
      <div className="text-sm text-white/55 mt-0.5">{label}</div>
    </div>
  );
}
