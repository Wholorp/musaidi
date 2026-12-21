// نافذة تفاصيل مهمة شبيهة Trello - تعديل كل الحقول inline
import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Trash2, Tag, CheckSquare, Clock, MapPin, BookOpen, AlignLeft, Zap, Layers, Plus, Archive, ArchiveRestore } from 'lucide-react';
import api from '../utils/api.js';
import { errorText } from '../utils/finance.js';
import { useToast } from '../contexts/ToastContext.jsx';
import { DueFields } from './TaskForm.jsx';

export const LABEL_COLORS = [
  { key: 'green',  bg: 'bg-emerald-500',  text: 'text-ink-900' },
  { key: 'teal',   bg: 'bg-teal-500',     text: 'text-ink-900' },
  { key: 'sky',    bg: 'bg-sky-500',      text: 'text-white' },
  { key: 'amber',  bg: 'bg-amber-500',    text: 'text-ink-900' },
  { key: 'rose',   bg: 'bg-rose-500',     text: 'text-white' },
  { key: 'slate',  bg: 'bg-slate-500',    text: 'text-white' }
];

const parseJSON = (v, fallback) => {
  if (!v) return fallback;
  if (typeof v === 'object') return v;
  try { return JSON.parse(v); } catch { return fallback; }
};

export default function TaskDetail({ task, onClose, onUpdated, onDeleted }) {
  const [draft, setDraft] = useState(task);
  const [checklist, setChecklist] = useState(parseJSON(task.checklist, []));
  const [labels, setLabels] = useState(parseJSON(task.labels, []));
  const [newItem, setNewItem] = useState('');
  const [showLabelPicker, setShowLabelPicker] = useState(false);
  const [newLabelName, setNewLabelName] = useState('');
  const [newLabelColor, setNewLabelColor] = useState('green');
  const toast = useToast();
  // آخر نسخة أكدها الخادم: نقارن بها قبل الحفظ ونرجع لها لو فشل
  const saved = useRef(task);

  // يحفظ التغيير ويبثه للأب. يرجع false لو فشل (بعد ما يطلع رسالة)
  const save = async (patch) => {
    try {
      const { data } = await api.put(`/tasks/${task.id}`, patch);
      saved.current = data;
      onUpdated?.(data);
      return true;
    } catch (err) {
      toast.error(errorText(err));
      return false;
    }
  };

  const commitField = async (key, value) => {
    const before = saved.current[key] ?? null;
    if (before === (value ?? null)) return;
    if (key === 'title' && !value?.trim()) {
      setDraft((d) => ({ ...d, title: before }));
      return;
    }
    setDraft((d) => ({ ...d, [key]: value }));
    if (!(await save({ [key]: value }))) setDraft((d) => ({ ...d, [key]: saved.current[key] }));
  };

  // القائمة والعلامات: نحدث الشاشة فوراً، ولو فشل الحفظ نرجع لآخر نسخة محفوظة
  const saveChecklist = async (next) => {
    setChecklist(next);
    if (await save({ checklist: next })) return true;
    setChecklist(parseJSON(saved.current.checklist, []));
    return false;
  };

  const saveLabels = async (next) => {
    setLabels(next);
    if (await save({ labels: next })) return true;
    setLabels(parseJSON(saved.current.labels, []));
    return false;
  };

  const addChecklistItem = async () => {
    const text = newItem.trim();
    if (!text) return;
    setNewItem('');
    if (!(await saveChecklist([...checklist, { id: Date.now(), text, done: false }]))) setNewItem(text);
  };

  const toggleItem = (id) => saveChecklist(checklist.map((it) => it.id === id ? { ...it, done: !it.done } : it));

  const removeItem = (id) => saveChecklist(checklist.filter((it) => it.id !== id));

  const addLabel = async () => {
    const name = newLabelName.trim();
    if (!name) return;
    setNewLabelName('');
    setShowLabelPicker(false);
    if (!(await saveLabels([...labels, { name, color: newLabelColor }]))) {
      setNewLabelName(name);
      setShowLabelPicker(true);
    }
  };

  const removeLabel = (idx) => saveLabels(labels.filter((_, i) => i !== idx));

  const remove = async () => {
    if (!confirm('حذف المهمة نهائياً؟')) return;
    try {
      await api.delete(`/tasks/${task.id}`);
      onDeleted?.(task.id);
      onClose();
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const toggleArchive = async () => {
    const action = task.archived ? 'unarchive' : 'archive';
    try {
      const { data } = await api.patch(`/tasks/${task.id}/${action}`);
      onUpdated?.(data);
      onClose();
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const doneCount = checklist.filter((i) => i.done).length;
  const pct = checklist.length ? Math.round((doneCount / checklist.length) * 100) : 0;

  return (
    <motion.div
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-start justify-center p-4 overflow-y-auto"
      onClick={onClose}
    >
      <motion.div
        initial={{ scale: 0.96, y: 20 }} animate={{ scale: 1, y: 0 }}
        className="glass rounded-2xl p-4 sm:p-6 w-full max-w-2xl my-8"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between mb-4 gap-3">
          <input
            value={draft.title}
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            onBlur={(e) => commitField('title', e.target.value)}
            className="flex-1 min-w-0 min-h-10 bg-transparent border-none text-lg md:text-2xl font-bold focus:outline-none"
          />
          <button onClick={onClose} aria-label="إغلاق" className="w-10 h-10 -me-2 flex items-center justify-center rounded-lg text-white/40 hover:text-white transition shrink-0"><X size={20} /></button>
        </div>

        {/* شارات أولوية + تواريخ */}
        <div className="flex flex-wrap gap-2 mb-3 text-sm">
          <QuickSelect
            icon={Layers}
            label="الحالة"
            value={draft.status}
            onChange={(v) => commitField('status', v)}
            options={[['pending','قيد الانتظار'],['in_progress','قيد التنفيذ'],['completed','مكتمل']]}
          />
          <QuickSelect
            icon={Zap}
            label="الأولوية"
            value={draft.priority}
            onChange={(v) => commitField('priority', v)}
            options={[['low','منخفض'],['medium','متوسط'],['high','عالي'],['urgent','عاجل']]}
          />
        </div>
        <div className="mb-5">
          <div className="flex items-center gap-2 mb-1 text-xs font-semibold text-white/70"><Clock size={14} /> الموعد</div>
          <DueFields value={draft.due_date} onChange={(v) => commitField('due_date', v || null)} />
        </div>

        {/* labels */}
        <Section icon={Tag} title="العلامات">
          <div className="flex flex-wrap gap-1.5">
            {labels.map((l, i) => {
              const c = LABEL_COLORS.find((x) => x.key === l.color) || LABEL_COLORS[0];
              return (
                <button
                  key={i}
                  onClick={() => removeLabel(i)}
                  title="اضغط للحذف"
                  className={`${c.bg} ${c.text} min-h-10 px-3 rounded-md text-sm font-semibold hover:opacity-80 transition`}
                >
                  {l.name} ×
                </button>
              );
            })}
            <button
              onClick={() => setShowLabelPicker(!showLabelPicker)}
              className="min-h-10 px-3 rounded-md text-sm bg-white/5 hover:bg-white/10 text-white/70 border border-white/10 flex items-center gap-1"
            >
              <Plus size={12} /> علامة
            </button>
          </div>

          <AnimatePresence>
            {showLabelPicker && (
              <motion.div
                initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                className="mt-3 bg-ink-800 border border-white/10 rounded-lg p-3 space-y-2"
              >
                <input
                  value={newLabelName}
                  onChange={(e) => setNewLabelName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addLabel()}
                  placeholder="اسم العلامة…"
                  className="w-full h-11 px-3 rounded-md bg-white/[0.03] border border-white/8 text-base"
                />
                <div className="flex flex-wrap gap-1.5">
                  {LABEL_COLORS.map((c) => (
                    <button
                      key={c.key}
                      onClick={() => setNewLabelColor(c.key)}
                      aria-label={c.key}
                      className={`${c.bg} w-10 h-10 rounded-md transition ${newLabelColor === c.key ? 'ring-2 ring-white' : 'opacity-70 hover:opacity-100'}`}
                    />
                  ))}
                </div>
                <button onClick={addLabel} className="btn-primary w-full h-11 rounded-md text-sm">إضافة</button>
              </motion.div>
            )}
          </AnimatePresence>
        </Section>

        {/* الوصف */}
        <Section icon={AlignLeft} title="الوصف">
          <textarea
            value={draft.description || ''}
            onChange={(e) => setDraft({ ...draft, description: e.target.value })}
            onBlur={(e) => commitField('description', e.target.value || null)}
            placeholder="أضف وصفاً أكثر تفصيلاً…"
            rows={3}
            className="w-full px-3 py-2.5 rounded-lg bg-white/[0.03] border border-white/8 text-base resize-none"
          />
        </Section>

        {/* checklist */}
        <Section
          icon={CheckSquare}
          title="قائمة المهام الفرعية"
          extra={checklist.length > 0 && (
            <span className="text-xs text-white/50 tabular">{doneCount}/{checklist.length} • {pct}%</span>
          )}
        >
          {checklist.length > 0 && (
            <div className="mb-3">
              <div className="h-1.5 bg-white/5 rounded-full overflow-hidden">
                <motion.div initial={{width:0}} animate={{width:`${pct}%`}} className="h-full progress-fill rounded-full" />
              </div>
            </div>
          )}
          <div>
            {checklist.map((it) => (
              <div key={it.id} className="flex items-center gap-1 group">
                <label className="flex-1 min-w-0 min-h-11 flex items-center gap-2 cursor-pointer">
                  <span className="w-11 h-11 -ms-2.5 flex items-center justify-center shrink-0">
                    <input
                      type="checkbox"
                      checked={it.done}
                      onChange={() => toggleItem(it.id)}
                      className="w-5 h-5 accent-brand rounded"
                    />
                  </span>
                  <span className={`flex-1 min-w-0 break-words text-sm ${it.done ? 'line-through text-white/40' : 'text-white/90'}`}>{it.text}</span>
                </label>
                <button
                  onClick={() => removeItem(it.id)}
                  aria-label="حذف العنصر"
                  className="w-10 h-10 shrink-0 flex items-center justify-center rounded-lg md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 text-white/30 hover:text-rose-400 transition"
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
          </div>
          <div className="flex gap-2 mt-2">
            <input
              value={newItem}
              onChange={(e) => setNewItem(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addChecklistItem()}
              placeholder="أضف عنصراً…"
              className="flex-1 min-w-0 h-11 px-3 rounded-lg bg-white/[0.03] border border-white/8 text-base"
            />
            <button onClick={addChecklistItem} className="btn-ghost h-11 px-4 rounded-lg text-sm shrink-0">إضافة</button>
          </div>
        </Section>

        {/* تفاصيل إضافية */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-5">
          <InlineText
            icon={MapPin}
            label="المكان"
            value={draft.location}
            onChange={(v) => commitField('location', v || null)}
          />
          <InlineText
            icon={BookOpen}
            label="الفصول/المحتوى"
            value={draft.chapters}
            onChange={(v) => commitField('chapters', v || null)}
          />
        </div>

        <div className="flex flex-wrap justify-between items-center gap-2 pt-4 border-t border-white/5">
          <button onClick={remove} className="h-11 -ms-1 px-1 text-rose-400 hover:text-rose-300 text-sm flex items-center gap-1.5 transition">
            <Trash2 size={16} /> حذف المهمة
          </button>
          <div className="flex items-center gap-2">
            <button onClick={toggleArchive} className="btn-ghost h-11 px-3 rounded-lg text-sm flex items-center gap-1.5">
              {task.archived ? (<><ArchiveRestore size={16} /> استرجاع</>) : (<><Archive size={16} /> أرشفة</>)}
            </button>
            <button onClick={onClose} className="btn-ghost h-11 px-4 rounded-lg text-sm">إغلاق</button>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}

function Section({ icon: Icon, title, extra, children }) {
  return (
    <div className="mb-5">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-white/70">
          <Icon size={14} strokeWidth={2} /> {title}
        </div>
        {extra}
      </div>
      {children}
    </div>
  );
}

function QuickSelect({ icon: Icon, label, value, onChange, options }) {
  return (
    <label className="flex items-center gap-1.5 h-11 bg-white/[0.03] border border-white/8 rounded-lg px-3">
      <Icon size={14} className="text-white/50" />
      <span className="text-white/50">{label}:</span>
      <select
        value={value || 'medium'}
        onChange={(e) => onChange(e.target.value)}
        className="h-full bg-transparent focus:outline-none text-white/90 text-sm"
      >
        {options.map(([v, l]) => <option key={v} value={v} className="bg-ink-800">{l}</option>)}
      </select>
    </label>
  );
}

function InlineText({ icon: Icon, label, value, onChange }) {
  const [local, setLocal] = useState(value || '');
  useEffect(() => setLocal(value || ''), [value]);
  return (
    <div>
      <div className="flex items-center gap-1.5 mb-1 text-xs text-white/60">
        <Icon size={12} /> {label}
      </div>
      <input
        value={local}
        onChange={(e) => setLocal(e.target.value)}
        onBlur={() => onChange(local)}
        className="w-full h-11 px-3 rounded-lg bg-white/[0.03] border border-white/8 text-base"
      />
    </div>
  );
}
