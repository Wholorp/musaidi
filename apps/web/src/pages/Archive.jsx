// صفحة الأرشيف - كل المهام المؤرشفة عبر كل الأنواع، مع زر استرجاع
import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Archive as ArchiveIcon, ArchiveRestore, Trash2, Search } from 'lucide-react';
import api from '../utils/api.js';
import { useToast } from '../contexts/ToastContext.jsx';
import { errorText } from '../utils/finance.js';
import { fromDb } from '../utils/due.js';

const ARCHIVED_ON = new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'short' });
// archived_at من SQLite بتوقيت UTC، fromDb يحوله للتوقيت المحلي
const archivedLabel = (stamp) => {
  const date = fromDb(stamp);
  return date ? ARCHIVED_ON.format(date) : '';
};

const typeLabel = {
  academic:    'جامعي',
  project:     'مشروع',
  personal_dev:'تطوير ذاتي'
};

export default function Archive() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [q, setQ] = useState('');
  const [filterType, setFilterType] = useState('all');
  const toast = useToast();

  const load = async () => {
    setLoading(true);
    setLoadError('');
    try {
      const { data } = await api.get('/tasks?archived=true');
      setItems(data);
    } catch (err) {
      setLoadError(errorText(err));
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, []);

  const restore = async (id) => {
    try {
      await api.patch(`/tasks/${id}/unarchive`);
      setItems((xs) => xs.filter((t) => t.id !== id));
      toast.info('استُرجعت المهمة');
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const remove = async (id) => {
    if (!confirm('حذف نهائي؟ لا يمكن الاسترجاع.')) return;
    try {
      await api.delete(`/tasks/${id}`);
      setItems((xs) => xs.filter((t) => t.id !== id));
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const visible = items
    .filter((t) => filterType === 'all' || t.type === filterType)
    .filter((t) => !q || t.title.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-white/50 text-sm">المهام المؤرشفة. اضغط استرجاع لإرجاعها للوحة.</p>
        <div className="text-xs text-white/50 tabular bg-white/5 px-3 py-1.5 rounded-md">
          {items.length} مهمة
        </div>
      </div>

      {/* بحث + فلتر نوع */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-2 glass rounded-lg px-3 h-11 flex-1 min-w-[220px]">
          <Search size={14} className="text-white/40" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="ابحث في الأرشيف…"
            className="h-full min-w-0 bg-transparent border-none focus:outline-none text-base flex-1"
          />
        </div>
        <div className="grid grid-cols-4 gap-1.5 w-full sm:flex sm:w-auto">
          {[['all','الكل'], ['academic','جامعي'], ['project','مشروع'], ['personal_dev','تطوير']].map(([k, l]) => (
            <button
              key={k}
              onClick={() => setFilterType(k)}
              className={`min-h-11 px-3 rounded-lg text-sm transition ${
                filterType === k
                  ? 'bg-brand/15 text-brand border border-brand/30'
                  : 'bg-white/[0.03] text-white/55 border border-white/8 hover:text-white'
              }`}
            >
              {l}
            </button>
          ))}
        </div>
      </div>

      {loadError ? (
        <div className="glass rounded-xl p-6 text-center space-y-3">
          <p className="text-rose-300 text-sm">ما قدرنا نجيب الأرشيف. {loadError}</p>
          <button onClick={load} className="btn-ghost h-11 px-5 rounded-lg text-sm">حاول مرة ثانية</button>
        </div>
      ) : loading ? (
        <div className="glass rounded-xl p-6 text-center text-white/50 text-sm">جاري التحميل…</div>
      ) : visible.length === 0 ? (
        <div className="glass rounded-2xl p-12 text-center">
          <ArchiveIcon size={32} className="text-white/20 mx-auto mb-3" strokeWidth={1.5} />
          <p className="text-white/55 text-sm">الأرشيف فاضي.</p>
          <p className="text-white/35 text-xs mt-1">عند إكمال مهمة، اضغط أيقونة الأرشفة لنقلها هنا.</p>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-3">
          <AnimatePresence>
            {visible.map((t) => (
              <motion.div
                key={t.id}
                layout
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, x: 30 }}
                className="glass rounded-xl p-4 relative"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <h3 className="font-semibold text-sm line-clamp-2">{t.title}</h3>
                    <div className="flex flex-wrap items-center gap-2 mt-2 text-xs text-white/45">
                      <span className="bg-white/5 px-1.5 py-0.5 rounded-md">{typeLabel[t.type] || t.type}</span>
                      {archivedLabel(t.archived_at) && (
                        <span className="tabular">أُرشفت {archivedLabel(t.archived_at)}</span>
                      )}
                      {t.status === 'completed' && <span className="text-brand">مكتملة</span>}
                    </div>
                  </div>
                  <div className="flex gap-1 shrink-0 -my-1.5 -ml-1.5">
                    <button
                      onClick={() => restore(t.id)}
                      title="استرجاع"
                      aria-label="استرجاع"
                      className="w-10 h-10 flex items-center justify-center rounded-lg text-white/50 hover:text-brand transition"
                    >
                      <ArchiveRestore size={18} />
                    </button>
                    <button
                      onClick={() => remove(t.id)}
                      title="حذف نهائي"
                      aria-label="حذف نهائي"
                      className="w-10 h-10 flex items-center justify-center rounded-lg text-white/30 hover:text-rose-400 transition"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}
