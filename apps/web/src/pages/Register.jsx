import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.jsx';
import AuthShell from '../components/AuthShell.jsx';
import { ErrorNote, Field, PasswordField } from '../components/ui/Field.jsx';

// التسجيل يطلب الإيميل وكلمة المرور بس. الاسم وباقي البيانات تنسأل بعدها خطوة خطوة
export default function Register() {
  const { register } = useAuth();
  const nav = useNavigate();
  const [form, setForm] = useState({ email: '', password: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const short = form.password.length > 0 && form.password.length < 8;

  const submit = async (e) => {
    e.preventDefault();
    if (form.password.length < 8) return setErr('كلمة المرور لازم 8 أحرف أو أكثر');
    setErr(''); setBusy(true);
    try {
      await register(form.email, form.password);
      nav('/welcome', { replace: true });
    } catch (e) {
      setErr(e.response?.data?.error || 'ما قدرنا نوصل للخادم. تأكد من النت وجرّب');
    } finally { setBusy(false); }
  };

  return (
    <AuthShell
      title="حساب جديد"
      subtitle="دقيقة وحدة، وبعدها نسألك كم سؤال بسيط عشان نجهز لك كل شي."
      footer={<>عندك حساب؟ <Link to="/login" className="text-brand-300 font-semibold py-2 inline-block">ادخل</Link></>}
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field
          label="الإيميل"
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          dir="ltr"
          required
          value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })}
        />
        <div>
          <PasswordField
            autoComplete="new-password"
            dir="ltr"
            required
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
          />
          <p className={`text-xs mt-1.5 ${short ? 'text-amber-300' : 'text-white/40'}`}>8 أحرف أو أكثر</p>
        </div>
        <ErrorNote>{err}</ErrorNote>
        <button disabled={busy || !form.email || !form.password} className="btn-primary w-full h-12 rounded-xl flex items-center justify-center gap-2 text-base">
          {busy ? 'لحظة…' : <>التالي <ArrowLeft size={18} /></>}
        </button>
      </form>
    </AuthShell>
  );
}
