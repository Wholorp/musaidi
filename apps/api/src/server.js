// نقطة دخول الخادم
import app from './app.js';
import { resumeBots } from './utils/botManager.js';

const PORT = process.env.PORT || 5055;
// على السيرفر HOST=127.0.0.1 عشان الخادم ما ينفتح للنت إلا من nginx
const HOST = process.env.HOST || '0.0.0.0';
app.listen(PORT, HOST, () => {
  console.log(`🚀 الخادم جاهز على http://${HOST}:${PORT}`);
  resumeBots();
});
