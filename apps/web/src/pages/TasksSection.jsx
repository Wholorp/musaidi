// قسم المهام: رأس واحد وتبويبات لطرق العرض (اللوحة، التقويم، الأرشيف)
import { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { ListChecks, Plus, Columns3, CalendarDays, Archive } from 'lucide-react';
import api from '../utils/api.js';
import PageHeader, { PrimaryAction } from '../components/ui/PageHeader.jsx';
import Tabs from '../components/ui/Tabs.jsx';
import TaskForm from '../components/TaskForm.jsx';
import { TASKS_CHANGED } from '../components/QuickAdd.jsx';
import { useAuth } from '../contexts/AuthContext.jsx';
import { useToast } from '../contexts/ToastContext.jsx';
import { defaultTaskType } from '../utils/user.js';
import { errorText } from '../utils/finance.js';

const VIEWS = [
  { to: '/tasks', end: true, label: 'اللوحة', icon: Columns3 },
  { to: '/tasks/calendar', label: 'التقويم', icon: CalendarDays },
  { to: '/tasks/archive', label: 'الأرشيف', icon: Archive },
];

export default function TasksSection() {
  const { user } = useAuth();
  const toast = useToast();
  const [adding, setAdding] = useState(false);

  const create = async (payload) => {
    try {
      await api.post('/tasks', payload);
      window.dispatchEvent(new Event(TASKS_CHANGED));
      setAdding(false);
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <PageHeader
        icon={ListChecks}
        title="المهام"
        subtitle="كل مهامك في مكان واحد، بثلاث طرق عرض."
        action={<PrimaryAction icon={Plus} onClick={() => setAdding(true)}>مهمة جديدة</PrimaryAction>}
      >
        <Tabs items={VIEWS} label="طريقة العرض" />
      </PageHeader>
      <Outlet />
      {adding && <TaskForm defaultType={defaultTaskType(user)} onClose={() => setAdding(false)} onSubmit={create} />}
    </div>
  );
}
