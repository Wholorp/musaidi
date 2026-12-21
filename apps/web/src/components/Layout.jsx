// شريط جانبي للشاشات الكبيرة، وشريط سفلي للجوال + حاوية للصفحات
import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { LayoutDashboard, ListChecks, Settings, LogOut, Menu, X, Wallet, StickyNote, Bot } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.jsx';

// الأقسام الخمسة. التقويم والأرشيف صاروا طرق عرض داخل المهام، والإعدادات منفصلة تحت.
const navItems = [
  { to: '/', label: 'الرئيسية', icon: LayoutDashboard },
  { to: '/tasks', label: 'المهام', icon: ListChecks },
  { to: '/finance', label: 'المالية', icon: Wallet },
  { to: '/notes', label: 'الملاحظات', icon: StickyNote },
  { to: '/bot', label: 'السكرتير', icon: Bot }
];
const settingsItem = { to: '/settings', label: 'الإعدادات', icon: Settings };

// الجوال: أول أربع أقسام ثابتة تحت، والباقي في «المزيد»
const bottomTabs = navItems.slice(0, 4);
const moreItems = [...navItems.slice(4), settingsItem];
const isActive = (to, pathname) => (to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`));

const displayName = (user) => user?.fullName || user?.username || '';

function MobileTab({ to, icon: Icon, children, onClick, active }) {
  const className = (isActive) =>
    `flex-1 flex flex-col items-center justify-center gap-1 h-16 text-xs transition ${isActive ? 'text-brand-300' : 'text-white/55'}`;
  const content = (isActive) => (
    <>
      <span className={`h-8 w-14 rounded-full flex items-center justify-center transition ${isActive ? 'bg-brand/15' : ''}`}>
        <Icon size={22} strokeWidth={1.75} />
      </span>
      <span>{children}</span>
    </>
  );
  if (onClick) return <button type="button" onClick={onClick} aria-expanded={active} className={className(active)}>{content(active)}</button>;
  return <NavLink to={to} end={to === '/'} className={({ isActive }) => className(isActive)}>{({ isActive }) => content(isActive)}</NavLink>;
}

function MobileNav({ user, onLogout }) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => setOpen(false), [pathname]);
  const inMore = moreItems.some((item) => isActive(item.to, pathname));

  return (
    <div className="md:hidden">
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-30 bg-black/60"
          >
            <motion.div
              initial={{ y: 40 }}
              animate={{ y: 0 }}
              exit={{ y: 40 }}
              onClick={(e) => e.stopPropagation()}
              className="absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto bg-ink-800 border-t border-white/10 rounded-t-3xl p-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))]"
            >
              <div className="grid grid-cols-2 gap-2">
                {moreItems.map(({ to, label, icon: Icon }) => (
                  <NavLink
                    key={to}
                    to={to}
                    className={({ isActive }) =>
                      `flex items-center gap-2.5 px-3 h-14 rounded-xl text-[15px] border transition ${
                        isActive ? 'bg-brand/10 border-brand/30 text-white' : 'bg-white/[0.03] border-white/5 text-white/70'
                      }`
                    }
                  >
                    <Icon size={20} strokeWidth={1.75} className="shrink-0" />
                    <span className="truncate">{label}</span>
                  </NavLink>
                ))}
              </div>
              <div className="flex items-center justify-between gap-3 mt-4 pt-3 border-t border-white/5">
                <div className="min-w-0">
                  <div className="text-[15px] font-semibold truncate text-white">{displayName(user)}</div>
                  <div className="text-xs text-white/45 truncate" dir="ltr">{user?.email}</div>
                </div>
                <button type="button" onClick={onLogout} className="btn-ghost shrink-0 flex items-center gap-2 text-sm px-4 h-11 rounded-xl">
                  <LogOut size={15} /> خروج
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <nav className="fixed inset-x-0 bottom-0 z-40 flex bg-ink-900/95 backdrop-blur border-t border-white/10 pb-[env(safe-area-inset-bottom)]">
        {bottomTabs.map(({ to, label, icon }) => (
          <MobileTab key={to} to={to} icon={icon}>{label}</MobileTab>
        ))}
        <MobileTab icon={open ? X : Menu} active={open || inMore} onClick={() => setOpen(!open)}>المزيد</MobileTab>
      </nav>
    </div>
  );
}

export default function Layout() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const signOut = () => { logout(); nav('/login'); };

  return (
    <div className="min-h-screen md:flex">
      <aside className="hidden md:flex w-60 shrink-0 glass border-l border-white/5 p-3 flex-col sticky top-0 h-screen">
        {/* شعار */}
        <div className="flex items-center gap-2.5 mb-8 px-2 pt-2">
          <div className="w-9 h-9 rounded-xl bg-brand-gradient flex items-center justify-center shadow-glow">
            <div className="w-3.5 h-3.5 rounded-sm bg-ink-900/90" />
          </div>
          <h1 className="text-base font-bold gradient-text leading-tight">مساعدي</h1>
        </div>

        <nav className="flex-1 space-y-0.5">
          {navItems.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                `group relative flex items-center gap-3 px-3 py-2.5 rounded-lg transition text-sm ${
                  isActive
                    ? 'bg-brand/10 text-white before:absolute before:right-0 before:top-2 before:bottom-2 before:w-0.5 before:bg-brand before:rounded-full'
                    : 'text-white/55 hover:bg-white/[0.03] hover:text-white'
                }`
              }
            >
              <Icon size={17} strokeWidth={1.75} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="pt-3 mt-3 border-t border-white/5">
          {[settingsItem].map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                `group relative flex items-center gap-3 px-3 py-2.5 rounded-lg transition text-sm ${
                  isActive
                    ? 'bg-brand/10 text-white before:absolute before:right-0 before:top-2 before:bottom-2 before:w-0.5 before:bg-brand before:rounded-full'
                    : 'text-white/55 hover:bg-white/[0.03] hover:text-white'
                }`
              }
            >
              <Icon size={17} strokeWidth={1.75} />
              <span>{label}</span>
            </NavLink>
          ))}
        </div>

        <div className="glass rounded-xl p-3 mt-4 border-white/5">
          <div className="text-xs text-white/40 mb-0.5">الحساب</div>
          <div className="text-sm font-semibold truncate text-white">{displayName(user)}</div>
          <div className="text-xs text-white/45 truncate mt-0.5" dir="ltr">{user?.email}</div>
          <button
            onClick={signOut}
            className="mt-3 w-full flex items-center justify-center gap-2 text-xs py-1.5 rounded-md bg-white/[0.03] border border-white/5 hover:bg-white/[0.06] hover:text-white text-white/60 transition"
          >
            <LogOut size={13} /> خروج
          </button>
        </div>
      </aside>

      <motion.main
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex-1 min-w-0 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[calc(6rem+env(safe-area-inset-bottom))] md:p-8 overflow-x-hidden"
      >
        <Outlet />
      </motion.main>

      <MobileNav user={user} onLogout={signOut} />

    </div>
  );
}
