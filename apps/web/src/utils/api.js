// عميل axios مع إرفاق التوكن
import axios from 'axios';

// VITE_API_URL='' يعني same-origin (relative). ?? يسمح بقيمة فارغة عمداً.
const base = import.meta.env.VITE_API_URL ?? '';
const api = axios.create({
  baseURL: base + '/api'
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('tms_token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (r) => r,
  (err) => {
    if (err.response?.status === 401) {
      localStorage.removeItem('tms_token');
      if (!location.pathname.startsWith('/login') && !location.pathname.startsWith('/register')) {
        location.href = '/login';
      }
    }
    return Promise.reject(err);
  }
);

export default api;
