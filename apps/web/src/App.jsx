import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './contexts/AuthContext.jsx';
import Layout from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Tasks from './pages/Tasks.jsx';
import Calendar from './pages/Calendar.jsx';
import Settings from './pages/Settings.jsx';
import Archive from './pages/Archive.jsx';
import Finance from './pages/Finance.jsx';
import Notes from './pages/Notes.jsx';
import BotPage from './pages/Bot.jsx';
import Welcome from './pages/Welcome.jsx';
import TasksSection from './pages/TasksSection.jsx';

// welcome: صفحة الترحيب نفسها، والباقي يحوّل لها لين يكمل المستخدم بياناته
function Protected({ children, welcome = false }) {
  const { user, loading } = useAuth();
  const { pathname } = useLocation();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-10 h-10 border-4 border-brand border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace state={{ from: pathname }} />;
  if (!welcome && !user.onboarded) return <Navigate to="/welcome" replace />;
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/welcome" element={<Protected welcome><Welcome /></Protected>} />
      <Route element={<Protected><Layout /></Protected>}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/tasks" element={<TasksSection />}>
          <Route index element={<Tasks />} />
          <Route path="calendar" element={<Calendar />} />
          <Route path="archive" element={<Archive />} />
        </Route>
        <Route path="/finance" element={<Finance />} />
        <Route path="/notes" element={<Notes />} />
        {/* عناوين قديمة صارت داخل المهام */}
        <Route path="/calendar" element={<Navigate to="/tasks/calendar" replace />} />
        <Route path="/archive" element={<Navigate to="/tasks/archive" replace />} />
        <Route path="/academic" element={<Navigate to="/tasks" replace />} />
        <Route path="/bot" element={<BotPage />} />
        <Route path="/settings" element={<Settings />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
