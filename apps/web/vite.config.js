import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// محلياً: الواجهة تمرر /api للخادم، فتشتغل من الجوال على نفس الشبكة بعنوان واحد
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5175,
    host: true,
    proxy: { '/api': 'http://127.0.0.1:5055' }
  }
});
