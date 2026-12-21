// هوك لإدارة المهام + احتفالات الإكمال
import { useEffect, useState, useCallback } from 'react';
import confetti from 'canvas-confetti';
import api from '../utils/api.js';
import { errorText } from '../utils/finance.js';
import { useToast } from '../contexts/ToastContext.jsx';

// ألوان الاحتفال من لون الموقع الحالي
const brandColor = (name) => {
  const value = getComputedStyle(document.documentElement).getPropertyValue(`--b-${name}`).trim().split(/\s+/).map(Number);
  return value.length === 3 ? `#${value.map((n) => n.toString(16).padStart(2, '0')).join('')}` : '#8b7cff';
};
const brandColors = () => ['400', '300', '200', 'accent', '600'].map(brandColor);

function smallBurst(x, y) {
  confetti({
    particleCount: 45,
    spread: 55,
    startVelocity: 25,
    origin: { x, y },
    colors: brandColors(),
    scalar: 0.8,
    ticks: 90
  });
}

export default function useTasks(filter) {
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const toast = useToast();

  const [error, setError] = useState('');

  const fetch = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/tasks');
      setTasks(data);
      setError('');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, []);

  // يشغّل الطلب ويطلع رسالة واضحة لو فشل. rethrow للنماذج اللي لازم تبقى مفتوحة
  const attempt = async (run, { rethrow = false } = {}) => {
    try {
      return await run();
    } catch (err) {
      toast.error(errorText(err));
      if (rethrow) throw err;
      return null;
    }
  };

  useEffect(() => { fetch(); }, [fetch]);

  // أي تغيير في المهام (إضافة، إكمال، تعديل موعد) يحدّث رنات الجوال

  // مهام أضيفت من الإضافة السريعة أو نافذتها تظهر في كل صفحة مفتوحة.
  useEffect(() => {
    const refresh = () => fetch();
    window.addEventListener('tasks:changed', refresh);
    return () => window.removeEventListener('tasks:changed', refresh);
  }, [fetch]);

  const toggle = async (task, evt) => {
    // capture الموقع قبل await عشان ما ينضيع
    let burstX = 0.5, burstY = 0.5;
    if (evt?.currentTarget) {
      const r = evt.currentTarget.getBoundingClientRect();
      burstX = (r.left + r.width / 2) / window.innerWidth;
      burstY = (r.top + r.height / 2) / window.innerHeight;
    }

    const wasCompleted = task.status === 'completed';
    const newStatus = wasCompleted ? 'pending' : 'completed';
    const data = await attempt(async () => (await api.put(`/tasks/${task.id}`, { status: newStatus })).data);
    if (!data) return;
    setTasks((xs) => xs.map((t) => (t.id === task.id ? data : t)));

    if (newStatus === 'completed') smallBurst(burstX, burstY);
    else if (wasCompleted) toast.info('رجعت المهمة');
  };

  const remove = async (task) => {
    if (!confirm('حذف المهمة؟')) return;
    if ((await attempt(() => api.delete(`/tasks/${task.id}`))) === null) return;
    setTasks((xs) => xs.filter((t) => t.id !== task.id));
  };

  const create = async (payload) => {
    const { data } = await attempt(() => api.post('/tasks', payload), { rethrow: true });
    setTasks((xs) => [data, ...xs]);
    return data;
  };

  const update = async (id, payload) => {
    const { data } = await attempt(() => api.put(`/tasks/${id}`, payload), { rethrow: true });
    setTasks((xs) => xs.map((t) => (t.id === id ? data : t)));
    return data;
  };

  const archive = async (id) => {
    if ((await attempt(() => api.patch(`/tasks/${id}/archive`))) === null) return;
    setTasks((xs) => xs.filter((t) => t.id !== id));
    toast.info('انتقلت إلى الأرشيف');
  };

  const unarchive = async (id) => {
    if ((await attempt(() => api.patch(`/tasks/${id}/unarchive`))) === null) return;
    setTasks((xs) => xs.filter((t) => t.id !== id));
    toast.info('استُرجعت المهمة');
  };

  const filtered = filter ? tasks.filter(filter) : tasks;

  return { tasks: filtered, allTasks: tasks, loading, error, fetch, toggle, remove, create, update, archive, unarchive };
}
