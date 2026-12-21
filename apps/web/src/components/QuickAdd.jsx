// إضافة مهمة بسطر واحد: يفهم الموعد والوقت والأولوية والنوع من الكلام، ويضيف بضغطة Enter.
import { useEffect, useRef, useState } from 'react';
import { CalendarClock, Flag, Plus, Tag } from 'lucide-react';
import api from '../utils/api.js';
import { quickParse } from '../utils/quickParse.js';
import { dueInfo } from '../utils/due.js';
import { TASK_TYPES } from '../utils/tasks.js';
import { useToast } from '../contexts/ToastContext.jsx';

const PRIORITY_LABEL = { urgent: 'عاجل', high: 'مهم', medium: 'عادي', low: 'خفيف' };
export const TASKS_CHANGED = 'tasks:changed';

import { useAuth } from '../contexts/AuthContext.jsx';
import { defaultTaskType, examplesFor } from '../utils/user.js';

export default function QuickAdd({ defaultType: forcedType, autoFocus = false, onDone }) {
  const { user } = useAuth();
  const defaultType = forcedType || defaultTaskType(user);
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const input = useRef(null);
  const toast = useToast();
  const parsed = quickParse(text);
  const due = dueInfo(parsed.due_date);

  useEffect(() => { if (autoFocus) input.current?.focus(); }, [autoFocus]);

  const submit = async (e) => {
    e.preventDefault();
    if (!parsed.title || saving) return;
    setSaving(true);
    try {
      await api.post('/tasks', {
        title: parsed.title,
        due_date: parsed.due_date,
        priority: parsed.priority || 'medium',
        type: parsed.type || defaultType,
      });
      setText('');
      window.dispatchEvent(new Event(TASKS_CHANGED));
      toast.info(`أضفت: ${parsed.title}${due ? ` • ${due.label}` : ''}`);
      onDone?.();
    } catch {
      toast.error('ما انضافت المهمة، جرب مرة ثانية');
    } finally {
      setSaving(false);
      input.current?.focus();
    }
  };

  return (
    <form onSubmit={submit} className="glass rounded-xl p-2">
      <div className="flex items-center gap-2">
        <Plus size={18} className="text-brand shrink-0 mr-1" />
        <input
          ref={input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape') { setText(''); e.currentTarget.blur(); onDone?.(); } }}
          placeholder={`أضف مهمة… ${examplesFor(user).quick}`}
          className="flex-1 min-w-0 h-11 bg-transparent outline-none !shadow-none text-base placeholder:text-white/35"
          enterKeyHint="done"
        />
        <button type="submit" disabled={!parsed.title || saving} className="btn-primary shrink-0 h-11 px-4 rounded-lg text-sm">
          أضف
        </button>
      </div>
      {text.trim() && (
        <div className="flex flex-wrap items-center gap-1.5 px-1 pt-2 text-xs">
          <span className="text-white/45">سيُضاف:</span>
          <Chip>{parsed.title || '—'}</Chip>
          {due && <Chip icon={CalendarClock} tone={due.tone === 'late' ? 'late' : 'brand'}>{due.label}</Chip>}
          {parsed.priority && <Chip icon={Flag} tone={parsed.priority === 'urgent' ? 'late' : 'brand'}>{PRIORITY_LABEL[parsed.priority]}</Chip>}
          <Chip icon={Tag}>{TASK_TYPES[parsed.type || defaultType]}</Chip>
        </div>
      )}
    </form>
  );
}

function Chip({ icon: Icon, tone, children }) {
  const style = tone === 'late' ? 'bg-rose-500/10 text-rose-400' : tone === 'brand' ? 'bg-brand/10 text-brand' : 'bg-white/5 text-white/70';
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md ${style}`}>
      {Icon && <Icon size={11} />}
      {children}
    </span>
  );
}
