// "اليوم" و"هالشهر" بتوقيت المستخدم مو UTC، عشان ما يتقدم اليوم أو يتأخر بعد منتصف الليل
export const TZ = process.env.TZ_NAME || 'Asia/Riyadh';

const dateFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const partsFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'
});

// 'YYYY-MM-DD' بالتوقيت المحلي
export const localDate = (d = new Date()) => dateFmt.format(d);
// 'YYYY-MM' بالتوقيت المحلي
export const localMonth = (d = new Date()) => localDate(d).slice(0, 7);

// يزيد أو ينقص أيام من تاريخ نصي 'YYYY-MM-DD'
export const shiftDate = (date, days) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);

// فرق التوقيت المحلي عن UTC بالدقائق عند لحظة معينة
function offsetMinutes(ms) {
  const p = Object.fromEntries(partsFmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return Math.round((asUTC - Math.floor(ms / 1000) * 1000) / 60000);
}

// وقت محلي (سنة، شهر 1-12، يوم، ساعة، دقيقة) → Date بالـUTC
export function localToUTC(Y, Mo, D, H = 0, Mi = 0) {
  const guess = Date.UTC(Y, Mo - 1, D, H, Mi);
  let ms = guess - offsetMinutes(guess) * 60000;
  ms = guess - offsetMinutes(ms) * 60000; // تصحيح لو فيه توقيت صيفي
  return new Date(ms);
}
