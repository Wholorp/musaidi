// نظام إشعارات خفيف + رسائل تشجيع دوّارة
import { createContext, useContext, useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { CheckCircle2, Flame, Trophy, Sparkles, X } from 'lucide-react';

const ToastCtx = createContext(null);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const remove = useCallback((id) => {
    setToasts((xs) => xs.filter((t) => t.id !== id));
  }, []);

  const show = useCallback((opts) => {
    const id = Date.now() + Math.random();
    const toast = {
      id,
      kind: opts.kind || 'success',
      title: opts.title,
      message: opts.message,
      duration: opts.duration ?? 2500
    };
    setToasts((xs) => [...xs, toast]);
    setTimeout(() => remove(id), toast.duration);
  }, [remove]);

  const info = useCallback((message) => show({ kind: 'info', message, duration: 2000 }), [show]);
  const error = useCallback((message) => show({ kind: 'error', message, duration: 3000 }), [show]);

  return (
    <ToastCtx.Provider value={{ show, info, error }}>
      {children}
      <ToastContainer toasts={toasts} remove={remove} />
    </ToastCtx.Provider>
  );
}

function ToastContainer({ toasts, remove }) {
  return (
    <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] flex flex-col items-center gap-2 pointer-events-none">
      <AnimatePresence mode="popLayout">
        {toasts.map((t) => <ToastItem key={t.id} t={t} onClose={() => remove(t.id)} />)}
      </AnimatePresence>
    </div>
  );
}

function ToastItem({ t, onClose }) {
  const style = {
    success:   { icon: CheckCircle2, bg: 'bg-brand/15 border-brand/40 text-brand', glow: 'shadow-glow' },
    info:      { icon: Sparkles,     bg: 'bg-white/5 border-white/10 text-white/90', glow: '' },
    error:     { icon: X,            bg: 'bg-rose-500/15 border-rose-500/40 text-rose-300', glow: '' }
  }[t.kind] || { icon: Sparkles, bg: 'bg-white/5 border-white/10 text-white/90', glow: '' };

  const Icon = style.icon;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: -20, scale: 0.9 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -10, scale: 0.95 }}
      transition={{ type: 'spring', stiffness: 380, damping: 28 }}
      className={`glass ${style.bg} ${style.glow} border rounded-xl px-4 py-2.5 pointer-events-auto min-w-[200px] max-w-sm flex items-center gap-2.5`}
      onClick={onClose}
    >
      <Icon size={16} strokeWidth={2} />
      <div className="flex-1">
        {t.title && <div className="text-sm font-bold leading-tight">{t.title}</div>}
        {t.message && <div className="text-[11px] opacity-80 mt-0.5">{t.message}</div>}
      </div>
    </motion.div>
  );
}

export const useToast = () => {
  const ctx = useContext(ToastCtx);
  if (!ctx) throw new Error('useToast must be inside ToastProvider');
  return ctx;
};
