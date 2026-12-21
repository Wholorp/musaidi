// ألوان الموقع: القيم في index.css، وهنا الأسماء واختيار المستخدم
export const PALETTES = [
  { key: 'iris', label: 'بنفسجي', swatch: ['#a59bff', '#8b7cff', '#5b8cff'] },
  { key: 'ocean', label: 'سماوي', swatch: ['#78cefc', '#38bdf8', '#818cf8'] },
  { key: 'amber', label: 'كهرماني', swatch: ['#fbc45f', '#f5a623', '#ff7657'] },
  { key: 'coral', label: 'مرجاني', swatch: ['#ff948c', '#ff6b6b', '#ffa45c'] }
];

const KEY = 'tms_palette';

export function applyPalette(key) {
  if (!PALETTES.some((p) => p.key === key)) return;
  document.documentElement.dataset.palette = key;
  try { localStorage.setItem(KEY, key); } catch { /* التخزين مقفل */ }
}

// يطبق آخر لون قبل ما يرجع الحساب، عشان ما يومض لون ثاني
export function restorePalette() {
  try { applyPalette(localStorage.getItem(KEY) || 'iris'); } catch { applyPalette('iris'); }
}
