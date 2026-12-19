// Pure calculation functions. No DOM or database access. Money = integer sen.
export const num = v => {
  const t=String(v??'').trim();
  if(!t||! /^[-+]?(?:\d+(?:\.\d*)?|\.\d+|\d{1,3}(?:,\d{3})+(?:\.\d+)?)$/.test(t)) return null;
  const n=Number(t.replace(/,/g,''));return Number.isFinite(n)&&Math.abs(n)<=Number.MAX_SAFE_INTEGER/100?n:null;
};
export const toSen = v => {const n=num(v);return n==null?0:Math.round(n*100);};
export const fmtRM = s => s == null ? '–' : (s < 0 ? '-' : '') + 'RM' + (Math.abs(s) / 100).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fmtNum = (n, d = 1) => n == null ? '–' : n.toLocaleString('en-MY', { minimumFractionDigits: d, maximumFractionDigits: d });
export const fmtDate = s => s ? s.split('-').reverse().join('/') : '';
export const klToday = () => {
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-MY',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));
 return p.year+'-'+p.month+'-'+p.day;
};
const safeDiv = (a, b) => (b > 0 ? a / b : null);

export function minutesBetween(start, end) {
  if (!start || !end) return null;
  const [a, b] = start.split(':').map(Number), [c, d] = end.split(':').map(Number);
  let m = (c * 60 + d) - (a * 60 + b);
  if (m < 0) m += 1440; // crosses midnight
  return m;
}

export function fuelSenPerKm(set) { return set.fuelSenPerKmOverride ?? (set.kmPerL > 0 ? set.fuelSenPerL / set.kmPerL : 0); }

export function snapshotRates(set) {
 return {fuelRateSenPerKm:fuelSenPerKm(set),reserveRateSenPerKm:set.reserveSenPerKm||0,rateBasis:'recorded'};
}
// Best available measurement at or before each old session; if not measured, use configured estimate.
export function legacyRates(session,set,logs){
  const rate=fuelRate(logs.filter(x=>x.date<=session.date));
  return {...snapshotRates({...set,fuelSenPerKmOverride:set.useMeasured&&rate.measured?rate.senPerKm:null}),rateBasis:'legacy-estimate'};
}
export function sessionCalc(s, set) {
  const distance = Math.max(0, (s.odoEnd ?? 0) - (s.odoStart ?? 0));
  const minutes = minutesBetween(s.start, s.end);
  const hours = s.onlineHours != null ? s.onlineHours : (minutes != null ? minutes / 60 : 0);
  const gross = (s.cash || 0) + (s.cashless || 0) + (s.incentives || 0) + (s.tips || 0) + (s.cashback || 0);
  const feeDeducted = s.feeIncluded ? 0 : (s.fee || 0);
  const direct = (s.tolls || 0) + (s.parking || 0) + (s.otherExp || 0);
  const netBefore = gross - feeDeducted - direct;
  const fuel = Math.round(distance * (Number.isFinite(s.fuelRateSenPerKm) ? s.fuelRateSenPerKm : fuelSenPerKm(set)));
  const reserve = Math.round(distance * (Number.isFinite(s.reserveRateSenPerKm) ? s.reserveRateSenPerKm : (set.reserveSenPerKm || 0)));
  const profit = netBefore - fuel - reserve;
  return {
    distance, minutes, hours, hoursKnown:s.onlineHours!=null||minutes!=null, gross, feeDeducted, direct, netBefore, fuel, reserve, profit,
    margin: gross > 0 ? profit / gross * 100 : null,
    grossPerKm: safeDiv(gross, distance), grossPerHr: safeDiv(gross, hours), profitPerKm: safeDiv(profit, distance), profitPerHr:safeDiv(profit,hours),
  };
}

export function summarise(list, set) {
  const t = { n: list.length, unknownHours:0, trips: 0, hours: 0, km: 0, gross: 0, feeDeducted: 0, direct: 0, netBefore: 0, fuel: 0, reserve: 0, profit: 0 };
  for (const s of list) {
    const c = sessionCalc(s, set);
    if(!c.hoursKnown||c.hours<=0)t.unknownHours++;t.trips += s.trips || 0; t.hours += c.hours; t.km += c.distance;
    for (const k of ['gross', 'feeDeducted', 'direct', 'netBefore', 'fuel', 'reserve', 'profit']) t[k] += c[k];
  }
  t.margin = t.gross > 0 ? t.profit / t.gross * 100 : null;
  t.grossPerKm = safeDiv(t.gross, t.km); t.grossPerHr = t.unknownHours?null:safeDiv(t.gross, t.hours); t.profitPerKm = safeDiv(t.profit, t.km); t.profitPerHr=t.unknownHours?null:safeDiv(t.profit,t.hours);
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
  if (key === 'all') return ['0000-01-01', '9999-12-31'];
  if (key === 'today') return [today, today];
  if (key === 'week') { const back = (d.getUTCDay() - weekStart + 7) % 7; return [addDays(today, -back), today]; }
  if (key === 'month') return [iso(new Date(Date.UTC(y, m, 1))), today];
  if (key === 'lastMonth') return [iso(new Date(Date.UTC(y, m - 1, 1))), iso(new Date(Date.UTC(y, m, 0)))];
  if (key === 'year') return [`${y}-01-01`, today];
  return [custom.from || '0000-01-01', custom.to || '9999-12-31'];
}

/* ---------- Phase 2: shared mileage ---------- */
export const PURPOSES = { grabcar: 'GrabCar', partner_commute: "Partner's commute", personal: 'Personal use', household: 'Household errands', long_distance: 'Long-distance', other: 'Other', unclassified: 'Unclassified mileage' };
export function usageRecords(sessions, trips) {
  const m = (x, kind, purpose, label) => ({ id: x.id, kind, purpose, date: x.date, odoStart: x.odoStart, odoEnd: x.odoEnd, km: Math.max(0, x.odoEnd - x.odoStart), label, driver: x.driver, sample: x.sample });
  return [...sessions.map(s => m(s, 'session', 'grabcar', s.area || 'GrabCar session')), ...trips.map(t => m(t, 'trip', t.purpose, t.description || PURPOSES[t.purpose]))];
}
export function mileageByCategory(recs) {
  const t = { total: 0 }; for (const k in PURPOSES) t[k] = 0;
  for (const r of recs) { const k=Object.hasOwn(PURPOSES,r.purpose)?r.purpose:'unclassified';t[k] += r.km;t.total += r.km; }
  return t;
}
// Overlapping odometer ranges and unrecorded gaps, across all records.
export function mileageIssues(recs) {
  const L = [...recs].sort((a, b) => a.odoStart - b.odoStart || a.odoEnd - b.odoEnd), overlaps = [], gaps = [];
  let prev = null;
  for (const r of L) {
    if (prev) {
      if (r.odoStart < prev.odoEnd) overlaps.push([prev, r]);
      else if (r.odoStart > prev.odoEnd) gaps.push({ from: prev.odoEnd, to: r.odoStart, km: r.odoStart - prev.odoEnd, after: prev, before: r });
    }
    if (!prev || r.odoEnd > prev.odoEnd) prev = r;
  }
  return { overlaps, gaps };
}

/* ---------- Phase 2: fuel ---------- */
// Full-tank-to-full-tank method. Litres from partial refills between two full fills
// are added to the interval ending at the next full fill. Fills before the first
// full fill cannot be measured and are ignored.
export function fuelIntervals(logs) {
  const L = [...logs].sort((a, b) => a.odo - b.odo), out = [];
  let base = null, litres = 0, cost = 0;
  for (const f of L) {
    if (!base) { if (f.fullTank) base = f; continue; }
    litres += f.litres; cost += f.amount;
    if (f.fullTank) {
      const km = f.odo - base.odo;
      if (km > 0 && litres > 0) out.push({ fromOdo: base.odo, toOdo: f.odo, date: f.date, km, litres, cost, kmPerL: km / litres, lPer100: litres / km * 100, costPerKm: cost / km });
      base = f; litres = 0; cost = 0;
    }
  }
  return { intervals: out, pendingLitres: litres, pendingCost: cost };
}
// Measured rate from the most recent n intervals (needs at least 2 full fills).
export function fuelRate(logs, n = 5) {
  const use = fuelIntervals(logs).intervals.slice(-n);
  if (!use.length) return { measured: false, n: 0 };
  const km = use.reduce((a, x) => a + x.km, 0), l = use.reduce((a, x) => a + x.litres, 0), c = use.reduce((a, x) => a + x.cost, 0);
  return { measured: true, n: use.length, km, kmPerL: km / l, lPer100: l / km * 100, senPerKm: c / km };
}
const dayDiff = (a, b) => (new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 864e5;
export function fuelStats(logs) {
  const L = [...logs].sort((a, b) => a.odo - b.odo);
  const amount = L.reduce((a, f) => a + f.amount, 0), litres = L.reduce((a, f) => a + f.litres, 0);
  let days = 0, km = 0;
  for (let i = 1; i < L.length; i++) { days += dayDiff(L[i - 1].date, L[i].date); km += L[i].odo - L[i - 1].odo; }
  const gaps = L.length - 1;
  return { n: L.length, amount, litres, avgDays: gaps > 0 ? days / gaps : null, avgKm: gaps > 0 ? km / gaps : null };
}
export function fuelByMonth(logs) {
  const m = {}; for (const f of logs) m[f.date.slice(0, 7)] = (m[f.date.slice(0, 7)] || 0) + f.amount;
  return Object.entries(m).sort((a, b) => b[0].localeCompare(a[0]));
}

/* ---------- Phase 3: maintenance, wallet, profitability views ---------- */
export const MAINT = { engine_oil: 'Engine oil', oil_filter: 'Oil filter', air_filter: 'Air filter', transmission: 'Transmission fluid', tyres: 'Tyres', brake_pads: 'Brake pads', battery: 'Battery', alignment: 'Wheel alignment and balancing', service: 'Scheduled servicing', repair: 'Unexpected repair', insurance: 'Insurance', road_tax: 'Road tax', other: 'Other vehicle expense' };
export const FIXED_CATS = ['insurance', 'road_tax']; // fixed costs, kept apart from wear-and-tear
export const WTYPES = { cashout: 'Cash-out to bank', deduction: 'Other charge deducted', cashback: 'Cashback', opening: 'Opening balance', balance_check: 'Balance check', wallet_earning: 'Earning (no longer used)', incentive: 'Incentive (no longer used)', cash_fare: 'Cash fare (no longer used)' };
export const LEGACY_W = ['wallet_earning', 'incentive', 'cash_fare']; // older entries, ignored: credits now come from sessions
const sumK = (a, k) => a.reduce((x, y) => x + (y[k] || 0), 0);
export function maintTotals(logs) {
  let wear = 0, fixed = 0;
  for (const l of logs) FIXED_CATS.includes(l.category) ? fixed += l.total || 0 : wear += l.total || 0;
  return { wear, fixed, all: wear + fixed };
}
// Only cashback (+) and deductions (-) affect profit. Earnings, incentives, cash fares and
// cash-outs are reconciliation only, because income already comes from sessions.
export function walletAdjust(w) {
  let cashback=0,deduction=0,cashoutFees=0;
  for(const t of w){
    if(t.status==='pending')continue;
    if(t.type==='cashback')cashback+=t.amount||0;
    else if(t.type==='deduction')deduction+=t.amount||0;
    else if(t.type==='cashout'&&t.feeAlreadyRecorded===false&&t.received!=null)cashoutFees+=Math.max(0,(t.amount||0)-t.received);
  }
  return {cashback,deduction,cashoutFees,net:cashback-deduction-cashoutFees};
}
export function cashFlow(ss, tr, fuel, maint, wallet, set) {
  const m = summarise(ss, set), tot = mileageByCategory(usageRecords(ss, tr)).total, share = tot > 0 ? m.km / tot : 0;
  const fuelPaid = sumK(fuel, 'amount'), mt = maintTotals(maint), adj = walletAdjust(wallet);
  const fuelShare = Math.round(fuelPaid * share), maintShare = Math.round(mt.wear * share), fixedShare = set.allocateFixed ? Math.round(mt.fixed * share) : 0;
  const net = m.gross - m.feeDeducted - m.direct - fuelShare - maintShare - fixedShare + adj.net;
  return { gross: m.gross, fees: m.feeDeducted, direct: m.direct, share, fuelShare, maintShare, fixedShare, cashback: adj.cashback, deduction: adj.deduction, cashoutFees:adj.cashoutFees, net,
    otherPaid: (fuelPaid - fuelShare) + (mt.wear - maintShare) + (mt.fixed - fixedShare) };
}
// Reserve accrued (GrabCar km x rate) against GrabCar's km-share of actual wear-and-tear spend. Never both in one profit figure.
export function reserveReport(sessions, trips, maint, set) {
  const m = summarise(sessions, set), tot = mileageByCategory(usageRecords(sessions, trips)).total, share = tot > 0 ? m.km / tot : 0;
  const actualShare = Math.round(maintTotals(maint).wear * share);
  return { accrued: m.reserve, actualShare, balance: m.reserve - actualShare, share };
}
export function reminders(logs, today, odo, days = 30, km = 500) {
  const latest = {};
  for (const l of logs) { const c = latest[l.category]; if (!c || l.date > c.date || (l.date === c.date && l.odo > c.odo)) latest[l.category] = l; }
  const rank = { ok: 0, soon: 1, overdue: 2 }, out = [];
  for (const [cat, l] of Object.entries(latest)) {
    if (!l.nextDate && !l.nextOdo) continue;
    let st = 'ok'; const why = [], up = x => { if (rank[x] > rank[st]) st = x; };
    if (l.nextDate) { const d = dayDiff(today, l.nextDate); if (d < 0) { up('overdue'); why.push(`${-d} days overdue`); } else if (d <= days) { up('soon'); why.push(`due in ${d} days`); } else why.push(`due ${fmtDate(l.nextDate)}`); }
    if (l.nextOdo && odo) { const r = l.nextOdo - odo; if (r <= 0) { up('overdue'); why.push(`${fmtNum(-r, 0)} km overdue`); } else if (r <= km) { up('soon'); why.push(`in ${fmtNum(r, 0)} km`); } else why.push(`at ${fmtNum(l.nextOdo, 0)} km`); }
    out.push({ cat, log: l, status: st, why });
  }
  return out.sort((a, b) => rank[b.status] - rank[a.status]);
}
export const weekStartOf = (date, ws = 1) => addDays(date, -((D(date).getUTCDay() - ws + 7) % 7));
// GrabPay fares, incentives and tips reach the wallet automatically, so they come from sessions.
// Cash fares are paid straight to the driver and never enter the wallet. Wallet entries only record
// what changes the wallet outside sessions: opening balance, cashback, deductions and cash-outs.
export function walletExpected(sessions, wallet, upTo = '9999-12-31') {
  let b = 0;
  for (const s of sessions) if (s.date <= upTo) b += (s.cashless || 0) + (s.incentives || 0) + (s.tips || 0) + (s.cashback || 0);
  for (const t of wallet) {
    if (t.date > upTo) continue;
    const a = t.amount || 0;
    if (t.type === 'opening' || t.type === 'cashback') b += a; else if (t.type === 'deduction' || t.type === 'cashout') b -= a;
  }
  return b;
}
export function walletBalance(sessions, wallet) {
  return { balance: walletExpected(sessions, wallet), pending: wallet.filter(t => t.type === 'cashout' && t.status === 'pending').reduce((a, t) => a + (t.amount || 0), 0) };
}
export function walletWeekly(sessions, wallet, ws = 1) {
  const W = {}, g = d => (W[weekStartOf(d, ws)] ??= { week: weekStartOf(d, ws), cash: 0, grabpay: 0, incentives: 0, tips: 0, cashbackS: 0, sessionFees: 0, cashback: 0, deductions: 0, cashout: 0, received: 0, pending: 0, check: null });
  for (const s of sessions) { const w = g(s.date); w.cash += s.cash || 0; w.grabpay += s.cashless || 0; w.incentives += s.incentives || 0; w.tips += s.tips || 0; w.cashbackS += s.cashback || 0; if (!s.feeIncluded) w.sessionFees += s.fee || 0; }
  for (const t of wallet) {
    const w = g(t.date), a = t.amount || 0;
    if (t.type === 'cashback') w.cashback += a; else if (t.type === 'deduction') w.deductions += a;
    else if (t.type === 'cashout') { if (t.status === 'pending') w.pending += a; else { w.cashout += a; w.received += t.received ?? a; } }
    else if (t.type === 'balance_check' && (!w.check || t.date >= w.check.date)) w.check = { date: t.date, actual: a };
  }
  return Object.values(W).map(w => {
    const credits = w.grabpay + w.incentives + w.tips + w.cashbackS + w.cashback, closing = walletExpected(sessions, wallet, addDays(w.week, 6));
    const diff = w.check ? w.check.actual - walletExpected(sessions, wallet, w.check.date) : null;
    return { ...w, credits, closing, diff, status: diff == null ? 'none' : Math.abs(diff) > 100 ? 'diff' : 'ok', feeWarn: w.sessionFees > 0 && w.deductions > 0 };
  }).sort((a, b) => b.week.localeCompare(a.week));
}

/* ---------- Phase 4: personal finance ---------- */
export const KINDS = { essential: 'Essential expenses', longterm: 'Long-term savings and investments', shortterm: 'Short-term savings', discretionary: 'Discretionary spending' };
export const STYPES = { longterm: 'Long-term savings or investment', shortterm: 'Short-term savings', emergency: 'Emergency fund', withdrawal: 'Withdrawal', cashback: 'Housing cashback (excluded)' };
export const monthRange = ym => { const [y, m] = ym.split('-').map(Number); return [`${ym}-01`, iso(new Date(Date.UTC(y, m, 0)))]; };
export const shiftMonth = (ym, n) => { const [y, m] = ym.split('-').map(Number); return iso(new Date(Date.UTC(y, m - 1 + n, 1))).slice(0, 7); };
// Commitments are listed per scenario ('current' or 'future') and never mixed.
export function commitTotals(commits, scenario) {
  const items = commits.filter(c => c.scenario === scenario && c.active !== false), byKind = {}; let total = 0;
  for (const c of items) { byKind[c.bucket] = (byKind[c.bucket] || 0) + (c.amount || 0); total += c.amount || 0; }
  return { items, total, byKind };
}
// Housing cashback is recorded but excluded from every savings figure.
export function savingsTotals(tx) {
  const t = { longterm: 0, shortterm: 0, emergency: 0, withdrawn: 0, cashbackExcluded: 0 };
  for (const x of tx) { const a = x.amount || 0; if (x.type === 'withdrawal') t.withdrawn += a; else if (x.type === 'cashback') t.cashbackExcluded += a; else if (x.type in t) t[x.type] += a; }
  t.saved = t.longterm + t.shortterm + t.emergency; t.available = t.saved - t.withdrawn;
  return t;
}
// One row per budget type (categories sharing a type are combined). Targets are a share of total income.
export function budgetRows(cats, income, ct, sv) {
  const g = {};
  for (const c of cats) { const r = (g[c.kind] ??= { kind: c.kind, names: [], percent: 0 }); r.names.push(c.name); r.percent += c.percent || 0; }
  return Object.values(g).map(r => ({ ...r, names: r.names.join(' + '), target: Math.round(Math.max(0, income) * r.percent / 100), planned: ct.byKind[r.kind] || 0,
    actual: r.kind === 'longterm' ? sv.longterm : r.kind === 'shortterm' ? sv.shortterm + sv.emergency : null }));
}
export function scenarioSummary(salary, income, ct, target, avgPerDay) {
  const free = income - ct.total, needed = Math.max(0, target + ct.total - salary);
  return { free, gap: Math.max(0, target - free), needed, days: avgPerDay > 0 ? Math.ceil(needed / avgPerDay) : null };
}

export const catOf = (c, cats) => cats.find(x => x.id === c.catId) || cats.find(x => x.kind === c.bucket) || null;
// One card per budget category, holding its own items for the chosen scenario.
export function budgetCards(cats, commits, scenario, income, sv) {
  const seen = new Set();
  return cats.map(cat => {
    const items = commits.filter(c => c.scenario === scenario && catOf(c, cats)?.id === cat.id).sort((a, b) => (b.amount || 0) - (a.amount || 0));
    const first = !seen.has(cat.kind); seen.add(cat.kind);
    return { cat, items, target: Math.round(Math.max(0, income) * (cat.percent || 0) / 100), planned: items.filter(c => c.active !== false).reduce((a, c) => a + (c.amount || 0), 0),
      actual: !first ? null : cat.kind === 'longterm' ? sv.longterm : cat.kind === 'shortterm' ? sv.shortterm + sv.emergency : null };
  });
}

/* ---------- Phase 5: float, reports ---------- */
// Cash counted at end of day includes the driver's own float; cash fares = counted - float.
export const floatCash = (counted, float) => counted == null ? null : counted - (float || 0);
export const periodKey = (date, gran, ws = 1) => gran === 'day' ? date : gran === 'week' ? weekStartOf(date, ws) : date.slice(0, 7);
export function periodSeries(sessions, wallet, set, gran = 'day', ws = 1) {
  const P = {}, g = k => (P[k] ??= { key:k,list:[],wallet:[] });
  for(const s of sessions)g(periodKey(s.date,gran,ws)).list.push(s);
  for(const t of wallet)if(['cashback','deduction','cashout'].includes(t.type))g(periodKey(t.date,gran,ws)).wallet.push(t);
  return Object.values(P).sort((a, b) => a.key.localeCompare(b.key)).map(p => {
    const m=summarise(p.list,set),a=walletAdjust(p.wallet),profit=m.profit+a.net,gross=m.gross+a.cashback;
    return {key:p.key,n:m.n,gross,profit,km:m.km,hours:m.hours,grossPerHr:m.unknownHours?null:safeDiv(gross,m.hours),grossPerKm:safeDiv(gross,m.km),profitPerKm:safeDiv(profit,m.km),profitPerHr:m.unknownHours?null:safeDiv(profit,m.hours)};
  });
}
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export function byWeekday(sessions, set) {
  const out = WEEKDAYS.map(l => ({ label: l, days: new Set(), list: [] }));
  for (const s of sessions) { const i = (D(s.date).getUTCDay() + 6) % 7; out[i].days.add(s.date); out[i].list.push(s); }
  return out.map(o => { const m = summarise(o.list, set); return { label: o.label, days: o.days.size, gross: m.gross, profit: m.profit, avgGross: o.days.size ? m.gross / o.days.size : 0, avgProfit: o.days.size ? m.profit / o.days.size : 0 }; });
}
export function byArea(sessions, set) {
  const A = Object.create(null); for (const s of sessions) (A[s.area || '(no area)'] ??= []).push(s);
  return Object.entries(A).map(([area, list]) => { const m = summarise(list, set); return { area, n: m.n, gross: m.gross, profit: m.profit, km: m.km, grossPerKm:m.grossPerKm,grossPerHr:m.grossPerHr,profitPerKm:m.profitPerKm,profitPerHr:m.profitPerHr }; }).sort((a,b)=>(b.profitPerHr??-Infinity)-(a.profitPerHr??-Infinity)||b.n-a.n);
}
export function maintByMonth(logs) {
  const M = {}; for (const l of logs) { const o = (M[l.date.slice(0, 7)] ??= { key: l.date.slice(0, 7), wear: 0, fixed: 0 }); FIXED_CATS.includes(l.category) ? o.fixed += l.total || 0 : o.wear += l.total || 0; }
  return Object.values(M).sort((a, b) => a.key.localeCompare(b.key));
}
export function savingsByMonth(tx) {
  const M = {}; for (const x of tx) (M[x.date.slice(0, 7)] ??= []).push(x);
  return Object.entries(M).sort((a, b) => a[0].localeCompare(b[0])).map(([key, l]) => ({ key, net: savingsTotals(l).available }));
}
export function ownershipCost(fuel, maint, totalKm) {
  const mt = maintTotals(maint), f = fuel.reduce((a, x) => a + (x.amount || 0), 0), total = f + mt.all;
  return { fuel: f, wear: mt.wear, fixed: mt.fixed, total, perKm: totalKm > 0 ? total / totalKm : null };
}
