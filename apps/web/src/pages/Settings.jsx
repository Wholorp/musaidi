// الإعدادات: بياناتي، اللون، الكالندر، كلمة المرور
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Calendar, Check, Copy, LogOut, Palette, Settings as SettingsIcon, ShieldCheck, User } from 'lucide-react';
import api from '../utils/api.js';
import { localPhone } from '../utils/user.js';
import { useAuth } from '../contexts/AuthContext.jsx';
import { useToast } from '../contexts/ToastContext.jsx';
import { Choices, ErrorNote, Field, PasswordField, TextArea } from '../components/ui/Field.jsx';
import { PALETTES, applyPalette } from '../utils/palette.js';
import { errorText } from '../utils/finance.js';
import PageHeader from '../components/ui/PageHeader.jsx';

const OCCUPATIONS = [
  { key: 'student', label: 'طالب' },
  { key: 'employee', label: 'موظف' },
  { key: 'business', label: 'صاحب عمل' },
  { key: 'freelancer', label: 'عمل حر' },
  { key: 'other', label: 'غير ذلك' }
];

export default function Settings() {
  const { logout } = useAuth();
  const nav = useNavigate();
  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <PageHeader icon={SettingsIcon} title="الإعدادات" subtitle="حسابك، شكل التطبيق، والربط مع غيره." />
      <div className="max-w-2xl space-y-6">
      <Group title="الحساب">
        <Profile />
        <Password />
      </Group>
      <Group title="المظهر">
        <Colors />
      </Group>
      <Group title="الربط">
        <CalendarSync />
      </Group>
      <button
        onClick={() => { logout(); nav('/login'); }}
        className="btn-ghost w-full h-12 rounded-xl flex items-center justify-center gap-2 text-[15px] text-rose-200"
      >
        <LogOut size={18} /> تسجيل خروج
      </button>
      </div>
    </div>
  );
}

// مجموعة إعدادات متشابهة تحت عنوان واحد
function Group({ title, children }) {
  return (
    <div className="space-y-3">
      <h2 className="text-xs font-semibold text-white/40 px-1">{title}</h2>
      {children}
    </div>
  );
}

function Section({ icon: Icon, title, subtitle, children }) {
  return (
    <section className="glass rounded-2xl p-4 sm:p-6">
      <div className="flex items-center gap-3 mb-5">
        <div className="w-10 h-10 rounded-xl bg-brand/15 text-brand-300 flex items-center justify-center shrink-0"><Icon size={20} /></div>
        <div className="min-w-0">
          <h2 className="font-bold text-lg leading-tight">{title}</h2>
          {subtitle && <p className="text-sm text-white/50 mt-0.5">{subtitle}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

function Profile() {
  const { user, saveProfile } = useAuth();
  const toast = useToast();
  const [form, setForm] = useState({
    fullName: user?.fullName || '', phone: localPhone(user?.phone), occupation: user?.occupation || '',
    about: user?.about || '', city: user?.city || ''
  });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (patch) => { setErr(''); setForm((f) => ({ ...f, ...patch })); };

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveProfile(form);
      toast.info('انحفظت بياناتك');
    } catch (e) {
      setErr(errorText(e));
    } finally { setBusy(false); }
  };

  return (
    <Section icon={User} title="بياناتي" subtitle="البوت يستخدم اسمك ونبذتك في ردوده.">
      <form onSubmit={save} className="space-y-4">
        <Field label="الاسم" autoComplete="name" value={form.fullName} onChange={(e) => set({ fullName: e.target.value })} />
        <Field
          label="رقم الجوال"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          dir="ltr"
          placeholder="05x xxx xxxx"
          value={form.phone}
          onChange={(e) => set({ phone: e.target.value })}
        />
        <div>
          <div className="text-sm text-white/70 mb-1.5">وش تشتغل</div>
          <Choices options={OCCUPATIONS} value={form.occupation} onChange={(occupation) => set({ occupation })} />
        </div>
        <TextArea label="نبذة عنك" maxLength={400} value={form.about} onChange={(e) => set({ about: e.target.value })} hint={`${form.about.length}/400`} />
        <Field label="المدينة" autoComplete="address-level2" value={form.city} onChange={(e) => set({ city: e.target.value })} />
        <ErrorNote>{err}</ErrorNote>
        <button disabled={busy} className="btn-primary w-full h-12 rounded-xl text-[15px]">{busy ? 'لحظة…' : 'حفظ'}</button>
      </form>
    </Section>
  );
}

function Colors() {
  const { user, saveProfile } = useAuth();
  const toast = useToast();
  const pick = async (key) => {
    const before = user?.palette || 'iris';
    applyPalette(key);
    try {
      await saveProfile({ palette: key });
    } catch (e) {
      applyPalette(before);
      toast.error(errorText(e));
    }
  };
  return (
    <Section icon={Palette} title="لون التطبيق">
      <div className="grid grid-cols-2 gap-3">
        {PALETTES.map(({ key, label, swatch }) => {
          const active = (user?.palette || 'iris') === key;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={active}
              onClick={() => pick(key)}
              className={`h-16 rounded-xl border px-3 flex items-center gap-3 transition ${active ? 'border-white/60 bg-white/[0.06]' : 'border-white/10 bg-white/[0.02]'}`}
            >
              <span className="flex -space-x-2 space-x-reverse shrink-0">
                {swatch.map((c) => <span key={c} className="w-6 h-6 rounded-full border-2 border-ink-900" style={{ background: c }} />)}
              </span>
              <span className="text-[15px] flex-1 text-start">{label}</span>
              {active && <Check size={18} />}
            </button>
          );
        })}
      </div>
    </Section>
  );
}

// رابط اشتراك يخلي المهام تطلع في Google Calendar على الجوال
function CalendarSync() {
  const toast = useToast();
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = () => api.get('/calendar/info').then(({ data }) => setInfo(data)).catch(() => setInfo({}));
  useEffect(() => { load(); }, []);

  const run = async (request) => {
    setBusy(true);
    try { await request(); await load(); } catch (e) { toast.error(errorText(e)); } finally { setBusy(false); }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(info.httpsUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error('ما قدرنا ننسخ. اضغط مطولاً على الرابط وانسخه');
    }
  };

  return (
    <Section icon={Calendar} title="مهامك في الكالندر" subtitle="تطلع مواعيد مهامك في تقويم جوالك لحالها.">
      {!info ? (
        <div className="text-sm text-white/50">لحظة…</div>
      ) : !info.token ? (
        <button onClick={() => run(() => api.post('/calendar/regenerate'))} disabled={busy} className="btn-primary w-full h-12 rounded-xl text-[15px]">
          {busy ? 'لحظة…' : 'فعّل الربط'}
        </button>
      ) : (
        <div className="space-y-4">
          <div className="flex items-stretch gap-2">
            <div className="flex-1 min-w-0 h-12 px-3 rounded-xl bg-white/[0.04] border border-white/10 text-xs text-white/70 flex items-center overflow-x-auto whitespace-nowrap" dir="ltr">
              {info.httpsUrl}
            </div>
            <button onClick={copy} aria-label="نسخ الرابط" className="btn-ghost w-12 h-12 rounded-xl flex items-center justify-center shrink-0">
              {copied ? <Check size={18} /> : <Copy size={18} />}
            </button>
          </div>
          <ol className="space-y-2 text-sm text-white/75 list-decimal pr-5 leading-relaxed">
            <li>انسخ الرابط اللي فوق.</li>
            <li>افتح <span dir="ltr">calendar.google.com</span> من المتصفح (مو التطبيق).</li>
            <li>من القائمة: «تقويمات أخرى» ثم + ثم «من عنوان URL».</li>
            <li>الصق الرابط واضغط «إضافة تقويم». بعدها تطلع مهامك في تطبيق التقويم على جوالك.</li>
          </ol>
          <p className="text-xs text-white/45">التقويم يعرض المهام بس. التعديل يكون من هنا.</p>
          <button
            onClick={() => confirm('بيوقف الربط، والرابط القديم ما بيشتغل. متأكد؟') && run(() => api.post('/calendar/revoke'))}
            className="h-11 px-2 text-sm text-rose-300"
          >
            إيقاف الربط
          </button>
        </div>
      )}
    </Section>
  );
}

function Password() {
  const toast = useToast();
  const [form, setForm] = useState({ current: '', next: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async (e) => {
    e.preventDefault();
    if (form.next.length < 8) return setErr('الجديدة لازم 8 أحرف أو أكثر');
    setBusy(true); setErr('');
    try {
      await api.put('/auth/password', form);
      setForm({ current: '', next: '' });
      toast.info('تغيّرت كلمة المرور');
    } catch (e) {
      setErr(errorText(e));
    } finally { setBusy(false); }
  };

  return (
    <Section icon={ShieldCheck} title="كلمة المرور">
      <form onSubmit={save} className="space-y-4">
        <PasswordField label="الحالية" autoComplete="current-password" dir="ltr" value={form.current} onChange={(e) => setForm({ ...form, current: e.target.value })} />
        <PasswordField label="الجديدة" autoComplete="new-password" dir="ltr" value={form.next} onChange={(e) => setForm({ ...form, next: e.target.value })} />
        <ErrorNote>{err}</ErrorNote>
        <button disabled={busy || !form.current || !form.next} className="btn-ghost w-full h-12 rounded-xl text-[15px]">{busy ? 'لحظة…' : 'غيّر كلمة المرور'}</button>
      </form>
    </Section>
  );
}
