import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LogIn } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.jsx';
import AuthShell from '../components/AuthShell.jsx';
import { ErrorNote, Field, PasswordField } from '../components/ui/Field.jsx';

export default function Login() {
  const { login } = useAuth();
  const nav = useNavigate();
  const [form, setForm] = useState({ email: '', password: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setErr(''); setBusy(true);
    try {
      const user = await login(form.email, form.password);
      nav(user.onboarded ? '/' : '/welcome', { replace: true });
    } catch (e) {
      setErr(e.response?.data?.error || 'ما قدرنا نوصل للخادم. تأكد من النت وجرّب');
    } finally { setBusy(false); }
  };

  return (
    <AuthShell
      title="أهلاً من جديد"
      subtitle="ادخل بإيميلك وكلمة المرور."
      footer={<>ما عندك حساب؟ <Link to="/register" className="text-brand-300 font-semibold py-2 inline-block">سجّل الحين</Link></>}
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
        <PasswordField
          autoComplete="current-password"
          dir="ltr"
          required
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
        />
        <ErrorNote>{err}</ErrorNote>
        <button disabled={busy || !form.email || !form.password} className="btn-primary w-full h-12 rounded-xl flex items-center justify-center gap-2 text-base">
          <LogIn size={18} /> {busy ? 'لحظة…' : 'دخول'}
        </button>
      </form>
    </AuthShell>
  );
}
