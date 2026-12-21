// تقويم شهري بسيط يعرض المهام على تواريخها
import { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronRight, ChevronLeft, MapPin, Clock } from 'lucide-react';
import {
  startOfMonth, endOfMonth, startOfWeek, endOfWeek,
  eachDayOfInterval, format, isSameMonth, isSameDay, addMonths, subMonths
} from 'date-fns';
import { ar } from 'date-fns/locale';
import useTasks from '../hooks/useTasks.js';
import TaskDetail from '../components/TaskDetail.jsx';
import { splitDue, dueTime, timeLabel, dayKey } from '../utils/due.js';

export default function CalendarPage() {
  const { allTasks, fetch } = useTasks();
  const [cursor, setCursor] = useState(new Date());
  const [selected, setSelected] = useState(new Date());
  const [openTask, setOpenTask] = useState(null);

  const days = useMemo(() => {
    const start = startOfWeek(startOfMonth(cursor), { weekStartsOn: 6 }); // السبت
    const end = endOfWeek(endOfMonth(cursor), { weekStartsOn: 6 });
    return eachDayOfInterval({ start, end });
  }, [cursor]);

  // نفس قراءة utils/due.js: اليوم من أول 10 أحرف، بدون تحويل توقيت
  const tasksByDay = useMemo(() => {
    const map = {};
    for (const t of allTasks) {
      const day = splitDue(t.due_date)?.day;
      if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
      (map[day] ||= []).push(t);
    }
    // اللي لها ساعة أولاً حسب الساعة، وبعدها اللي بدون ساعة
    for (const list of Object.values(map)) {
      list.sort((a, b) => (dueTime(a.due_date) || '99').localeCompare(dueTime(b.due_date) || '99'));
    }
    return map;
  }, [allTasks]);

  const selTasks = tasksByDay[dayKey(selected)] || [];

  const weekdays = ['سبت','أحد','اثنين','ثلاثاء','أربعاء','خميس','جمعة'];

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-center sm:justify-end">
        <div className="flex items-center gap-2">
          <button onClick={() => setCursor(subMonths(cursor, 1))} aria-label="الشهر السابق" className="btn-ghost w-11 h-11 flex items-center justify-center rounded-lg"><ChevronRight size={18}/></button>
          <div className="glass px-4 h-11 flex items-center justify-center rounded-lg font-semibold min-w-[140px] text-center text-sm">
            {format(cursor, 'MMMM yyyy', { locale: ar })}
          </div>
          <button onClick={() => setCursor(addMonths(cursor, 1))} aria-label="الشهر التالي" className="btn-ghost w-11 h-11 flex items-center justify-center rounded-lg"><ChevronLeft size={18}/></button>
        </div>
      </div>

      <div className="grid lg:grid-cols-[1fr_320px] gap-4">
        <div className="glass rounded-2xl p-2 sm:p-4">
          <div className="grid grid-cols-7 gap-1 text-center text-xs text-white/60 mb-2">
            {weekdays.map((d) => <div key={d} className="py-1">{d}</div>)}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {days.map((d) => {
              const key = dayKey(d);
              const list = tasksByDay[key] || [];
              const isSel = isSameDay(d, selected);
              const dim = !isSameMonth(d, cursor);
              return (
                <motion.button
                  key={key}
                  onClick={() => setSelected(d)}
                  whileHover={{ scale: 1.04 }}
                  aria-label={`${format(d, 'EEEE d MMMM', { locale: ar })}${list.length ? `، ${list.length} مهام` : ''}`}
                  aria-pressed={isSel}
                  className={`aspect-square min-h-10 rounded-lg p-1 flex flex-col items-center justify-center gap-0.5 text-sm relative transition
                    ${isSel ? 'bg-brand-gradient text-ink-900 font-bold glow-green' : 'bg-white/[0.03] hover:bg-white/[0.06]'}
                    ${dim ? 'opacity-30' : ''}`}
                >
                  <span className="text-sm tabular leading-none">{format(d, 'd')}</span>
                  {list.length > 0 && (
                    <span className={`text-xs leading-none min-w-4 px-1 py-0.5 rounded-full tabular ${isSel ? 'bg-ink-900/30 text-ink-900' : 'bg-brand/20 text-brand'}`}>
                      {list.length}
                    </span>
                  )}
                </motion.button>
              );
            })}
          </div>
        </div>

        <div className="glass rounded-2xl p-4">
          <h3 className="font-bold mb-3">
            مهام {format(selected, 'EEEE dd MMM', { locale: ar })}
          </h3>
          {selTasks.length === 0 ? (
            <div className="text-center text-white/50 py-8 text-sm">لا مهام</div>
          ) : (
            <div className="space-y-2">
              {selTasks.map((t) => {
                const time = timeLabel(dueTime(t.due_date));
                return (
                  <button
                    key={t.id}
                    onClick={() => setOpenTask(t)}
                    className="w-full min-h-12 text-start bg-white/[0.03] border border-white/5 rounded-lg p-3 hover:border-brand/30 active:bg-white/[0.06] transition"
                  >
                    <div className={`font-semibold text-sm ${t.status === 'completed' ? 'line-through text-white/50' : ''}`}>{t.title}</div>
                    {(time || t.location) && (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs text-white/55">
                        {time && <span className="flex items-center gap-1 text-brand tabular"><Clock size={12} /> {time}</span>}
                        {t.location && <span className="flex items-center gap-1"><MapPin size={12} /> {t.location}</span>}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <AnimatePresence>
        {openTask && (
          <TaskDetail
            task={openTask}
            onClose={() => setOpenTask(null)}
            onUpdated={(u) => { setOpenTask(u); fetch(); }}
            onDeleted={() => { setOpenTask(null); fetch(); }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
