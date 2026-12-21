// إطار صفحات الدخول والتسجيل: شعار فوق، ونموذج بعرض الشاشة على الجوال
export function Logo({ size = 40 }) {
  return (
    <div className="rounded-2xl bg-brand-gradient flex items-center justify-center shadow-glow" style={{ width: size, height: size }}>
      <div className="rounded-md bg-ink-900/90" style={{ width: size * 0.36, height: size * 0.36 }} />
    </div>
  );
}

export default function AuthShell({ title, subtitle, children, footer }) {
  return (
    <div className="min-h-[100dvh] flex flex-col px-5 pt-[max(2.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:items-center sm:justify-center">
      <div className="w-full sm:max-w-md sm:glass sm:rounded-3xl sm:p-8">
        <Logo />
        <h1 className="text-[28px] font-bold mt-6 leading-tight">{title}</h1>
        {subtitle && <p className="text-base text-white/55 mt-2">{subtitle}</p>}
        <div className="mt-8">{children}</div>
        {footer && <div className="text-center text-sm text-white/55 mt-8">{footer}</div>}
      </div>
    </div>
  );
}
