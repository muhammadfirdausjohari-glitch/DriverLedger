// Pure calculation functions. No DOM or database access. Money = integer sen.
export const toSen = v => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? Math.round(n * 100) : 0; };
export const num = v => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : null; };
export const fmtRM = s => s == null ? '–' : (s < 0 ? '-' : '') + 'RM' + (Math.abs(s) / 100).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fmtNum = (n, d = 1) => n == null ? '–' : n.toLocaleString('en-MY', { minimumFractionDigits: d, maximumFractionDigits: d });
export const fmtDate = s => s ? s.split('-').reverse().join('/') : '';
export const klToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }).format(new Date());
const safeDiv = (a, b) => (b > 0 ? a / b : null);

export function minutesBetween(start, end) {
  if (!start || !end) return null;
  const [a, b] = start.split(':').map(Number), [c, d] = end.split(':').map(Number);
  let m = (c * 60 + d) - (a * 60 + b);
  if (m <= 0) m += 1440; // crosses midnight
  return m;
}

export function fuelSenPerKm(set) { return set.kmPerL > 0 ? set.fuelSenPerL / set.kmPerL : 0; }

export function sessionCalc(s, set) {
  const distance = Math.max(0, (s.odoEnd ?? 0) - (s.odoStart ?? 0));
  const minutes = minutesBetween(s.start, s.end);
  const hours = s.onlineHours != null ? s.onlineHours : (minutes != null ? minutes / 60 : 0);
  const gross = (s.cash || 0) + (s.cashless || 0) + (s.incentives || 0) + (s.tips || 0);
  const feeDeducted = s.feeIncluded ? 0 : (s.fee || 0);
  const direct = (s.tolls || 0) + (s.parking || 0) + (s.otherExp || 0);
  const netBefore = gross - feeDeducted - direct;
  const fuel = Math.round(distance * fuelSenPerKm(set));
  const reserve = Math.round(distance * (set.reserveSenPerKm || 0));
  const profit = netBefore - fuel - reserve;
  return {
    distance, minutes, hours, gross, feeDeducted, direct, netBefore, fuel, reserve, profit,
    margin: gross > 0 ? profit / gross * 100 : null,
    grossPerKm: safeDiv(gross, distance), grossPerHr: safeDiv(gross, hours), profitPerKm: safeDiv(profit, distance),
  };
}

export function summarise(list, set) {
  const t = { n: list.length, trips: 0, hours: 0, km: 0, gross: 0, feeDeducted: 0, direct: 0, netBefore: 0, fuel: 0, reserve: 0, profit: 0 };
  for (const s of list) {
    const c = sessionCalc(s, set);
    t.trips += s.trips || 0; t.hours += c.hours; t.km += c.distance;
    for (const k of ['gross', 'feeDeducted', 'direct', 'netBefore', 'fuel', 'reserve', 'profit']) t[k] += c[k];
  }
  t.margin = t.gross > 0 ? t.profit / t.gross * 100 : null;
  t.grossPerKm = safeDiv(t.gross, t.km); t.grossPerHr = safeDiv(t.gross, t.hours); t.profitPerKm = safeDiv(t.profit, t.km);
  return t;
}

// Returns the first session whose odometer range overlaps cand (excluding itself).
export function odoOverlap(list, cand) {
  return list.find(o => o.id !== cand.id && cand.odoStart < o.odoEnd && o.odoStart < cand.odoEnd) || null;
}

const D = s => new Date(s + 'T00:00:00Z');
const iso = d => d.toISOString().slice(0, 10);
export const addDays = (s, n) => { const d = D(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export function rangeFor(key, today, weekStart = 1, custom = {}) {
  const d = D(today), y = d.getUTCFullYear(), m = d.getUTCMonth();
  if (key === 'today') return [today, today];
  if (key === 'week') { const back = (d.getUTCDay() - weekStart + 7) % 7; return [addDays(today, -back), today]; }
  if (key === 'month') return [iso(new Date(Date.UTC(y, m, 1))), today];
  if (key === 'lastMonth') return [iso(new Date(Date.UTC(y, m - 1, 1))), iso(new Date(Date.UTC(y, m, 0)))];
  if (key === 'year') return [`${y}-01-01`, today];
  return [custom.from || '0000-01-01', custom.to || '9999-12-31'];
}
