// الترحيب: سؤال واحد بكل شاشة. كل خطوة تنحفظ على طول، فلو طلع وفتح ثاني يكمل من مكانه
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft, ArrowRight, GraduationCap, Briefcase, Store, Laptop, User,
  ListChecks, Wallet, BellRing, MessagesSquare, StickyNote, BookOpen, Check, MessageCircle
} from 'lucide-react';
import { localPhone } from '../utils/user.js';
import { useAuth } from '../contexts/AuthContext.jsx';
import { Choices, ErrorNote, Field, TextArea } from '../components/ui/Field.jsx';
import { Logo } from '../components/AuthShell.jsx';
import { PALETTES, applyPalette } from '../utils/palette.js';

const OCCUPATIONS = [
  { key: 'student', label: 'طالب', icon: GraduationCap },
  { key: 'employee', label: 'موظف', icon: Briefcase },
  { key: 'business', label: 'صاحب عمل', icon: Store },
  { key: 'freelancer', label: 'عمل حر', icon: Laptop },
  { key: 'other', label: 'غير ذلك', icon: User }
];

const INTERESTS = [
  { key: 'tasks', label: 'تنظيم مهامي', icon: ListChecks },
  { key: 'reminders', label: 'تذكيري بالمواعيد', icon: BellRing },
  { key: 'money', label: 'متابعة فلوسي', icon: Wallet },
  { key: 'customers', label: 'الرد على عملائي', icon: MessagesSquare },
  { key: 'notes', label: 'حفظ ملاحظاتي', icon: StickyNote },
  { key: 'study', label: 'مذاكرتي', icon: BookOpen }
];

export default function Welcome() {
  const { user, saveProfile } = useAuth();
  const nav = useNavigate();
  const [form, setForm] = useState(() => ({
    fullName: user?.fullName || '',
    phone: localPhone(user?.phone),
    occupation: user?.occupation || '',
    interests: user?.interests || [],
    about: user?.about || '',
    city: user?.city || '',
    palette: user?.palette || 'iris'
  }));
  const [step, setStep] = useState(0);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (patch) => { setErr(''); setForm((f) => ({ ...f, ...patch })); };
  const firstName = form.fullName.trim().split(/\s+/)[0] || '';

  useEffect(() => { if (user?.onboarded) nav('/', { replace: true }); }, [user, nav]);

  const steps = useMemo(() => [
    {
      title: 'وش نسميك؟',
      subtitle: 'اسمك اللي تبي البوت يناديك فيه.',
      fields: ['fullName'],
      ready: form.fullName.trim().length >= 2,
      body: (
        <Field
          placeholder="مثال: محمد العتيبي"
          autoComplete="name"
          enterKeyHint="next"
          autoFocus
          value={form.fullName}
          onChange={(e) => set({ fullName: e.target.value })}
        />
      )
    },
    {
      title: `رقم جوالك${firstName ? ` يا ${firstName}` : ''}`,
      subtitle: 'الرقم اللي عليه واتسابك. البوت يكلمك عليه.',
      fields: ['phone'],
      ready: form.phone.replace(/\D/g, '').length >= 9,
      body: (
        <Field
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          enterKeyHint="next"
          dir="ltr"
          placeholder="05x xxx xxxx"
          hint="يكفي تكتبه مثل ما تكتبه عادة، نرتّبه حنا."
          autoFocus
          value={form.phone}
          onChange={(e) => set({ phone: e.target.value })}
        />
      )
    },
    {
      title: 'وش تشتغل؟',
      subtitle: 'عشان نرتب لك الموقع على حسب يومك.',
      fields: ['occupation'],
      ready: Boolean(form.occupation),
      autoNext: true,
      body: <Choices options={OCCUPATIONS} value={form.occupation} onChange={(occupation) => set({ occupation })} />
    },
    {
      title: 'وش تبي نساعدك فيه؟',
      subtitle: 'اختر اللي يهمك، تقدر تختار أكثر من وحدة.',
      fields: ['interests'],
      ready: form.interests.length > 0,
      body: <Choices multiple options={INTERESTS} value={form.interests} onChange={(interests) => set({ interests })} />
    },
    {
      title: 'عرّفنا عليك',
      subtitle: 'اختياري. البوت يستخدمه عشان يفهمك ويرد مثلك.',
      fields: ['about', 'city'],
      ready: true,
      optional: true,
      body: (
        <div className="space-y-4">
          <TextArea
            label="نبذة قصيرة"
            placeholder="مثال: عندي محل ورد في جدة، وأغلب عملائي يسألون عن التوصيل والأسعار."
            maxLength={400}
            value={form.about}
            onChange={(e) => set({ about: e.target.value })}
            hint={`${form.about.length}/400`}
          />
          <Field label="مدينتك" autoComplete="address-level2" placeholder="الرياض" value={form.city} onChange={(e) => set({ city: e.target.value })} />
        </div>
      )
    },
    {
      title: 'اختر لونك',
      subtitle: 'تقدر تغيّره بعدين من الإعدادات.',
      fields: ['palette'],
      ready: true,
      body: (
        <div className="grid grid-cols-2 gap-3">
          {PALETTES.map(({ key, label, swatch }) => (
            <button
              key={key}
              type="button"
              aria-pressed={form.palette === key}
              onClick={() => { set({ palette: key }); applyPalette(key); }}
              className={`h-24 rounded-2xl border p-3 flex flex-col justify-between text-start transition ${
                form.palette === key ? 'border-white/60 bg-white/[0.06]' : 'border-white/10 bg-white/[0.02]'
              }`}
            >
              <span className="flex -space-x-2 space-x-reverse">
                {swatch.map((c) => <span key={c} className="w-7 h-7 rounded-full border-2 border-ink-900" style={{ background: c }} />)}
              </span>
              <span className="flex items-center justify-between text-[15px]">
                {label}
                {form.palette === key && <Check size={18} />}
              </span>
            </button>
          ))}
        </div>
      )
    }
  ], [form, firstName]);

  const done = step >= steps.length;
  const current = steps[step];

  const save = async (finish = false) => {
    const fields = finish ? {} : Object.fromEntries(current.fields.map((k) => [k, form[k]]));
    setBusy(true); setErr('');
    try {
      await saveProfile(finish ? { ...fields, finish: true } : fields);
      return true;
    } catch (e) {
      setErr(e.response?.data?.error || 'ما انحفظ، تأكد من النت وجرّب');
      return false;
    } finally { setBusy(false); }
  };

  const next = async (e) => {
    e?.preventDefault();
    if (!current.ready || busy) return;
    if (await save()) setStep(step + 1);
  };

  const pickAndGo = async (patch) => {
    set(patch);
    setBusy(true);
    try {
      await saveProfile(patch);
      setStep((s) => s + 1);
    } catch (e) {
      setErr(e.response?.data?.error || 'ما انحفظ، تأكد من النت وجرّب');
    } finally { setBusy(false); }
  };

  const finish = async () => { if (await save(true)) nav('/', { replace: true }); };

  return (
    <div className="min-h-[100dvh] flex flex-col max-w-md mx-auto px-5 pt-[max(1rem,env(safe-area-inset-top))]">
      <div className="flex items-center gap-3 h-14">
        <button
          type="button"
          onClick={() => setStep(Math.max(0, step - 1))}
          className={`w-11 h-11 -ms-2 rounded-full flex items-center justify-center text-white/70 ${step === 0 || done ? 'invisible' : ''}`}
          aria-label="رجوع"
        >
          <ArrowRight size={22} />
        </button>
        <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden" aria-hidden>
          <motion.div className="h-full bg-brand-gradient" animate={{ width: `${(Math.min(step, steps.length) / steps.length) * 100}%` }} />
        </div>
        <span className="text-xs text-white/45 tabular w-10 text-end">{Math.min(step + 1, steps.length)}/{steps.length}</span>
      </div>

      <AnimatePresence mode="wait">
        {!done ? (
          <motion.form
            key={step}
            onSubmit={next}
            initial={{ opacity: 0, x: -24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 24 }}
            transition={{ duration: 0.18 }}
            className="flex-1 flex flex-col"
          >
            <div className="pt-6">
              <h1 className="text-[28px] font-bold leading-tight">{current.title}</h1>
              <p className="text-base text-white/55 mt-2">{current.subtitle}</p>
            </div>
            <div className="mt-8">
              {current.autoNext
                ? <Choices options={OCCUPATIONS} value={form.occupation} onChange={(occupation) => pickAndGo({ occupation })} />
                : current.body}
            </div>
            <div className="mt-4"><ErrorNote>{err}</ErrorNote></div>

            <div className="sticky bottom-0 mt-auto pt-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] bg-gradient-to-t from-ink-900 via-ink-900/95 to-transparent">
              {!current.autoNext && (
                <button disabled={!current.ready || busy} className="btn-primary w-full h-12 rounded-xl flex items-center justify-center gap-2 text-base">
                  {busy ? 'لحظة…' : <>التالي <ArrowLeft size={18} /></>}
                </button>
              )}
              {current.optional && (
                <button type="button" onClick={() => setStep(step + 1)} className="w-full h-11 mt-2 text-sm text-white/55">تخطي</button>
              )}
            </div>
          </motion.form>
        ) : (
          <motion.div key="done" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="flex-1 flex flex-col">
            <div className="pt-10 text-center">
              <div className="mx-auto w-fit"><Logo size={64} /></div>
              <h1 className="text-[28px] font-bold mt-6">جاهز يا {firstName || 'بطل'}</h1>
              <p className="text-base text-white/55 mt-2">حسابك جهز. باقي خطوة وحدة علينا حنا.</p>
            </div>
            <div className="glass rounded-2xl p-4 mt-8 flex gap-3">
              <div className="w-11 h-11 rounded-xl bg-brand/15 text-brand-300 flex items-center justify-center shrink-0"><MessageCircle size={22} /></div>
              <div className="text-[15px] leading-relaxed">
                <div className="font-semibold">ربط الواتساب</div>
                <p className="text-white/60 mt-1">بنتواصل معك ونربط البوت بواتسابك. كل اللي عليك تمسح رمز QR من جوالك، ثواني وتخلص.</p>
              </div>
            </div>
            <div className="mt-4"><ErrorNote>{err}</ErrorNote></div>
            <div className="mt-auto pt-6 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
              <button onClick={finish} disabled={busy} className="btn-primary w-full h-12 rounded-xl text-base">{busy ? 'لحظة…' : 'ابدأ'}</button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
