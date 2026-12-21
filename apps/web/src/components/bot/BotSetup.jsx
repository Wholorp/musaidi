// تفعيل السكرتير من الموقع: مفتاح Claude، رقم البوت، ثم تشغيله وعرض رمز ربط الواتساب هنا
import { useCallback, useEffect, useState } from 'react';
import { Check, KeyRound, Link2, Loader2, Phone, Power, Smartphone, Unlink } from 'lucide-react';
import api from '../../utils/api.js';
import { errorText } from '../../utils/finance.js';
import { localPhone } from '../../utils/user.js';
import { useToast } from '../../contexts/ToastContext.jsx';
import { ErrorNote, Field, PasswordField } from '../ui/Field.jsx';

export function useBotSetup() {
  const [setup, setSetup] = useState(null);
  const reload = useCallback(() => api.get('/bot/setup').then(({ data }) => { setSetup(data); return data; }).catch(() => null), []);
  useEffect(() => { reload(); }, [reload]);
  return [setup, setSetup, reload];
}

function Step({ n, title, done, active, children }) {
  return (
    <section className={`glass rounded-2xl p-4 sm:p-5 transition ${active ? '' : 'opacity-60'}`}>
      <div className="flex items-center gap-3 mb-3">
        <span className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold shrink-0 ${done ? 'bg-brand text-ink-900' : 'bg-white/10'}`}>
          {done ? <Check size={16} /> : n}
        </span>
        <h2 className="font-bold text-lg">{title}</h2>
      </div>
      {children}
    </section>
  );
}

// مفتاح Claude: ينكتب مخفي، يتأكد منه الخادم عند Anthropic، ثم ينحفظ مشفّر
export function KeyForm({ setup, onSaved, compact = false }) {
  const toast = useToast();
  const [key, setKey] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(!setup.hasKey);

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const { data } = await api.put('/bot/setup/key', { key });
      setKey('');
      setEditing(false);
      toast.info('انحفظ المفتاح');
      onSaved(data);
    } catch (e2) {
      setErr(errorText(e2));
    } finally { setBusy(false); }
  };

  if (!editing) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[15px] text-white/75 flex items-center gap-2"><KeyRound size={16} className="text-brand-300" /> محفوظ <span dir="ltr" className="tabular text-white/50">••••{setup.keyHint}</span></span>
        <button type="button" onClick={() => setEditing(true)} className="btn-ghost h-10 px-4 rounded-xl text-sm">غيّره</button>
      </div>
    );
  }
  return (
    <form onSubmit={save} className="space-y-3">
      {!compact && (
        <p className="text-sm text-white/60 leading-relaxed">
          السكرتير يفكر بـ Claude على حسابك. سوّ مفتاح من{' '}
          <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer" className="text-brand hover:underline">console.anthropic.com</a>
          {' '}والصقه هنا. ينحفظ مشفّر، وما يطلع لأحد بعدها.
        </p>
      )}
      <PasswordField label="مفتاح Claude (API key)" dir="ltr" autoComplete="off" placeholder="sk-ant-…" value={key} onChange={(e) => { setErr(''); setKey(e.target.value); }} />
      {err && <ErrorNote>{err}</ErrorNote>}
      <div className="flex gap-2">
        <button disabled={busy || !key.trim()} className="btn-primary h-11 px-5 rounded-xl text-[15px] flex items-center gap-2">
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />} {busy ? 'يتأكد…' : 'تأكد واحفظ'}
        </button>
        {setup.hasKey && <button type="button" onClick={() => setEditing(false)} className="btn-ghost h-11 px-4 rounded-xl text-sm">إلغاء</button>}
      </div>
    </form>
  );
}

function PhoneForm({ setup, onSaved }) {
  const [phone, setPhone] = useState(localPhone(setup.phone));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { data } = await api.put('/bot/setup/phone', { phone });
      onSaved(data);
    } catch (e2) { setErr(errorText(e2)); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={save} className="space-y-3">
      <p className="text-sm text-white/60 leading-relaxed">الرقم اللي بيرد على الناس. لازم يكون عليه واتساب في جوال عندك، لأنك بتكتب فيه رمز الربط.</p>
      <Field label="رقم واتساب البوت" dir="ltr" inputMode="tel" placeholder="05x xxx xxxx" value={phone} onChange={(e) => { setErr(''); setPhone(e.target.value); }} />
      {err && <ErrorNote>{err}</ErrorNote>}
      <button disabled={busy || !phone.trim() || phone === localPhone(setup.phone)} className="btn-primary h-11 px-5 rounded-xl text-[15px] flex items-center gap-2">
        <Phone size={16} /> احفظ الرقم
      </button>
    </form>
  );
}

const formatCode = (code) => (code && code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code);

function LinkStep({ setup, onChange }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const post = async (path, done) => {
    setBusy(true);
    try {
      const { data } = await api.post(path);
      onChange(data);
      if (done) toast.info(done);
    } catch (err) { toast.error(errorText(err)); } finally { setBusy(false); }
  };

  if (!setup.running) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-white/60 leading-relaxed">نشغّل البوت على الخادم، ويطلع لك هنا رمز من 8 خانات تكتبه في واتساب جوال البوت.</p>
        <button disabled={busy || !setup.hasKey || !setup.phone} onClick={() => post('/bot/setup/start')} className="btn-primary h-12 px-5 rounded-xl text-[15px] flex items-center gap-2">
          {busy ? <Loader2 size={18} className="animate-spin" /> : <Power size={18} />} شغّل البوت وطلّع رمز الربط
        </button>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      {setup.code ? (
        <div className="text-center rounded-2xl bg-brand/10 border border-brand/30 p-5">
          <div className="text-xs text-white/55 mb-2">رمز الربط</div>
          <div dir="ltr" className="text-4xl font-bold tabular tracking-[0.2em] select-all">{formatCode(setup.code)}</div>
          <div className="text-xs text-white/45 mt-2">يتجدد كل 3 دقايق، والصفحة تجيب الجديد لحالها</div>
        </div>
      ) : (
        <div className="flex items-center justify-center gap-2 text-white/60 text-sm py-6">
          <Loader2 size={18} className="animate-spin" /> {setup.starting ? 'يشغّل البوت…' : 'ينتظر الرمز من واتساب…'}
        </div>
      )}
      <ol className="space-y-2 text-[15px] text-white/75 list-decimal pr-5 leading-relaxed">
        <li>افتح واتساب في الجوال اللي فيه رقم البوت <span dir="ltr" className="tabular">{localPhone(setup.phone)}</span>.</li>
        <li>⋮ ثم «الأجهزة المرتبطة» ثم «ربط جهاز».</li>
        <li>اختر «الربط برقم الهاتف بدلاً من ذلك» واكتب الرمز.</li>
      </ol>
      <p className="text-xs text-amber-200/80 leading-relaxed">لا توقفه وتشغّله كثير: واتساب يوقف إصدار الرموز للرقم ساعات إذا تكررت الطلبات.</p>
      <button disabled={busy} onClick={() => post('/bot/setup/stop', 'وقّفت البوت')} className="btn-ghost h-11 px-4 rounded-xl text-sm">أوقفه</button>
    </div>
  );
}

// الخطوات الثلاث لين ينربط الواتساب. onLinked ينادى أول ما يتصل
export default function BotSetup({ setup, setSetup, reload, onLinked }) {
  useEffect(() => {
    if (!setup.running) return undefined;
    const timer = setInterval(() => reload().then((d) => d?.connected && onLinked()), 3000);
    return () => clearInterval(timer);
  }, [setup.running, reload, onLinked]);

  const keyDone = setup.hasKey;
  const phoneDone = Boolean(setup.phone);
  return (
    <div className="max-w-2xl space-y-4">
      <Step n={1} title="مفتاح Claude" done={keyDone} active>
        <KeyForm setup={setup} onSaved={setSetup} />
      </Step>
      <Step n={2} title="رقم البوت" done={phoneDone} active={keyDone}>
        {keyDone ? <PhoneForm setup={setup} onSaved={setSetup} /> : <p className="text-sm text-white/50">بعد المفتاح.</p>}
      </Step>
      <Step n={3} title="ربط الواتساب" done={setup.connected} active={keyDone && phoneDone}>
        {keyDone && phoneDone ? <LinkStep setup={setup} onChange={setSetup} /> : <p className="text-sm text-white/50">بعد المفتاح والرقم.</p>}
      </Step>
    </div>
  );
}

// بعد الربط: المفتاح والتشغيل وفك الربط، تحت صفحة السكرتير
export function BotControls({ setup, setSetup }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const post = async (path, done, ask) => {
    if (ask && !confirm(ask)) return;
    setBusy(true);
    try { const { data } = await api.post(path); setSetup(data); toast.info(done); }
    catch (err) { toast.error(errorText(err)); } finally { setBusy(false); }
  };
  return (
    <section className="glass rounded-2xl p-4 sm:p-5 space-y-4">
      <h2 className="font-semibold text-lg flex items-center gap-2"><Smartphone size={18} className="text-brand-300" /> التشغيل والربط</h2>
      <div className="text-[15px] text-white/70 flex items-center gap-2"><Link2 size={16} /> رقم البوت <span dir="ltr" className="tabular">{localPhone(setup.phone)}</span></div>
      <KeyForm setup={setup} onSaved={setSetup} compact />
      <div className="flex flex-wrap gap-2 pt-1">
        {setup.running
          ? <button disabled={busy} onClick={() => post('/bot/setup/stop', 'وقّفت البوت')} className="btn-ghost h-11 px-4 rounded-xl text-sm flex items-center gap-2"><Power size={16} /> أطفئ البوت</button>
          : <button disabled={busy} onClick={() => post('/bot/setup/start', 'شغّلته')} className="btn-primary h-11 px-4 rounded-xl text-sm flex items-center gap-2"><Power size={16} /> شغّل البوت</button>}
        <button disabled={busy} onClick={() => post('/bot/setup/unlink', 'انفك الربط', 'تفك ربط الواتساب؟ بتحتاج رمز ربط جديد عشان يرجع.')} className="btn-ghost h-11 px-4 rounded-xl text-sm text-rose-200 flex items-center gap-2"><Unlink size={16} /> فك ربط الواتساب</button>
      </div>
    </section>
  );
}
