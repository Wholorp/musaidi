// سياق المصادقة: التوكن، والمستخدم وملفه، ولون الموقع
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import api from '../utils/api.js';
import { applyPalette } from '../utils/palette.js';

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUserState] = useState(null);
  const [loading, setLoading] = useState(true);

  const setUser = useCallback((next) => {
    setUserState(next);
    if (next?.palette) applyPalette(next.palette);
  }, []);

  useEffect(() => {
    const token = localStorage.getItem('tms_token');
    if (!token) { setLoading(false); return; }
    api.get('/auth/me')
      .then((r) => setUser(r.data.user))
      // يطلعه بس لو التوكن مرفوض فعلاً، مو لو النت مقطوع
      .catch((err) => { if (err.response?.status === 401) localStorage.removeItem('tms_token'); })
      .finally(() => setLoading(false));
  }, [setUser]);

  const signIn = (data) => {
    localStorage.setItem('tms_token', data.token);
    setUser(data.user);
    return data.user;
  };

  const login = async (email, password) => signIn((await api.post('/auth/login', { email, password })).data);
  const register = async (email, password) => signIn((await api.post('/auth/register', { email, password })).data);

  // يحفظ جزء من الملف ويحدّث المستخدم
  const saveProfile = async (fields) => {
    const { data } = await api.put('/auth/profile', fields);
    setUser(data.user);
    return data.user;
  };

  const logout = () => {
    localStorage.removeItem('tms_token');
    setUserState(null);
  };

  return (
    <AuthCtx.Provider value={{ user, setUser, login, register, saveProfile, logout, loading }}>
      {children}
    </AuthCtx.Provider>
  );
}

export const useAuth = () => useContext(AuthCtx);
