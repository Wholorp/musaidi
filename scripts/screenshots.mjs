// Takes the README screenshots from a running dev setup (npm run dev:api + npm run dev:web)
// after seeding the demo account (apps/api/scripts/seed-demo.js).
//   node scripts/screenshots.mjs [http://localhost:5175]
// Uses puppeteer, which the bot already installs.
import { mkdir } from 'node:fs/promises';
import puppeteer from 'puppeteer';

const BASE = process.argv[2] || 'http://localhost:5175';
const OUT = new URL('../docs/screenshots/', import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const res = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'demo@example.com', password: 'demo-pass-123' }),
});
if (!res.ok) throw new Error(`login failed (${res.status}): run apps/api/scripts/seed-demo.js first`);
const { token } = await res.json();

await mkdir(OUT, { recursive: true });
const browser = await puppeteer.launch({ headless: true });

async function shoot(name, path, { mobile = false, tab = null, fullPage = false } = {}) {
  const page = await browser.newPage();
  await page.setViewport(mobile
    ? { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
    : { width: 1440, height: 900, deviceScaleFactor: 1.5 });
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.evaluate((t) => localStorage.setItem('tms_token', t), token);
  await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('main h1, h1', { timeout: 15000 });
  if (tab) {
    const [button] = await page.$$(`xpath/.//button[normalize-space(.)='${tab}']`);
    if (!button) throw new Error(`tab not found: ${tab}`);
    await button.click();
    await page.waitForNetworkIdle({ idleTime: 400, timeout: 8000 }).catch(() => {});
  }
  // let entrance animations finish
  await sleep(2000);
  await page.screenshot({ path: `${OUT}${name}.png`, fullPage });
  await page.close();
  console.log(`saved docs/screenshots/${name}.png`);
}

await shoot('home', '/');
await shoot('tasks', '/tasks');
await shoot('calendar', '/tasks/calendar');
await shoot('money', '/finance');
await shoot('plan', '/finance', { tab: 'الخطة' });
await shoot('rent', '/finance', { tab: 'العقارات' });
await shoot('notes', '/notes');
await shoot('mobile-home', '/', { mobile: true });
await shoot('mobile-money', '/finance', { mobile: true });
await shoot('mobile-tasks', '/tasks', { mobile: true });

await browser.close();
