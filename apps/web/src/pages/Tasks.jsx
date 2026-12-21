// كل المهام في لوحة واحدة - فلتر بالنوع + 3 أعمدة مرتبة بالموعد + drag/drop + inline add
import { useState } from 'react';
import { useToast } from '../contexts/ToastContext.jsx';
import { AnimatePresence, motion } from 'framer-motion';
import { Plus, Download, Upload, X } from 'lucide-react';
import useTasks from '../hooks/useTasks.js';
import TaskCard from '../components/TaskCard.jsx';
import TaskDetail from '../components/TaskDetail.jsx';
import QuickAdd from '../components/QuickAdd.jsx';
import api from '../utils/api.js';
import { TASK_TYPES, byDue, byLatestDone } from '../utils/tasks.js';
import { useAuth } from '../contexts/AuthContext.jsx';
import { defaultTaskType } from '../utils/user.js';

const columns = [
  { key: 'pending',     label: 'قيد الانتظار', dot: 'bg-white/30' },
  { key: 'in_progress', label: 'قيد التنفيذ',  dot: 'bg-brand' },
  { key: 'completed',   label: 'مكتمل',        dot: 'bg-brand/50' }
];

export default function Tasks() {
  const { user } = useAuth();
  const { tasks: allTasks, fetch, toggle, update, create, archive } = useTasks();
  const [type, setType] = useState('all');
  const tasks = type === 'all' ? allTasks : allTasks.filter((t) => t.type === type);
  const [selected, setSelected] = useState(null);
  const [dragId, setDragId] = useState(null);
  const [adding, setAdding] = useState(null); // column key being added to
  const [draft, setDraft] = useState('');
  const [draftType, setDraftType] = useState(() => defaultTaskType(user));
  // على الجوال عمود واحد ظاهر، يتبدل من الأزرار فوق بدل السحب
  const [mobileCol, setMobileCol] = useState('pending');
  const toast = useToast();

  const exportJSON = () => {
    const blob = new Blob([JSON.stringify(tasks, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `tasks-${Date.now()}.json`; a.click();
    URL.revokeObjectURL(url);
  };

  const importJSON = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    let rows;
    try {
      rows = JSON.parse(await file.text());
      if (!Array.isArray(rows)) throw new Error('not a list');
    } catch {
      toast.error('الملف مو ملف مهام صالح');
      return;
    }
    for (const r of rows) {
      await api.post('/tasks', {
        title: r.title, description: r.description, type: r.type || defaultTaskType(user),
        priority: r.priority, due_date: r.due_date, location: r.location,
        chapters: r.chapters, estimated_hours: r.estimated_hours
      });
    }
    fetch();
  };

  const onDrop = async (status) => {
    if (!dragId) return;
    const t = tasks.find((x) => x.id === dragId);
    if (!t || t.status === status) return;
    await update(dragId, { status });
    setDragId(null);
  };

  const quickAdd = async (columnKey) => {
    const title = draft.trim();
    if (!title) { setAdding(null); return; }
    await create({ title, type: draftType, status: columnKey, priority: 'medium' });
    setDraft('');
    // keep adding mode open for fast entry
  };

  const startAdding = (columnKey) => {
    setDraftType(type === 'all' ? defaultTaskType(user) : type);
    setAdding(columnKey);
  };

  return (
    <div className="space-y-5">
      {/* أدوات اللوحة: نسخة احتياطية للمهام */}
      <div className="hidden md:flex justify-end">
        <div className="flex flex-wrap gap-2">
          <button onClick={exportJSON} className="btn-ghost h-11 px-3 rounded-xl hidden md:flex items-center gap-2 text-xs">
            <Download size={14} /> تصدير
          </button>
          <label className="btn-ghost h-11 px-3 rounded-xl hidden md:flex items-center gap-2 text-xs cursor-pointer">
            <Upload size={14} /> استيراد
            <input type="file" accept="application/json" onChange={importJSON} className="hidden" />
          </label>
        </div>
      </div>

      <QuickAdd defaultType={type === 'all' ? undefined : type} />

      {/* فلتر النوع */}
      <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
        {[['all', 'الكل'], ...Object.entries(TASK_TYPES)].map(([key, label]) => (
          <button
            key={key}
            onClick={() => setType(key)}
            className={`shrink-0 h-10 px-3.5 rounded-xl text-sm border transition ${
              type === key ? 'bg-brand/15 border-brand/40 text-white' : 'bg-white/[0.03] border-white/5 text-white/55 hover:text-white'
            }`}
          >
            {label}
            <span className="tabular text-xs text-white/40 mr-1.5">
              {(key === 'all' ? allTasks : allTasks.filter((t) => t.type === key)).filter((t) => t.status !== 'completed').length}
            </span>
          </button>
        ))}
      </div>

      {/* الجوال: تبويبات للأعمدة */}
      <div className="md:hidden grid grid-cols-3 gap-1 p-1 rounded-xl bg-white/[0.03] border border-white/5" role="tablist">
        {columns.map((col) => (
          <button
            key={col.key}
            role="tab"
            aria-selected={mobileCol === col.key}
            onClick={() => setMobileCol(col.key)}
            className={`h-10 rounded-lg text-sm transition ${mobileCol === col.key ? 'bg-brand/15 text-white font-semibold' : 'text-white/55'}`}
          >
            {col.label} <span className="tabular text-xs text-white/40">{tasks.filter((t) => t.status === col.key).length}</span>
          </button>
        ))}
      </div>

      <div className="grid md:grid-cols-3 gap-4">
        {columns.map((col) => {
          const colTasks = tasks
            .filter((t) => t.status === col.key)
            .sort(col.key === 'completed' ? byLatestDone : byDue);
          return (
            <div
              key={col.key}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => onDrop(col.key)}
              className={`flex-col bg-white/[0.02] border border-white/5 rounded-2xl p-2.5 md:min-h-[60vh] md:flex ${mobileCol === col.key ? 'flex' : 'hidden'}`}
            >
              {/* رأس العمود */}
              <div className="hidden md:flex items-center gap-2 px-2 pb-2.5 mb-2 border-b border-white/5">
                <span className={`w-1.5 h-1.5 rounded-full ${col.dot}`} />
                <h3 className="text-sm font-semibold text-white/85">{col.label}</h3>
                <span className="text-[11px] text-white/40 mr-auto tabular bg-white/5 px-1.5 py-0.5 rounded-md">
                  {colTasks.length}
                </span>
              </div>

              {/* البطاقات */}
              <div className="flex-1 space-y-2 md:overflow-y-auto">
                <AnimatePresence>
                  {colTasks.map((t) => (
                    <TaskCard
                      key={t.id}
                      task={t}
                      showType={type === 'all'}
                      draggable
                      onDragStart={() => setDragId(t.id)}
                      onDragEnd={() => setDragId(null)}
                      onToggle={toggle}
                      onArchive={(tt) => archive(tt.id)}
                      onSnooze={(tt, due) => update(tt.id, { due_date: due })}
                      onOpen={(tt) => setSelected(tt)}
                    />
                  ))}
                </AnimatePresence>
                {colTasks.length === 0 && (
                  <div className="text-center text-white/40 py-8 text-sm">
                    <span className="hidden md:inline">اسحب بطاقة هنا</span>
                    <span className="md:hidden">لا توجد مهام</span>
                  </div>
                )}
              </div>

              {/* inline add card */}
              {adding === col.key ? (
                <div className="mt-2 bg-ink-800 border border-brand/30 rounded-lg p-2 space-y-2">
                  <textarea
                    autoFocus
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        quickAdd(col.key);
                      }
                      if (e.key === 'Escape') { setAdding(null); setDraft(''); }
                    }}
                    placeholder="عنوان المهمة…"
                    rows={2}
                    className="w-full px-3 py-2 rounded-lg bg-white/[0.03] border border-white/8 text-base resize-none"
                  />
                  <select
                    aria-label="نوع المهمة"
                    value={draftType}
                    onChange={(e) => setDraftType(e.target.value)}
                    className="w-full h-11 px-3 rounded-lg bg-ink-800 border border-white/8 text-base"
                  >
                    {Object.entries(TASK_TYPES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                  <div className="flex gap-2 items-center">
                    <button
                      onClick={() => quickAdd(col.key)}
                      className="btn-primary h-11 px-5 rounded-lg text-sm"
                    >
                      إضافة
                    </button>
                    <button
                      onClick={() => { setAdding(null); setDraft(''); }}
                      aria-label="إلغاء"
                      className="w-11 h-11 flex items-center justify-center rounded-lg text-white/50 hover:text-white transition"
                    >
                      <X size={16} />
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  onClick={() => startAdding(col.key)}
                  className="mt-2 w-full h-11 flex items-center gap-2 px-2.5 rounded-lg text-white/55 hover:bg-white/5 hover:text-white transition text-sm"
                >
                  <Plus size={15} /> أضف بطاقة
                </button>
              )}
            </div>
          );
        })}
      </div>

      <AnimatePresence>
        {selected && (
          <TaskDetail
            task={selected}
            onClose={() => setSelected(null)}
            onUpdated={(updated) => {
              setSelected(updated);
              fetch();
            }}
            onDeleted={() => { setSelected(null); fetch(); }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
