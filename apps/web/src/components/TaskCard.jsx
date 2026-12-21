// بطاقة Trello مع animation إكمال ممتعة
import { motion, AnimatePresence } from 'framer-motion';
import { useState } from 'react';
import { CheckCircle2, Circle, Clock, MapPin, BookOpen, CheckSquare, AlignLeft, Archive, ArchiveRestore, AlarmClockOff } from 'lucide-react';
import { LABEL_COLORS } from './TaskDetail.jsx';
import { TASK_TYPES } from '../utils/tasks.js';
import { dueInfo, snoozeTo } from '../utils/due.js';

const priorityBar = {
  urgent: 'bg-rose-400',
  high:   'bg-amber-400',
  medium: 'bg-brand',
  low:    'bg-white/25'
};

const parseJSON = (v) => {
  if (!v) return [];
  if (typeof v === 'object') return v;
  try { return JSON.parse(v); } catch { return []; }
};

const DUE_TONE = { late: 'text-rose-400 font-semibold', today: 'text-brand font-semibold', soon: 'text-white/75', later: '' };

export default function TaskCard({ task, onToggle, onOpen, onDragStart, onDragEnd, draggable, onArchive, onUnarchive, onSnooze, showType }) {
  const completed = task.status === 'completed';
  const due = completed ? null : dueInfo(task.due_date);
  const [snoozing, setSnoozing] = useState(false);
  const checklist = parseJSON(task.checklist);
  // a label saved in another shape (e.g. a plain string through the API) is skipped, not a crash
  const labels = parseJSON(task.labels).filter((l) => typeof l?.name === 'string');
  const doneCount = checklist.filter((i) => i.done).length;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.9, x: 30 }}
      transition={{ type: 'spring', stiffness: 380, damping: 28 }}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      whileHover={{ y: -2 }}
      onClick={() => onOpen?.(task)}
      className={`group glass rounded-xl p-3 relative overflow-hidden cursor-pointer hover:border-brand/40 transition-colors
        ${completed && !task.archived ? 'opacity-55' : ''}`}
    >
      {/* شريط أولوية */}
      <div className={`absolute top-0 right-0 bottom-0 w-0.5 ${priorityBar[task.priority] || priorityBar.medium}`} />

      {/* زر أرشفة / استرجاع */}
      {(onArchive && completed && !task.archived) && (
        <button
          onClick={(e) => { e.stopPropagation(); onArchive(task); }}
          className="absolute top-1 left-1 w-10 h-10 flex items-center justify-center rounded-lg md:opacity-0 md:group-hover:opacity-100 transition text-white/45 hover:text-brand"
          title="أرشفة"
          aria-label="أرشفة"
        >
          <Archive size={14} />
        </button>
      )}
      {(onUnarchive && task.archived) && (
        <button
          onClick={(e) => { e.stopPropagation(); onUnarchive(task); }}
          className="absolute top-1 left-1 h-10 px-2 rounded-lg text-white/55 hover:text-brand transition flex items-center gap-1 text-xs"
          title="استرجاع"
        >
          <ArchiveRestore size={14} /> استرجاع
        </button>
      )}

      {/* labels */}
      {labels.length > 0 && (
        <div className="flex flex-wrap gap-1 mb-2">
          {labels.map((l, i) => {
            const c = LABEL_COLORS.find((x) => x.key === l.color) || LABEL_COLORS[0];
            return (
              <span key={i} className={`${c.bg} h-1.5 rounded-full`} style={{ width: Math.max(24, l.name.length * 6) + 'px' }} title={l.name} />
            );
          })}
        </div>
      )}

      <div className="flex items-start gap-1">
        <CheckButton completed={completed} onClick={(e) => { e.stopPropagation(); onToggle?.(task, e); }} />

        <div className="flex-1 min-w-0 pl-8 pt-2">
          <h3 className={`font-semibold text-[15px] leading-snug flex items-center gap-1.5 transition-colors
            ${completed ? 'line-through text-white/55' : 'text-white'}`}>
            <span className="flex-1">{task.title}</span>
          </h3>

          <div className="flex flex-wrap items-center gap-1.5 mt-2 text-xs text-white/60">
            {showType && <span className="bg-white/5 px-1.5 py-0.5 rounded-md">{TASK_TYPES[task.type]}</span>}
            {due && (
              <span className={`flex items-center gap-1 ${DUE_TONE[due.tone]}`}>
                <Clock size={12} />
                {due.label}
              </span>
            )}
            {onSnooze && !completed && (
              <span className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  onClick={() => setSnoozing(!snoozing)}
                  className="flex items-center gap-1 h-8 px-2 rounded-md text-white/55 hover:text-brand hover:bg-white/5 transition"
                  title="تأجيل"
                >
                  <AlarmClockOff size={11} /> أجّل
                </button>
                {snoozing && (
                  <span className="flex flex-wrap items-center gap-1">
                    {[['tomorrow', 'لبكرة'], ['week', 'للأسبوع الجاي'], ['none', 'بدون موعد']].map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => { setSnoozing(false); onSnooze(task, snoozeTo(task.due_date, key)); }}
                        className="h-8 px-2.5 rounded-md bg-brand/10 text-brand hover:bg-brand/20"
                      >
                        {label}
                      </button>
                    ))}
                  </span>
                )}
              </span>
            )}
            {task.description && <AlignLeft size={11} className="opacity-60" />}
            {checklist.length > 0 && (
              <span className={`flex items-center gap-1 tabular px-1.5 rounded ${doneCount === checklist.length ? 'bg-brand/15 text-brand' : ''}`}>
                <CheckSquare size={11} /> {doneCount}/{checklist.length}
              </span>
            )}
            {task.location && <span className="flex items-center gap-1"><MapPin size={11} /> {task.location}</span>}
            {task.chapters && <span className="flex items-center gap-1"><BookOpen size={11} /> {task.chapters}</span>}
          </div>
        </div>
      </div>
    </motion.div>
  );
}

// زر checkbox مع animation spring + ripple ring
function CheckButton({ completed, onClick }) {
  return (
    <button
      onClick={onClick}
      className="-mt-1 -ms-1 shrink-0 relative w-11 h-11 flex items-center justify-center"
      aria-label={completed ? 'إلغاء إكمال' : 'إكمال'}
    >
      <AnimatePresence mode="wait" initial={false}>
        {completed ? (
          <motion.span
            key="checked"
            initial={{ scale: 0.3, rotate: -30, opacity: 0 }}
            animate={{ scale: 1, rotate: 0, opacity: 1 }}
            exit={{ scale: 0.3, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 500, damping: 18 }}
            className="text-brand"
          >
            <CheckCircle2 size={24} strokeWidth={2.5} />
          </motion.span>
        ) : (
          <motion.span
            key="empty"
            initial={{ scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.8, opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="text-white/50 hover:text-brand transition-colors"
          >
            <Circle size={24} strokeWidth={2} />
          </motion.span>
        )}
      </AnimatePresence>

      {/* ripple عند الإكمال */}
      {completed && (
        <motion.span
          initial={{ scale: 0.4, opacity: 0.6 }}
          animate={{ scale: 2.5, opacity: 0 }}
          transition={{ duration: 0.7, ease: 'easeOut' }}
          className="absolute inset-2 rounded-full border-2 border-brand pointer-events-none"
        />
      )}
    </button>
  );
}
