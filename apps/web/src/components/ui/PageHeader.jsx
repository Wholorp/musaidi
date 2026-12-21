// رأس موحّد لكل صفحة: العنوان والوصف في البداية، والزر الرئيسي في النهاية،
// وتحتهم أي شي يخص الصفحة كلها (تبويبات، حالة).
export default function PageHeader({ icon: Icon, title, subtitle, action, children }) {
  return (
    <header className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl md:text-3xl font-bold flex items-center gap-2.5">
            {Icon && <Icon size={26} strokeWidth={1.75} className="text-brand shrink-0" />}
            <span className="gradient-text">{title}</span>
          </h1>
          {subtitle && <p className="text-white/55 text-sm mt-1">{subtitle}</p>}
        </div>
        {action && <div className="w-full sm:w-auto flex gap-2">{action}</div>}
      </div>
      {children}
    </header>
  );
}

// الزر الرئيسي: نفس الشكل والمكان في كل صفحة
export function PrimaryAction({ icon: Icon, children, className = '', ...props }) {
  return (
    <button
      type="button"
      className={`btn-primary flex-1 sm:flex-none h-11 px-5 rounded-xl flex items-center justify-center gap-2 text-[15px] ${className}`}
      {...props}
    >
      {Icon && <Icon size={18} />} {children}
    </button>
  );
}

export function SecondaryAction({ icon: Icon, children, className = '', ...props }) {
  return (
    <button
      type="button"
      className={`btn-ghost flex-1 sm:flex-none h-11 px-4 rounded-xl flex items-center justify-center gap-2 text-sm ${className}`}
      {...props}
    >
      {Icon && <Icon size={16} />} {children}
    </button>
  );
}
