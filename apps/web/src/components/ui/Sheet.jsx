// نافذة من تحت الشاشة، مريحة للإبهام في الجوال
import { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';

export default function Sheet({ open, title, onClose, children }) {
  return (
    <AnimatePresence>
      {open && <Panel title={title} onClose={onClose}>{children}</Panel>}
    </AnimatePresence>
  );
}

function Panel({ title, onClose, children }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <motion.div className="fixed inset-0 z-50 bg-black/60" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.div
        role="dialog"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }}
        transition={{ type: 'spring', stiffness: 380, damping: 36 }}
        className="absolute inset-x-0 bottom-0 max-h-[92dvh] overflow-y-auto bg-ink-800 border-t border-white/10 rounded-t-3xl px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:max-w-lg sm:mx-auto"
      >
        <div className="w-10 h-1.5 rounded-full bg-white/15 mx-auto mb-3" aria-hidden />
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="w-11 h-11 -me-2 flex items-center justify-center rounded-xl text-white/60"><X size={22} /></button>
        </div>
        {children}
      </motion.div>
    </motion.div>
  );
}
