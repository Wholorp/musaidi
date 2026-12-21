// حقول إدخال مريحة للجوال: خط 16px، ارتفاع 48px، ولوحة المفاتيح المناسبة لكل نوع
import { useId, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

const base = 'w-full h-12 px-4 rounded-xl bg-white/[0.04] border border-white/10 text-base text-white placeholder:text-white/30';

export function Field({ label, hint, error, className = '', ...input }) {
  const id = useId();
  return (
    <div className={className}>
      {label && <label htmlFor={id} className="block text-sm text-white/70 mb-1.5">{label}</label>}
      <input id={id} className={base} aria-invalid={Boolean(error)} {...input} />
      {error ? <p className="text-xs text-rose-300 mt-1.5">{error}</p> : hint && <p className="text-xs text-white/40 mt-1.5">{hint}</p>}
    </div>
  );
}

export function PasswordField({ label = 'كلمة المرور', ...input }) {
  const id = useId();
  const [shown, setShown] = useState(false);
  return (
    <div>
      <label htmlFor={id} className="block text-sm text-white/70 mb-1.5">{label}</label>
      <div className="relative">
        <input id={id} type={shown ? 'text' : 'password'} className={`${base} ps-4 pe-12`} {...input} />
        <button
          type="button"
          onClick={() => setShown(!shown)}
          aria-label={shown ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
          className="absolute inset-y-0 end-0 w-12 flex items-center justify-center text-white/50 hover:text-white"
        >
          {shown ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
    </div>
  );
}

export function TextArea({ label, hint, className = '', ...input }) {
  const id = useId();
  return (
    <div className={className}>
      {label && <label htmlFor={id} className="block text-sm text-white/70 mb-1.5">{label}</label>}
      <textarea id={id} className={`${base} h-auto min-h-28 py-3 leading-relaxed resize-none`} {...input} />
      {hint && <p className="text-xs text-white/40 mt-1.5">{hint}</p>}
    </div>
  );
}

// أزرار اختيار كبيرة بدل القوائم المنسدلة. multiple يسمح بأكثر من اختيار
export function Choices({ options, value, onChange, multiple = false, columns = 2 }) {
  const selected = (key) => (multiple ? value.includes(key) : value === key);
  const toggle = (key) => {
    if (!multiple) return onChange(key);
    onChange(value.includes(key) ? value.filter((k) => k !== key) : [...value, key]);
  };
  return (
    <div className={`grid gap-2.5 ${columns === 1 ? 'grid-cols-1' : 'grid-cols-2'}`} role={multiple ? 'group' : 'radiogroup'}>
      {options.map(({ key, label, icon: Icon, note }) => (
        <button
          key={key}
          type="button"
          role={multiple ? 'checkbox' : 'radio'}
          aria-checked={selected(key)}
          onClick={() => toggle(key)}
          className={`min-h-14 px-3.5 py-3 rounded-xl border text-start flex items-center gap-3 transition ${
            selected(key) ? 'bg-brand/15 border-brand/60 text-white' : 'bg-white/[0.03] border-white/10 text-white/75 active:bg-white/[0.06]'
          }`}
        >
          {Icon && <Icon size={20} strokeWidth={1.75} className={selected(key) ? 'text-brand-300 shrink-0' : 'text-white/45 shrink-0'} />}
          <span className="min-w-0">
            <span className="block text-[15px] leading-tight">{label}</span>
            {note && <span className="block text-xs text-white/45 mt-0.5">{note}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}

export function ErrorNote({ children }) {
  if (!children) return null;
  return <div role="alert" className="text-rose-200 text-sm bg-rose-500/10 border border-rose-500/25 rounded-xl px-4 py-3">{children}</div>;
}
