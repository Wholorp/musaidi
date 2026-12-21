// نموذج إضافة/تعديل مهمة يدوي
import { useState } from 'react';
import { motion } from 'framer-motion';
import { X, Save } from 'lucide-react';
import { splitDue, dueTime, joinDue, dayKey } from '../utils/due.js';

const inputCls = 'w-full h-11 px-3 rounded-lg bg-white/[0.03] border border-white/8 text-base';

// يوم + ساعة اختيارية بدل datetime-local (اللي يجبر على الساعة في أندرويد).
// القيمة: null أو 'YYYY-MM-DD' أو 'YYYY-MM-DDTHH:MM'
export function DueFields({ value, onChange, className = '' }) {
  const day = splitDue(value)?.day || '';
  const time = dueTime(value);
  return (
    <div className={className}>
      <div className="grid grid-cols-2 gap-2">
        <label className="block min-w-0">
          <span className="text-sm text-white/70">اليوم</span>
          <input
            type="date"
            value={day}
            onChange={(e) => onChange(joinDue(e.target.value, time))}
            className={`mt-1.5 ${inputCls}`}
          />
        </label>
        <label className="block min-w-0">
          <span className="text-sm text-white/70">الساعة <span className="text-white/40">(اختياري)</span></span>
          <input
            type="time"
            value={time}
            onChange={(e) => onChange(joinDue(day || dayKey(new Date()), e.target.value))}
            className={`mt-1.5 ${inputCls}`}
          />
        </label>
      </div>
      {day && (
        <div className="flex gap-1 mt-1">
          {time && (
            <button type="button" onClick={() => onChange(joinDue(day, ''))} className="h-10 px-2 text-sm text-white/55 hover:text-white">
              بدون ساعة
            </button>
          )}
          <button type="button" onClick={() => onChange(null)} className="h-10 px-2 text-sm text-white/55 hover:text-rose-300">
            بدون موعد
          </button>
        </div>
      )}
    </div>
  );
}


export default function TaskForm({ initial, onSubmit, onClose, defaultType = 'academic' }) {
  const [f, setF] = useState(initial || {
    title: '', description: '', type: defaultType, priority: 'medium',
    due_date: '', location: ''
  });

  const submit = (e) => {
    e.preventDefault();
    onSubmit({
      ...f,
      due_date: f.due_date || null
    });
  };

  return (
    <motion.div
      initial={{ opacity: 0 }} animate={{ opacity: 1 }}
      className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-start sm:items-center justify-center p-4 overflow-y-auto"
      onClick={onClose}
    >
      <motion.form
        onSubmit={submit}
        initial={{ scale: 0.9 }} animate={{ scale: 1 }}
        className="glass rounded-2xl p-4 sm:p-6 w-full max-w-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-bold">مهمة جديدة</h2>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="w-10 h-10 -me-2 flex items-center justify-center rounded-lg text-white/60 hover:text-white"><X size={20} /></button>
        </div>

        <Field label="العنوان" required value={f.title} onChange={(v) => setF({ ...f, title: v })} />
        <TextArea label="الوصف" value={f.description} onChange={(v) => setF({ ...f, description: v })} />

        <div className="grid grid-cols-2 gap-3">
          <Select label="النوع" value={f.type} onChange={(v) => setF({ ...f, type: v })}
            options={[['project','عمل'], ['personal_dev','شخصي'], ['academic','دراسة']]} />
          <Select label="الأولوية" value={f.priority} onChange={(v) => setF({ ...f, priority: v })}
            options={[['low','منخفض'], ['medium','متوسط'], ['high','عالي'], ['urgent','عاجل']]} />
        </div>

        <DueFields className="mb-3" value={f.due_date} onChange={(v) => setF({ ...f, due_date: v })} />

        <Field label="المكان (اختياري)" value={f.location} onChange={(v) => setF({ ...f, location: v })} />

        <button className="btn-primary w-full h-12 rounded-lg font-semibold mt-3 flex items-center justify-center gap-2">
          <Save size={18} /> حفظ
        </button>
      </motion.form>
    </motion.div>
  );
}

function Field({ label, type = 'text', value, onChange, required }) {
  return (
    <label className="block mb-3">
      <span className="text-sm text-white/70">{label}</span>
      <input
        type={type} required={required}
        value={value || ''}
        onChange={(e) => onChange(e.target.value)}
        className={`mt-1.5 ${inputCls}`}
      />
    </label>
  );
}
function TextArea({ label, value, onChange }) {
  return (
    <label className="block mb-3">
      <span className="text-sm text-white/70">{label}</span>
      <textarea
        rows={3} value={value || ''}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1.5 w-full px-3 py-2.5 rounded-lg bg-white/[0.03] border border-white/8 text-base"
      />
    </label>
  );
}
function Select({ label, value, onChange, options }) {
  return (
    <label className="block mb-3">
      <span className="text-sm text-white/70">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`mt-1.5 ${inputCls}`}
      >
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );
}
