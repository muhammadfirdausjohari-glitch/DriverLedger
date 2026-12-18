import { openDB, all, put, del, clear, replaceAll, dumpAll, validateBackup, DB_VERSION } from './db.js';
import * as G from './charts.js';
import { toCSV, datasets, reportCols } from './csv.js';
import * as C from './calc.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DEFAULTS = { id: 'main', reserveSenPerKm: 8, kmPerL: 20, fuelSenPerL: 205, weekStart: 1, theme: 'auto', lastBackup: null, backupRemindDays: 7, useMeasured: true, allocateFixed: false, remindDays: 30, remindKm: 500, salarySen: 220000, savingsTargetSen: 100000, grabMode: 'actual', grabPlanSen: 0, scenario: 'current', floatSen: 1000 };
let formFloat = 0, chart = { gran: 'day', metric: 'profit', area: '', purpose: '' };
let S = { ...DEFAULTS }, sessions = [], trips = [], fuelLogs = [], maint = [], wallet = [], commits = [], cats = [], savings = [], finMonth = C.klToday().slice(0, 7), repTab = 'profit', view = 'dashboard', filter = { key: 'month', from: '', to: '' };

async function load() {
  commits = await all('financial_commitments'); cats = (await all('budget_categories')).sort((a, b) => (a.order || 0) - (b.order || 0)); savings = await all('savings_transactions');
  maint = await all('maintenance_logs'); wallet = await all('wallet_transactions');
  trips = await all('vehicle_trips'); fuelLogs = await all('fuel_logs'); sessions = (await all('grab_sessions')).sort((a, b) => (b.date + (b.start || '')).localeCompare(a.date + (a.start || ''))); }
async function init() {
  await openDB();
  const saved = (await all('application_settings')).find(x => x.id === 'main');
  S = saved ? { ...DEFAULTS, ...saved } : await put('application_settings', { ...DEFAULTS });
  if (!(await all('vehicles')).length) await put('vehicles', { name: 'Perodua Bezza', fuelType: 'RON95' });
  await seedFinance(); applyTheme(); await load(); render();
  navigator.storage?.persist?.();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
const applyTheme = () => document.documentElement.dataset.theme = S.theme;
function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('show'); setTimeout(() => e.classList.remove('show'), 2200); }

/* ---------- views ---------- */
function render() {
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.v === view));
  const v = { dashboard: vDash, trips: vTrips, fuel: vFuel, reports: vReports, settings: vSet }[view];
  $('#main').innerHTML = v ? v() : vSoon(view);
  if (view === 'settings') storageInfo();
  window.scrollTo(0, 0);
}
const vSoon = v => { const [t, d] = { reports: ['Reports', 'Charts, breakdowns and CSV export arrive in Phase 5.'] }[v]; return `<h1>${t}</h1><div class="empty">${d}</div>`; };

const tile = (l, v, sub) => `<div class="tile"><span class="mut">${l}</span><b>${v}</b>${sub ? `<span class="sub">${sub}</span>` : ''}</div>`;
const perKm = v => v == null ? '–' : C.fmtRM(Math.round(v)) + '/km';
const perHr = v => v == null ? '–' : C.fmtRM(Math.round(v)) + '/h';

const FILTERS = [['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['lastMonth', 'Last month'], ['year', 'This year'], ['all', 'All'], ['custom', 'Custom']];
const range = () => C.rangeFor(filter.key, C.klToday(), S.weekStart, filter);
const inR = (arr, r) => arr.filter(x => x.date >= r[0] && x.date <= r[1]);
const filterBar = () => `<div class="chips">${FILTERS.map(([k, l]) => `<button class="chip ${filter.key === k ? 'on' : ''}" data-act="filter" data-k="${k}">${l}</button>`).join('')}</div>` +
  (filter.key === 'custom' ? `<form style="margin-bottom:12px"><label>From<input type="date" id="cf" value="${filter.from}"></label><label>To<input type="date" id="ct" value="${filter.to}"></label></form>` : '');
// Settings plus the measured fuel cost per km (when enabled and available).
function cfg() { const r = C.fuelRate(fuelLogs); return { ...S, fuelSenPerKmOverride: S.useMeasured && r.measured ? r.senPerKm : null }; }
function fuelBasis() {
  const r = C.fuelRate(fuelLogs);
  if (r.measured && S.useMeasured) return `measured ${C.fmtNum(r.kmPerL)} km/L`;
  return `manual ${C.fmtNum(S.kmPerL)} km/L`;
}

const sumBy = (a, k) => a.reduce((x, y) => x + (y[k] || 0), 0);
const currentOdo = () => Math.max(Number(lastOdoAll()) || 0, ...maint.map(m => m.odo || 0));
function vDash() {
  const t = C.klToday(), r = range(), cf = cfg(), ss = inR(sessions, r), tr = inR(trips, r);
  const m = C.summarise(ss, cf), td = C.summarise(sessions.filter(s => s.date === t), cf), adj = C.walletAdjust(inR(wallet, r));
  const profit = m.profit + adj.net, netBefore = m.netBefore + adj.net, margin = m.gross > 0 ? profit / m.gross * 100 : null;
  const mc = C.mileageByCategory(C.usageRecords(ss, tr)), bought = sumBy(inR(fuelLogs, r), 'amount');
  const flow = C.cashFlow(ss, tr, inR(fuelLogs, r), inR(maint, r), inR(wallet, r), S), mt = C.maintTotals(inR(maint, r));
  const due = C.reminders(maint, t, currentOdo(), S.remindDays, S.remindKm).filter(x => x.status !== 'ok'), over = due.filter(x => x.status === 'overdue').length;
  const svAll = C.savingsTotals(savings), svMonth = C.savingsTotals(inR(savings, C.monthRange(t.slice(0, 7))));
  const stale = sessions.length && (!S.lastBackup || (Date.now() - new Date(S.lastBackup)) / 864e5 > S.backupRemindDays);
  return `<h1>DriveLedger</h1>
  ${stale ? `<div class="note">${S.lastBackup ? 'Last backup was more than ' + S.backupRemindDays + ' days ago.' : 'You have not made a backup yet.'} <a href="#" data-act="nav" data-v="settings" style="color:inherit;font-weight:700">Back up now</a></div>` : ''}
  ${due.length ? `<div class="note">${due.length} maintenance reminder${due.length > 1 ? 's' : ''}${over ? `, ${over} overdue` : ''}. <a href="#" data-act="gomaint" style="color:inherit;font-weight:700">View</a></div>` : ''}
  ${filterBar()}
  ${sessions.length ? '' : `<div class="empty">No sessions yet. Log your first GrabCar session, or load sample data in Settings to explore.</div>`}
  <div class="hero"><span>Estimated net profit</span><div class="big">${C.fmtRM(profit)}</div>
    <div class="row"><span>Gross ${C.fmtRM(m.gross)}</span><span>Margin ${margin == null ? '–' : C.fmtNum(margin) + '%'}</span><span>Today ${C.fmtRM(td.gross)}</span></div></div>
  <div class="quick"><button class="btn" data-act="add">Session</button><button class="btn alt" data-act="addfuel">Refuel</button><button class="btn alt" data-act="addtrip">Other trip</button><button class="btn alt" data-act="addmaint">Maintenance</button></div>
  <div class="grid">
    ${tile('Net before vehicle costs', C.fmtRM(netBefore))}${tile('Completed trips', m.trips)}
    ${tile('Online hours', C.fmtNum(m.hours))}${tile('GrabCar km', C.fmtNum(m.km))}
    ${tile('Total vehicle km', C.fmtNum(mc.total))}${tile('GrabCar share of km', mc.total > 0 ? C.fmtNum(mc.grabcar / mc.total * 100) + '%' : '–')}
    ${tile('Gross per km', perKm(m.grossPerKm))}${tile('Gross per hour', perHr(m.grossPerHr))}
    ${tile('Profit per km', perKm(m.km > 0 ? profit / m.km : null))}${tile('Net cash flow (actual)', C.fmtRM(flow.net))}
    ${tile('Fuel bought (actual)', C.fmtRM(bought))}${tile('Fuel for GrabCar (est.)', C.fmtRM(m.fuel))}
    ${tile('Maintenance paid (actual)', C.fmtRM(mt.wear))}${tile('Maintenance reserve', C.fmtRM(m.reserve))}
    ${tile('Available savings', C.fmtRM(svAll.available))}${tile('Savings target (this month)', S.savingsTargetSen > 0 ? C.fmtNum(svMonth.available / S.savingsTargetSen * 100, 0) + '%' : '–', `${C.fmtRM(svMonth.available)} of ${C.fmtRM(S.savingsTargetSen)}`)}
  </div>
  <p class="mut" style="margin-top:14px">Estimated profit subtracts estimated GrabCar fuel (${fuelBasis()}) and the maintenance reserve, plus wallet cashback and deductions. Actual fuel and maintenance paid are shown for reference and are never deducted a second time. Open Reports for the profit views, budget and savings.</p>`;
}

function vTrips() {
  const r = range(), cf = cfg(), all_ = C.usageRecords(sessions, trips);
  const recs = all_.filter(x => x.date >= r[0] && x.date <= r[1]).sort((a, b) => b.date.localeCompare(a.date) || b.odoStart - a.odoStart);
  const mc = C.mileageByCategory(recs), iss = C.mileageIssues(all_);
  const bars = Object.entries(C.PURPOSES).filter(([k]) => mc[k] > 0).map(([k, l]) => { const p = mc[k] / mc.total * 100; return `<div class="bar"><span>${l}</span><span>${C.fmtNum(mc[k])} km, ${C.fmtNum(p, 0)}%</span><i style="width:${p}%"></i></div>`; }).join('');
  const row = x => { const ses = x.kind === 'session' ? sessions.find(s => s.id === x.id) : null, c = ses ? C.sessionCalc(ses, cf) : null;
    return `<button class="item" data-act="editrec" data-kind="${x.kind}" data-id="${x.id}">
    <span><b>${C.fmtDate(x.date)}</b>${x.sample ? '<span class="tag">SAMPLE</span>' : ''}<br><span class="mut">${C.PURPOSES[x.purpose]}${x.driver === 'partner' ? ' (partner)' : ''}: ${esc(x.label)}</span></span>
    <span class="r"><b>${C.fmtNum(x.km)} km</b>${c ? `<span class="sub ${c.profit < 0 ? 'neg' : ''}">${C.fmtRM(c.gross)} gross, ${C.fmtRM(c.profit)} profit</span>` : `<span class="sub">${x.odoStart}–${x.odoEnd}</span>`}</span></button>`; };
  const gapTxt = iss.gaps.slice(-5).reverse().map(g => `<li>${C.fmtNum(g.km)} km unrecorded between odometer ${g.from} and ${g.to} (${C.fmtDate(g.after.date)} to ${C.fmtDate(g.before.date)})</li>`).join('');
  const ovTxt = iss.overlaps.slice(-5).reverse().map(([a, b]) => `<li>${C.fmtDate(a.date)} ${C.PURPOSES[a.purpose]} (${a.odoStart}–${a.odoEnd}) overlaps ${C.fmtDate(b.date)} ${C.PURPOSES[b.purpose]} (${b.odoStart}–${b.odoEnd})</li>`).join('');
  return `<h1>Vehicle usage</h1>${filterBar()}
  <div class="quick" style="grid-template-columns:1fr 1fr;margin:0 0 10px"><button class="btn" data-act="add">GrabCar session</button><button class="btn alt" data-act="addtrip">Other trip</button></div>
  ${iss.gaps.length || iss.overlaps.length ? `<div class="note"><b>Mileage check (all records)</b>${ovTxt ? `<br>Overlapping ranges:<ul style="margin:4px 0;padding-left:18px">${ovTxt}</ul>` : ''}${gapTxt ? `<br>Unrecorded mileage:<ul style="margin:4px 0;padding-left:18px">${gapTxt}</ul>` : ''}</div>` : ''}
  <h2>Mileage by purpose, ${C.fmtNum(mc.total)} km</h2>${bars || '<p class="mut">Nothing recorded in this period.</p>'}
  <h2>Records</h2>${recs.length ? `<div class="list">${recs.map(row).join('')}</div>` : '<div class="empty">No records in this period. Log a GrabCar session or another trip.</div>'}`;
}

function vFuel() {
  const r = range(), rate = C.fuelRate(fuelLogs), measured = rate.measured && S.useMeasured, cf = cfg();
  const logs = inR(fuelLogs, r).sort((a, b) => b.odo - a.odo), st = C.fuelStats(logs);
  const mc = C.mileageByCategory(C.usageRecords(inR(sessions, r), inR(trips, r)));
  const kmL = measured ? rate.kmPerL : S.kmPerL, senKm = C.fuelSenPerKm(cf), other = mc.total - mc.grabcar;
  const pend = C.fuelIntervals(fuelLogs);
  const basis = rate.measured ? (measured ? `Measured from the last ${rate.n} full-tank interval${rate.n > 1 ? 's' : ''} (${C.fmtNum(rate.km, 0)} km).` : `A measured ${C.fmtNum(rate.kmPerL)} km/L is available, but Settings use your manual values.`)
    : `Estimated from Settings (${C.fmtNum(S.kmPerL)} km/L, ${C.fmtRM(S.fuelSenPerL)}/L). Log two full-tank refills to measure it.`;
  const months = C.fuelByMonth(fuelLogs).slice(0, 6).map(([m, a]) => `<div class="item" style="min-height:44px"><span>${m.split('-').reverse().join('/')}</span><b>${C.fmtRM(a)}</b></div>`).join('');
  const row = f => `<button class="item" data-act="editfuel" data-id="${f.id}"><span><b>${C.fmtDate(f.date)}</b>${f.sample ? '<span class="tag">SAMPLE</span>' : ''}<br><span class="mut">${esc(f.station || 'Fuel')}, ${C.fmtNum(f.litres, 2)} L, ${f.fullTank ? 'full tank' : 'partial'}</span></span><span class="r"><b>${C.fmtRM(f.amount)}</b><span class="sub">odo ${f.odo}</span></span></button>`;
  return `<h1>Fuel</h1>${filterBar()}
  <button class="btn" style="margin:0 0 12px" data-act="addfuel">Log refuel</button>
  <div class="grid">${tile(measured ? 'Efficiency (measured)' : 'Efficiency (estimated)', C.fmtNum(kmL) + ' km/L')}${tile('Consumption', C.fmtNum(100 / kmL) + ' L/100 km')}
  ${tile('Fuel cost per km', perKm(senKm))}${tile('Refuels in period', st.n)}</div>
  <p class="mut">${basis}${pend.pendingLitres > 0 ? ` ${C.fmtNum(pend.pendingLitres, 1)} L bought since the last full tank will count once you log the next full-tank refill.` : ''}</p>
  <h2>Purchased and consumed</h2>
  <div class="grid">${tile('Fuel purchased', C.fmtRM(st.amount))}${tile('Litres purchased', C.fmtNum(st.litres))}
  ${tile('Fuel consumed (est.)', C.fmtRM(Math.round(mc.total * senKm)))}${tile('Litres consumed (est.)', C.fmtNum(mc.total / kmL))}
  ${tile('Allocated to GrabCar', C.fmtRM(Math.round(mc.grabcar * senKm)))}${tile('Commute and personal', C.fmtRM(Math.round(other * senKm)))}
  ${tile('Avg days between refuels', C.fmtNum(st.avgDays))}${tile('Avg km between refuels', C.fmtNum(st.avgKm, 0))}</div>
  <p class="mut">Purchased is cash spent at the pump. Consumed is estimated from kilometres driven, so the two differ until the tank is topped up. Allocation uses each category's share of kilometres.</p>
  ${months ? `<h2>Monthly spend</h2><div class="list">${months}</div>` : ''}
  <h2>Refuels</h2>${logs.length ? `<div class="list">${logs.map(row).join('')}</div>` : '<div class="empty">No refuels in this period. Tap “Log refuel” after your next fill-up.</div>'}`;
}

function vSet() {
  const sel = (v, o) => o.map(([k, l]) => `<option value="${k}" ${String(v) === String(k) ? 'selected' : ''}>${l}</option>`).join('');
  const hasSample = [...sessions, ...trips, ...fuelLogs, ...maint, ...wallet, ...savings].some(s => s.sample), hasData = sessions.length || trips.length || fuelLogs.length || maint.length || wallet.length || savings.length;
  return `<h1>Settings</h1>
  <form id="setf"><label>Maintenance reserve (RM per km)<input name="reserve" inputmode="decimal" value="${S.reserveSenPerKm / 100}"></label>
  <label>Fuel efficiency (km per L)<input name="kmPerL" inputmode="decimal" value="${S.kmPerL}"></label>
  <label>Petrol price (RM per L)<input name="price" inputmode="decimal" value="${S.fuelSenPerL / 100}"></label>
  <label>Fuel cost basis<select name="fb">${sel(S.useMeasured ? 1 : 0, [[1, 'Measured when available'], [0, 'Always manual']])}</select></label>
  <label>Insurance and road tax in GrabCar cash flow<select name="af">${sel(S.allocateFixed ? 1 : 0, [[0, 'Not charged to GrabCar'], [1, 'Charge GrabCar km share']])}</select></label>
  <label>Remind me within (days)<input name="rd" inputmode="numeric" value="${S.remindDays}"></label><label>Remind me within (km)<input name="rk" inputmode="numeric" value="${S.remindKm}"></label>
  <h2 class="full" style="margin:10px 0 0">Personal finance</h2><label>Net employment salary (RM per month)<input name="sal" inputmode="decimal" value="${S.salarySen / 100}"></label>
  <label>Monthly savings target (RM)<input name="tgt" inputmode="decimal" value="${S.savingsTargetSen / 100}"></label>
  <label>GrabCar income in budget<select name="gm">${sel(S.grabMode, [['actual', 'Actual net profit of the month'], ['plan', 'Planned amount below']])}</select></label><label>Planned GrabCar net (RM per month)<input name="gp" inputmode="decimal" value="${S.grabPlanSen / 100}"></label>
  <label>Cash float for change (RM, 0 = off)<input name="fl" inputmode="decimal" value="${S.floatSen / 100}"></label>
  <label>Week starts on<select name="ws">${sel(S.weekStart, [[1, 'Monday'], [0, 'Sunday']])}</select></label>
  <label>Appearance<select name="theme">${sel(S.theme, [['auto', 'Match iPhone'], ['light', 'Light'], ['dark', 'Dark']])}</select></label>
  <label>Backup reminder (days)<input name="remind" inputmode="numeric" value="${S.backupRemindDays}"></label>
  <button class="btn full" type="submit" data-act="saveset">Save settings</button></form>
  <h2>Backup and restore</h2>
  <p class="mut">Last backup: ${S.lastBackup ? new Date(S.lastBackup).toLocaleString('en-MY', { timeZone: 'Asia/Kuala_Lumpur' }) : 'never'}. Data lives only on this device. Safari can clear it if you delete website data or reset the phone, so keep backups.</p>
  <button class="btn" data-act="export">Export JSON backup</button><button class="btn alt" data-act="import">Restore from JSON backup</button>
  <p class="mut" id="pstat"></p><button class="btn alt" data-act="persist">Request persistent storage</button>
  <h2>Export CSV</h2><p class="mut">One file per module, for Excel, Python, SQL or Power BI. Money is in RM. Filtered report exports are on Reports, Charts.</p>
  <div class="quick" style="grid-template-columns:1fr 1fr">${[['sessions', 'Sessions'], ['trips', 'Other trips'], ['fuel', 'Fuel'], ['maintenance', 'Maintenance'], ['wallet', 'Wallet'], ['savings', 'Savings'], ['commitments', 'Budget items'], ['categories', 'Budget categories']].map(([k, l]) => `<button class="btn alt" data-act="csv" data-d="${k}">${l}</button>`).join('')}</div>
  <h2>Sample data</h2>
  <button class="btn alt" data-act="sample" ${hasData ? 'disabled style="opacity:.5"' : ''}>Load sample data</button>
  ${hasSample ? '<button class="btn alt" data-act="rmsample">Remove all sample data</button>' : ''}
  <p class="mut">${hasData && !hasSample ? 'Sample data can only be loaded when there are no records.' : 'Sample records are tagged SAMPLE and can be removed in one tap.'}</p>
  <h2>Danger zone</h2><button class="btn danger" data-act="reset">Erase all data on this device</button>
  <p class="mut">DriveLedger schema v${DB_VERSION}. Nothing is ever sent off this device.</p>`;
}

/* ---------- session form ---------- */
const sen = v => v ? v / 100 : '';
const lastOdo = () => C.usageRecords(sessions, trips).reduce((m, s) => Math.max(m, s.odoEnd || 0), 0) || '';
const lastOdoAll = () => Math.max(Number(lastOdo()) || 0, ...fuelLogs.map(f => f.odo || 0)) || '';
function openForm(s) {
  const isNew = !s; s = s || { date: C.klToday(), odoStart: lastOdo(), feeIncluded: true }; formFloat = s.floatUsed ?? S.floatSen;
  const f = (n, l, v, mode = 'decimal', type = 'text', cls = '') => `<label class="${cls}">${l}<input name="${n}" type="${type}" inputmode="${mode}" value="${esc(v ?? '')}"></label>`;
  const el = document.createElement('div'); el.id = 'sheet';
  el.innerHTML = `<div class="in"><h1>${isNew ? 'New session' : 'Edit session'}</h1><form id="sf" novalidate>
    ${f('date', 'Date', s.date, 'text', 'date')}${f('area', 'Area or hotspot', s.area, 'text')}
    ${f('start', 'Start time', s.start, 'text', 'time')}${f('end', 'End time', s.end, 'text', 'time')}
    ${f('odoStart', 'Start odometer (km)', s.odoStart)}${f('odoEnd', 'End odometer (km)', s.odoEnd)}
    ${f('onlineHours', 'Online hours (blank = from times)', s.onlineHours)}${f('trips', 'Completed trips', s.trips, 'numeric')}
    ${f('cashless', 'Wallet net earnings (RM)', sen(s.cashless))}${formFloat > 0 ? f('cashCounted', `Cash counted at end of day (RM, incl. ${C.fmtRM(formFloat)} float)`, sen(s.cashCounted)) : '<span></span>'}${f('cash', 'Cash fares collected (RM)', sen(s.cash), 'decimal', 'text', 'full')}
    <p class="mut full" style="margin:0">Wallet net is the day's earnings in your Grab wallet, after commission. Cash is entered separately${formFloat > 0 ? ': count your cash at the end of the day and the app removes your float' : ''}. Cashback for yesterday's jobs is credited today, so enter it on the day it arrives. Enter incentives, tips and cashback only if they are not already inside the wallet figure.</p>
    ${f('incentives', 'Incentives (RM, if not in wallet net)', sen(s.incentives))}${f('tips', 'Tips (RM, if not in wallet net)', sen(s.tips))}${f('cashback', 'Cashback credited today (RM)', sen(s.cashback), 'decimal', 'text', 'full')}
    ${f('fee', 'Extra fee not yet deducted (RM)', sen(s.fee))}<label class="chk" style="align-self:end;min-height:46px"><input type="checkbox" name="feeIncluded" ${s.feeIncluded ? 'checked' : ''}>Earnings already net of fees</label>
    ${f('tolls', 'Unreimbursed tolls (RM)', sen(s.tolls))}${f('parking', 'Parking (RM)', sen(s.parking))}
    ${f('otherExp', 'Other expenses (RM)', sen(s.otherExp), 'decimal', 'text', 'full')}
    <label class="full">Notes<textarea name="notes" rows="2">${esc(s.notes)}</textarea></label>
    <div class="prev full" id="prev"></div><div class="err full" id="err"></div>
    <button class="btn full" type="submit" data-act="savesession" data-id="${s.id || ''}">Save session</button>
    ${isNew ? '' : `<button class="btn danger full" type="button" data-act="delsession" data-id="${s.id}">Delete session</button>`}
    <button class="btn alt full" type="button" data-act="close">Cancel</button></form></div>`;
  document.body.appendChild(el);
  const upd = () => { const c = C.sessionCalc(readForm(), cfg()); $('#prev').innerHTML = `Distance ${C.fmtNum(c.distance)} km · Duration ${c.minutes == null ? '–' : C.fmtNum(c.minutes / 60)} h<br>Gross ${C.fmtRM(c.gross)} · Net before vehicle ${C.fmtRM(c.netBefore)}<br>Fuel est. ${C.fmtRM(c.fuel)} · Reserve ${C.fmtRM(c.reserve)}<br><b>Profit ${C.fmtRM(c.profit)}</b> · ${perKm(c.grossPerKm)} · ${perHr(c.grossPerHr)}`; };
  $('#sf').addEventListener('input', ev => { if (ev.target.name === 'cashCounted') { const f = $('#sf').elements, v = ev.target.value.trim() === '' ? null : C.toSen(ev.target.value) - formFloat; if (v != null) f.cash.value = v >= 0 ? (v / 100).toFixed(2) : ''; } upd(); }); upd();
}
function readForm() {
  const g = n => $('#sf').elements[n];
  return { date: g('date').value, start: g('start').value, end: g('end').value, area: g('area').value.trim(), notes: g('notes').value.trim(),
    odoStart: C.num(g('odoStart').value), odoEnd: C.num(g('odoEnd').value), onlineHours: C.num(g('onlineHours').value), trips: Math.round(C.num(g('trips').value) || 0),
    cashless: C.toSen(g('cashless').value), cash: C.toSen(g('cash').value), incentives: C.toSen(g('incentives').value), tips: C.toSen(g('tips').value),
    fee: C.toSen(g('fee').value), feeIncluded: g('feeIncluded').checked, cashback: C.toSen(g('cashback').value), cashCounted: g('cashCounted') && g('cashCounted').value.trim() !== '' ? C.toSen(g('cashCounted').value) : null, floatUsed: formFloat, tolls: C.toSen(g('tolls').value), parking: C.toSen(g('parking').value), otherExp: C.toSen(g('otherExp').value) };
}
async function saveSession(id) {
  const d = readForm(), err = m => { $('#err').textContent = m; };
  if (!d.date) return err('Enter the session date.');
  if (d.odoStart == null || d.odoEnd == null) return err('Enter both odometer readings.');
  if (d.odoEnd <= d.odoStart) return err('End odometer must be higher than start odometer.');
  if (!!d.start !== !!d.end) return err('Enter both start and end time, or leave both blank.');
  if (d.onlineHours != null && (d.onlineHours < 0 || d.onlineHours > 24)) return err('Online hours must be between 0 and 24.');
  if (d.trips < 0) return err('Trips cannot be negative.');
  if (d.cashCounted != null) { if (d.cashCounted < formFloat) return err('Cash counted is less than your float. Check the amount.'); d.cash = C.floatCash(d.cashCounted, formFloat); }
  const clash = C.odoOverlap(C.usageRecords(sessions, trips), { ...d, id });
  if (clash) return err(`Odometer range overlaps the ${clash.kind} on ${C.fmtDate(clash.date)} (${clash.odoStart}–${clash.odoEnd} km). Correct the readings.`);
  const old = id ? sessions.find(s => s.id === id) : {};
  await put('grab_sessions', { ...old, ...d });
  await load(); $('#sheet').remove(); render(); toast('Session saved');
}

/* ---------- trip and fuel forms ---------- */
const fld = (n, l, v, mode = 'decimal', type = 'text', cls = '') => `<label class="${cls}">${l}<input name="${n}" type="${type}" inputmode="${mode}" value="${esc(v ?? '')}"></label>`;
const selF = (n, l, v, opts, cls = '') => `<label class="${cls}">${l}<select name="${n}">${opts.map(([k, t]) => `<option value="${k}" ${v === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
function sheet(title, inner) { const el = document.createElement('div'); el.id = 'sheet'; el.innerHTML = `<div class="in"><h1>${title}</h1>${inner}</div>`; document.body.appendChild(el); }
const actions = (save, id, del, label) => `<div class="err full" id="err"></div><button class="btn full" type="submit" data-act="${save}" data-id="${id || ''}">${label}</button>${id ? `<button class="btn danger full" type="button" data-act="${del}" data-id="${id}">Delete</button>` : ''}<button class="btn alt full" type="button" data-act="close">Cancel</button>`;

function openTrip(t) {
  t = t || { date: C.klToday(), odoStart: lastOdo(), driver: 'partner', purpose: 'partner_commute' };
  sheet(t.id ? 'Edit trip' : 'New trip', `<form id="tf" novalidate>
    ${fld('date', 'Date', t.date, 'text', 'date')}${selF('driver', 'Driver', t.driver, [['me', 'Me'], ['partner', 'Partner'], ['other', 'Other']])}
    ${selF('purpose', 'Purpose', t.purpose, Object.entries(C.PURPOSES).filter(([k]) => k !== 'grabcar'), 'full')}
    ${fld('odoStart', 'Start odometer (km)', t.odoStart)}${fld('odoEnd', 'End odometer (km)', t.odoEnd)}
    ${fld('description', 'Destination or description', t.description, 'text', 'text', 'full')}
    <label class="full">Notes<textarea name="notes" rows="2">${esc(t.notes)}</textarea></label>${actions('savetrip', t.id, 'deltrip', 'Save trip')}</form>`);
}
async function saveTrip(id) {
  const f = $('#tf').elements, err = m => { $('#err').textContent = m; };
  const d = { date: f.date.value, driver: f.driver.value, purpose: f.purpose.value, odoStart: C.num(f.odoStart.value), odoEnd: C.num(f.odoEnd.value), description: f.description.value.trim(), notes: f.notes.value.trim() };
  if (!d.date) return err('Enter the trip date.');
  if (d.odoStart == null || d.odoEnd == null) return err('Enter both odometer readings.');
  if (d.odoEnd <= d.odoStart) return err('End odometer must be higher than start odometer.');
  const clash = C.odoOverlap(C.usageRecords(sessions, trips), { ...d, id });
  if (clash) return err(`Odometer range overlaps the ${clash.kind} on ${C.fmtDate(clash.date)} (${clash.odoStart}–${clash.odoEnd} km). Correct the readings.`);
  await put('vehicle_trips', { ...(id ? trips.find(x => x.id === id) : {}), ...d });
  await load(); $('#sheet').remove(); render(); toast('Trip saved');
}

function openFuel(x) {
  x = x || { date: C.klToday(), odo: lastOdoAll(), fuelType: 'RON95', fullTank: true, payment: 'cash', paidBy: 'Me' };
  sheet(x.id ? 'Edit refuel' : 'New refuel', `<form id="ff" novalidate>
    ${fld('date', 'Date', x.date, 'text', 'date')}${fld('odo', 'Odometer (km)', x.odo)}
    ${fld('station', 'Petrol station', x.station, 'text', 'text', 'full')}
    ${selF('fuelType', 'Fuel type', x.fuelType, [['RON95', 'RON95'], ['RON97', 'RON97'], ['Diesel', 'Diesel']])}${selF('payment', 'Payment method', x.payment, [['cash', 'Cash'], ['card', 'Card'], ['ewallet', 'E-wallet'], ['other', 'Other']])}
    <p class="mut full" style="margin:0">Fill any two of amount, price and litres. The third is calculated.</p>
    ${fld('amount', 'Total paid (RM)', x.amount ? x.amount / 100 : '')}${fld('price', 'Price per litre (RM)', x.pricePerL ? +(x.pricePerL / 100).toFixed(3) : '')}
    ${fld('litres', 'Litres', x.litres)}<label class="chk" style="align-self:end;min-height:46px"><input type="checkbox" name="fullTank" ${x.fullTank ? 'checked' : ''}>Full tank</label>
    ${fld('paidBy', 'Paid by', x.paidBy, 'text', 'text', 'full')}
    <label class="full">Notes<textarea name="notes" rows="2">${esc(x.notes)}</textarea></label>${actions('savefuel', x.id, 'delfuel', 'Save refuel')}</form>`);
}
async function saveFuel(id) {
  const f = $('#ff').elements, err = m => { $('#err').textContent = m; };
  const date = f.date.value, odo = C.num(f.odo.value);
  let a = C.toSen(f.amount.value), p = (C.num(f.price.value) || 0) * 100, l = C.num(f.litres.value) || 0;
  if (!date) return err('Enter the refuel date.');
  if (!(odo > 0)) return err('Enter the odometer reading.');
  if ((a > 0) + (p > 0) + (l > 0) < 2) return err('Enter at least two of: total paid, price per litre, litres.');
  if (!(l > 0)) l = a / p; else if (!(p > 0)) p = a / l; else if (!(a > 0)) a = Math.round(l * p);
  else if (Math.abs(l * p - a) > Math.max(10, a * 0.02)) return err(`Amount, price and litres do not match (${C.fmtNum(l, 2)} L × ${C.fmtRM(Math.round(p))} = ${C.fmtRM(Math.round(l * p))}). Check the numbers.`);
  if (l > 100) return err('Litres look too high. Check the number.');
  if (fuelLogs.find(o => o.id !== id && o.date === date && o.odo === odo)) return err('A refuel with this date and odometer already exists.');
  await put('fuel_logs', { ...(id ? fuelLogs.find(x => x.id === id) : {}), date, odo, station: f.station.value.trim(), fuelType: f.fuelType.value, payment: f.payment.value,
    amount: Math.round(a), pricePerL: Math.round(p * 10) / 10, litres: Math.round(l * 1000) / 1000, fullTank: f.fullTank.checked, paidBy: f.paidBy.value.trim(), notes: f.notes.value.trim() });
  await load(); $('#sheet').remove(); render(); toast('Refuel saved');
}

/* ---------- reports: profitability, maintenance, wallet ---------- */
const line = (l, v, cls = '') => `<div class="item" style="min-height:44px"><span>${l}</span><b class="${cls}">${v}</b></div>`;
const neg = v => v ? '-' + C.fmtRM(v) : C.fmtRM(0);
function vReports() {
  const tabs = [['profit', 'Profitability'], ['charts', 'Charts'], ['maint', 'Maintenance'], ['wallet', 'Wallet'], ['budget', 'Budget'], ['savings', 'Savings']];
  return `<h1>Reports</h1><div class="chips">${tabs.map(([k, l]) => `<button class="chip ${repTab === k ? 'on' : ''}" data-act="reptab" data-t="${k}">${l}</button>`).join('')}</div>${['budget', 'savings'].includes(repTab) ? monthBar() : filterBar()}` + ({ profit: repProfit, charts: vCharts, maint: repMaint, wallet: repWallet, budget: repBudget, savings: repSavings }[repTab])();
}
function repProfit() {
  const r = range(), cf = cfg(), ss = inR(sessions, r), m = C.summarise(ss, cf), w = inR(wallet, r), adj = C.walletAdjust(w);
  const f = C.cashFlow(ss, inR(trips, r), inR(fuelLogs, r), inR(maint, r), w, S), rr = C.reserveReport(sessions, trips, maint, S), pct = C.fmtNum(f.share * 100, 0);
  const prof = m.profit + adj.net;
  return `<h2>1. Actual cash flow (GrabCar share)</h2><div class="list">
  ${line('Gross earnings', C.fmtRM(f.gross))}${line('Platform fees', neg(f.fees))}${line('Tolls, parking, other', neg(f.direct))}
  ${line(`Fuel paid (${pct}% share)`, neg(f.fuelShare))}${line(`Maintenance paid (${pct}% share)`, neg(f.maintShare))}${S.allocateFixed ? line('Insurance and road tax share', neg(f.fixedShare)) : ''}
  ${line('Wallet cashback', C.fmtRM(f.cashback))}${line('Wallet deductions', neg(f.deduction))}${line('<b>Net cash flow</b>', C.fmtRM(f.net), f.net < 0 ? 'neg' : '')}</div>
  <p class="mut">Fuel and maintenance you actually paid are split by GrabCar's share of kilometres (${pct}%). Not charged to GrabCar: ${C.fmtRM(f.otherPaid)} for commuting, personal and household use${S.allocateFixed ? '' : ', including insurance and road tax'}.</p>
  <h2>2. Estimated operational profit</h2><div class="list">
  ${line('Gross earnings', C.fmtRM(m.gross))}${line('Platform fees, tolls, parking, other', neg(m.feeDeducted + m.direct))}${line('Wallet cashback less deductions', C.fmtRM(adj.net))}
  ${line('<b>Net before vehicle costs</b>', C.fmtRM(m.netBefore + adj.net))}${line(`Estimated fuel (${fuelBasis()})`, neg(m.fuel))}${line('Maintenance reserve', neg(m.reserve))}
  ${line('<b>Sustainable profit</b>', C.fmtRM(prof), prof < 0 ? 'neg' : '')}${line('Margin', m.gross > 0 ? C.fmtNum(prof / m.gross * 100) + '%' : '–')}
  ${line('Profit per km', perKm(m.km > 0 ? prof / m.km : null))}${line('Profit per hour', perHr(m.hours > 0 ? prof / m.hours : null))}</div>
  <p class="mut">This view uses the maintenance reserve, not actual workshop bills, so the same cost is never deducted twice.</p>
  <h2>3. Reserves and liabilities</h2><div class="list">
  ${line('Reserve accrued (this period)', C.fmtRM(m.reserve))}${line('Reserve balance (all time)', C.fmtRM(rr.balance), rr.balance < 0 ? 'neg' : '')}</div>
  <p class="mut">A positive balance means you have set aside more than GrabCar's share of actual repairs. See the Maintenance tab for details and reminders.</p>`;
}
function repMaint() {
  const r = range(), cf = cfg(), logs = inR(maint, r).sort((a, b) => b.date.localeCompare(a.date)), mt = C.maintTotals(logs), rr = C.reserveReport(sessions, trips, maint, S);
  const rem = C.reminders(maint, C.klToday(), currentOdo(), S.remindDays, S.remindKm), res = C.summarise(inR(sessions, r), cf).reserve;
  const remRows = rem.map(x => `<button class="item" data-act="editmaint" data-id="${x.log.id}"><span><b>${C.MAINT[x.cat]}</b><br><span class="mut">${x.why.join(', ')}</span></span><span class="r">${x.status === 'overdue' ? '<b class="neg">Overdue</b>' : x.status === 'soon' ? '<span class="tag">DUE SOON</span>' : '<span class="mut">OK</span>'}</span></button>`).join('');
  const row = x => `<button class="item" data-act="editmaint" data-id="${x.id}"><span><b>${C.fmtDate(x.date)}</b>${x.sample ? '<span class="tag">SAMPLE</span>' : ''}<br><span class="mut">${C.MAINT[x.category]}${x.workshop ? ', ' + esc(x.workshop) : ''}</span></span><span class="r"><b>${C.fmtRM(x.total)}</b><span class="sub">odo ${x.odo}</span></span></button>`;
  return `<button class="btn" style="margin:0 0 4px" data-act="addmaint">Log maintenance</button>
  <h2>Reminders</h2>${remRows ? `<div class="list">${remRows}</div>` : '<p class="mut">No reminders. Add a next service date or mileage when you log maintenance.</p>'}
  <h2>Reserve and actual spend</h2><div class="grid">${tile('Reserve accrued (period)', C.fmtRM(res))}${tile('Maintenance paid (period)', C.fmtRM(mt.wear))}
  ${tile('Reserve balance (all time)', C.fmtRM(rr.balance))}${tile('Insurance and road tax', C.fmtRM(mt.fixed))}</div>
  <p class="mut">Reserve is what profit sets aside per GrabCar km. Maintenance paid is the whole vehicle's wear-and-tear bills (all uses). The balance compares the reserve with GrabCar's ${C.fmtNum(rr.share * 100, 0)}% km share of those bills. Insurance and road tax are fixed costs, tracked separately.</p>
  <h2>Records</h2>${logs.length ? `<div class="list">${logs.map(row).join('')}</div>` : '<div class="empty">No maintenance records in this period.</div>'}`;
}
function repWallet() {
  const r = range(), ss = inR(sessions, r), txs = inR(wallet, r).sort((a, b) => b.date.localeCompare(a.date)), bal = C.walletBalance(sessions, wallet);
  const cash = sumBy(ss, 'cash'), pay = sumBy(ss, 'cashless'), fares = cash + pay, share = v => fares > 0 ? C.fmtNum(v / fares * 100, 0) + '% of fares' : 'no fares yet';
  const weeks = C.walletWeekly(sessions, wallet, S.weekStart).filter(w => C.addDays(w.week, 6) >= r[0] && w.week <= r[1]);
  const co = txs.filter(t => t.type === 'cashout' && t.status !== 'pending'), cashed = sumBy(co, 'amount'), recv = co.reduce((a, t) => a + (t.received ?? t.amount), 0);
  const chk = wallet.filter(t => t.type === 'balance_check').sort((a, b) => b.date.localeCompare(a.date))[0], chkDiff = chk ? chk.amount - C.walletExpected(sessions, wallet, chk.date) : null;
  const legacy = wallet.filter(t => C.LEGACY_W.includes(t.type)).length;
  const wrow = w => `<div class="item"><span><b>Week of ${C.fmtDate(w.week)}</b><br><span class="mut">Cash ${C.fmtRM(w.cash)} (in hand), wallet net ${C.fmtRM(w.grabpay)}</span>
    <span class="sub">Into wallet ${C.fmtRM(w.credits)} (wallet net, incentives, tips, cashback)</span>
    <span class="sub">Out of wallet: deductions ${C.fmtRM(w.deductions)}, cash-outs ${C.fmtRM(w.cashout)}${w.pending ? ', pending ' + C.fmtRM(w.pending) : ''}</span>
    <span class="sub">Expected balance ${C.fmtRM(w.closing)}${w.check ? `, app showed ${C.fmtRM(w.check.actual)}` : ''}</span>
    ${w.feeWarn ? '<span class="sub neg">Session fees and wallet deductions both exist. Check they are not the same charge.</span>' : ''}</span>
    <span class="r">${w.status === 'none' ? '<span class="mut">No balance check</span>' : w.status === 'ok' ? '<b>Matches app</b>' : `<b class="neg">App is ${C.fmtRM(Math.abs(w.diff))} ${w.diff < 0 ? 'lower' : 'higher'}</b>`}</span></div>`;
  const trow = t => `<button class="item" data-act="editwallet" data-id="${t.id}"><span><b>${C.fmtDate(t.date)}</b>${t.sample ? '<span class="tag">SAMPLE</span>' : ''}<br><span class="mut">${C.WTYPES[t.type]}${t.status === 'pending' ? ', pending' : ''}</span></span><span class="r"><b>${C.fmtRM(t.amount)}</b>${t.type === 'cashout' && t.status !== 'pending' && t.received != null && t.received !== t.amount ? `<span class="sub">received ${C.fmtRM(t.received)}</span>` : ''}</span></button>`;
  return `<button class="btn" style="margin:0 0 4px" data-act="addwallet">Add wallet entry</button>
  <h2>How you were paid</h2>
  <div class="grid">${tile('Cash collected', C.fmtRM(cash), 'paid to you, not in wallet')}${tile('Wallet net earnings', C.fmtRM(pay), 'after Grab commission')}
  ${tile('Incentives', C.fmtRM(sumBy(ss, 'incentives')), 'entered separately')}${tile('Tips', C.fmtRM(sumBy(ss, 'tips')), 'entered separately')}${tile('Cashback', C.fmtRM(sumBy(ss, 'cashback')), 'credited the day after the jobs')}${tile('Cash float', C.fmtRM(S.floatSen), 'your own money, not income')}</div>
  <p class="mut">Your end-of-day wallet figure is your net earnings, after Grab's commission. Enter it on each session as wallet net, and enter cash collected separately. Cash never enters the wallet. Because commission is already taken off, do not enter it again here. Cashback arrives the day after the jobs, so enter it on the session of the day it is credited. Your cash float is your own money for giving change and is never counted as income. Cash-outs only move money you already earned.</p>
  <h2>Grab wallet</h2>
  <div class="grid">${tile('Expected balance', C.fmtRM(bal.balance), 'from sessions and entries')}${tile('Pending cash-outs', C.fmtRM(bal.pending))}
  ${tile('Cashed out (period)', C.fmtRM(cashed))}${tile('Cash-out fees (period)', C.fmtRM(cashed - recv))}
  ${chk ? tile('Last balance check', Math.abs(chkDiff) <= 100 ? 'Matches' : C.fmtRM(chkDiff), Math.abs(chkDiff) <= 100 ? C.fmtDate(chk.date) : `app vs expected, ${C.fmtDate(chk.date)}`) : ''}</div>
  <p class="mut">To check your records, add a <b>balance check</b> with the balance shown in the Grab app. A difference means a missing session, deduction or cash-out. Add an <b>opening balance</b> if your wallet already held money when you started.</p>
  <h2>Weekly breakdown</h2>${weeks.length ? `<div class="list">${weeks.map(wrow).join('')}</div>` : '<div class="empty">No weeks in this period.</div>'}
  <h2>Wallet entries</h2>${txs.length ? `<div class="list">${txs.map(trow).join('')}</div>` : '<div class="empty">No wallet entries in this period.</div>'}
  ${legacy ? `<p class="mut">${legacy} older earning, incentive or cash-fare entries are no longer used, because those amounts now come from your sessions. You can delete them.</p>` : ''}`;
}

function openMaint(x) {
  x = x || { date: C.klToday(), odo: lastOdoAll(), category: 'service' };
  sheet(x.id ? 'Edit maintenance' : 'New maintenance', `<form id="mf" novalidate>
    ${fld('date', 'Date', x.date, 'text', 'date')}${fld('odo', 'Odometer (km)', x.odo)}
    ${selF('category', 'Category', x.category, Object.entries(C.MAINT), 'full')}
    ${fld('workshop', 'Workshop or provider', x.workshop, 'text', 'text', 'full')}${fld('description', 'Description', x.description, 'text', 'text', 'full')}
    ${fld('parts', 'Parts cost (RM)', sen(x.parts))}${fld('labour', 'Labour cost (RM)', sen(x.labour))}
    ${fld('total', 'Total cost (RM). Blank = parts + labour', sen(x.total), 'decimal', 'text', 'full')}
    ${fld('nextOdo', 'Next service at (km)', x.nextOdo)}${fld('nextDate', 'Next service date', x.nextDate, 'text', 'date')}
    <label class="full">Notes<textarea name="notes" rows="2">${esc(x.notes)}</textarea></label>${actions('savemaint', x.id, 'delmaint', 'Save record')}</form>`);
}
async function saveMaint(id) {
  const f = $('#mf').elements, err = m => { $('#err').textContent = m; };
  const d = { date: f.date.value, odo: C.num(f.odo.value), category: f.category.value, workshop: f.workshop.value.trim(), description: f.description.value.trim(),
    parts: C.toSen(f.parts.value), labour: C.toSen(f.labour.value), total: C.toSen(f.total.value), nextOdo: C.num(f.nextOdo.value), nextDate: f.nextDate.value || null, notes: f.notes.value.trim() };
  if (!d.date) return err('Enter the date.');
  if (!(d.odo > 0)) return err('Enter the odometer reading.');
  if (!d.total) d.total = d.parts + d.labour;
  else if (d.parts + d.labour > 0 && Math.abs(d.total - d.parts - d.labour) > 5) return err('Total does not equal parts plus labour. Fix one, or leave total blank.');
  if (!(d.total > 0)) return err('Enter parts, labour or a total cost.');
  if (d.nextOdo != null && d.nextOdo <= d.odo) return err('Next service mileage must be higher than the current odometer.');
  if (d.nextDate && d.nextDate < d.date) return err('Next service date must be after the service date.');
  if (maint.find(o => o.id !== id && o.date === d.date && o.odo === d.odo && o.category === d.category && o.total === d.total)) return err('This looks like a duplicate of an existing record.');
  await put('maintenance_logs', { ...(id ? maint.find(x => x.id === id) : {}), ...d });
  await load(); $('#sheet').remove(); render(); toast('Maintenance saved');
}
const WHINT = { cashout: 'Cash-out to bank (transfer, not income)', deduction: 'Other charge not already in your daily net (reduces profit)', opening: 'Opening wallet balance', balance_check: 'Balance check (what the Grab app shows)' };
function openWallet(x) {
  x = x || { date: C.klToday(), type: 'cashout', status: 'completed' };
  const opts = Object.entries(WHINT); if (!WHINT[x.type]) opts.push([x.type, C.WTYPES[x.type]]);
  sheet(x.id ? 'Edit wallet entry' : 'New wallet entry', `<form id="wf" novalidate>
    ${fld('date', 'Date', x.date, 'text', 'date')}${selF('status', 'Status', x.status, [['completed', 'Completed'], ['pending', 'Pending (cash-out only)']])}
    ${selF('type', 'Type', x.type, opts, 'full')}
    ${fld('amount', 'Amount (RM)', x.id || x.amount ? sen(x.amount) || (x.amount === 0 ? '0' : '') : '')}${fld('received', 'Amount received (cash-outs)', sen(x.received))}
    <p class="mut full" style="margin:0">Your sessions already add your wallet net to the wallet. Only enter what changes it outside sessions.</p>
    <label class="full">Notes<textarea name="notes" rows="2">${esc(x.notes)}</textarea></label>${actions('savewallet', x.id, 'delwallet', 'Save entry')}</form>`);
}
async function saveWallet(id) {
  const f = $('#wf').elements, err = m => { $('#err').textContent = m; };
  const d = { date: f.date.value, type: f.type.value, status: f.status.value, amount: C.toSen(f.amount.value), received: C.toSen(f.received.value) || null, notes: f.notes.value.trim() };
  if (!d.date) return err('Enter the date.');
  if (d.type === 'balance_check' ? f.amount.value.trim() === '' : !(d.amount > 0)) return err(d.type === 'balance_check' ? 'Enter the balance shown in the Grab app.' : 'Enter an amount above zero.');
  if (d.type === 'cashout') { if (d.status === 'pending') d.received = null; else if (d.received == null) d.received = d.amount; if (d.received > d.amount) return err('Amount received cannot exceed the cash-out amount.'); }
  else { d.received = null; d.status = 'completed'; }
  if (wallet.find(o => o.id !== id && o.date === d.date && o.type === d.type && o.amount === d.amount && o.status === d.status)) return err('This looks like a duplicate of an existing entry.');
  await put('wallet_transactions', { ...(id ? wallet.find(x => x.id === id) : {}), ...d });
  await load(); $('#sheet').remove(); render(); toast('Wallet entry saved');
}

/* ---------- personal finance: budget and savings ---------- */
async function seedFinance() {
  if (!(await all('financial_commitments')).length) {
    const base = [['Credit card', 90000], ['ASBF', 24600], ['SPayLater', 18400]];
    for (const sc of ['current', 'future']) for (const [name, amount] of [...base, sc === 'current' ? ['Rental', 70000] : ['Housing instalment', 170000]])
      await put('financial_commitments', { name, amount, scenario: sc, bucket: 'essential', active: true, notes: 'Initial reference value. Edit as needed.' });
  }
  if (!(await all('budget_categories')).length)
    for (const [i, [name, percent, kind]] of [['Essential expenses', 50, 'essential'], ['Long-term savings and investments', 15, 'longterm'], ['Short-term savings', 5, 'shortterm'], ['Discretionary spending', 30, 'discretionary']].entries()) await put('budget_categories', { name, percent, kind, order: i });
}
const monthLabel = ym => new Date(ym + '-01T00:00:00Z').toLocaleDateString('en-MY', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const monthBar = () => `<div class="mnav"><button class="chip" data-act="mprev">‹</button><b>${monthLabel(finMonth)}</b><button class="chip" data-act="mnext">›</button></div>`;
function monthIncome(ym) {
  const r = C.monthRange(ym), actual = C.summarise(inR(sessions, r), cfg()).profit + C.walletAdjust(inR(wallet, r)).net, grab = S.grabMode === 'plan' ? S.grabPlanSen : actual;
  return { salary: S.salarySen, grab, total: S.salarySen + grab };
}
function repBudget() {
  const inc = monthIncome(finMonth), ct = C.commitTotals(commits, S.scenario), sv = C.savingsTotals(inR(savings, C.monthRange(finMonth)));
  const cards = C.budgetCards(cats, commits, S.scenario, inc.total, sv), pctTotal = cats.reduce((a, c) => a + (c.percent || 0), 0);
  const days = new Set(sessions.map(x => x.date)).size, avg = days ? C.summarise(sessions, cfg()).profit / days : 0;
  const sm = C.scenarioSummary(inc.salary, inc.total, ct, S.savingsTargetSen, avg);
  const cur = C.commitTotals(commits, 'current'), fut = C.commitTotals(commits, 'future');
  const a = C.scenarioSummary(inc.salary, inc.total, cur, S.savingsTargetSen, avg), b = C.scenarioSummary(inc.salary, inc.total, fut, S.savingsTargetSen, avg);
  const item = c => `<div class="irow"><button class="main" data-act="editcommit" data-id="${c.id}"><span>${esc(c.name)}${c.active === false ? '<span class="tag">PAUSED</span>' : ''}</span><b>${C.fmtRM(c.amount)}</b></button><button class="x" data-act="rmitem" data-id="${c.id}" aria-label="Remove ${esc(c.name)}">✕</button></div>`;
  const card = k => { const sav = k.actual != null, left = k.target - (sav ? k.actual : k.planned);
    const status = sav ? (left > 0 ? `<b>${C.fmtRM(left)} to go</b>` : '<b>Target met</b>') : left >= 0 ? `<b>${C.fmtRM(left)} left</b>` : `<b class="neg">${C.fmtRM(-left)} over</b>`;
    return `<div class="list" style="margin-bottom:12px"><button class="item" data-act="editcat" data-id="${k.cat.id}"><span><b>${esc(k.cat.name)}</b><br><span class="mut">${C.fmtNum(k.cat.percent, 0)}% = ${C.fmtRM(k.target)}</span>
      ${k.planned ? `<span class="sub">Planned items ${C.fmtRM(k.planned)}</span>` : ''}${sav ? `<span class="sub">Saved this month ${C.fmtRM(k.actual)}</span>` : ''}</span><span class="r">${status}</span></button>
      ${k.items.map(item).join('')}<button class="item add" data-act="additem" data-cat="${k.cat.id}">+ Add item</button></div>`; };
  return `<div class="chips">${[['current', 'Current'], ['future', 'Future']].map(([k, l]) => `<button class="chip ${S.scenario === k ? 'on' : ''}" data-act="scen" data-s="${k}">${l} scenario</button>`).join('')}</div>
  <div class="grid">${tile('Salary', C.fmtRM(inc.salary))}${tile(S.grabMode === 'plan' ? 'GrabCar net (planned)' : 'GrabCar net (actual)', C.fmtRM(inc.grab))}</div>
  <h2>Budget, total income ${C.fmtRM(inc.total)}</h2>${pctTotal !== 100 ? `<div class="note">Category percentages add up to ${C.fmtNum(pctTotal, 0)}%, not 100%. Tap a category to adjust.</div>` : ''}
  ${cards.length ? cards.map(card).join('') : '<div class="empty">No categories yet.</div>'}
  <button class="btn alt" data-act="addcat">+ Add category</button>
  <p class="mut">Items belong to the scenario you have selected. Tap an item to edit it, or ✕ to remove it. Tap a category name to rename it, change its percent or remove it.</p>
  <h2>${S.scenario === 'future' ? 'Future' : 'Current'} scenario</h2><div class="list">
  ${line('Total items', C.fmtRM(ct.total))}${line('Free after items', C.fmtRM(sm.free), sm.free < 0 ? 'neg' : '')}${line('Monthly savings target', C.fmtRM(S.savingsTargetSen))}
  ${line('Savings shortfall', sm.gap ? C.fmtRM(sm.gap) : 'None', sm.gap ? 'neg' : '')}${line('GrabCar net needed for target', C.fmtRM(sm.needed))}</div>
  <p class="mut">${sm.needed > 0 && sm.days ? `At your average of ${C.fmtRM(Math.round(avg))} profit per driving day, that is about ${sm.days} driving days a month. ` : ''}Free cash counts only the items listed here. Add groceries, utilities and other regular costs for a realistic picture.</p>
  <h2>Compare scenarios</h2><div class="list">
  <div class="item" style="min-height:44px"><span>Total items</span><span class="r"><b>${C.fmtRM(cur.total)} → ${C.fmtRM(fut.total)}</b></span></div>
  <div class="item" style="min-height:44px"><span>Free after items</span><span class="r"><b>${C.fmtRM(a.free)} → ${C.fmtRM(b.free)}</b></span></div>
  <div class="item" style="min-height:44px"><span>GrabCar needed for target</span><span class="r"><b>${C.fmtRM(a.needed)} → ${C.fmtRM(b.needed)}</b></span></div></div>
  <p class="mut">Housing cashback is never counted as income or savings. Record it in Savings so it stays visible but excluded.</p>`;
}
function repSavings() {
  const r = C.monthRange(finMonth), mo = inR(savings, r), sm = C.savingsTotals(mo), all_ = C.savingsTotals(savings), tgt = S.savingsTargetSen, p = tgt > 0 ? sm.available / tgt * 100 : null;
  const row = x => `<button class="item" data-act="editsaving" data-id="${x.id}"><span><b>${C.fmtDate(x.date)}</b>${x.sample ? '<span class="tag">SAMPLE</span>' : ''}<br><span class="mut">${C.STYPES[x.type]}${x.notes ? ', ' + esc(x.notes) : ''}</span></span><span class="r"><b class="${x.type === 'withdrawal' ? 'neg' : ''}">${x.type === 'withdrawal' ? '-' : ''}${C.fmtRM(x.amount)}</b></span></button>`;
  return `<button class="btn" style="margin:0 0 6px" data-act="addsaving">Add savings transaction</button>
  <div class="grid">${tile('Available savings', C.fmtRM(all_.available), 'all time')}${tile('Saved this month', C.fmtRM(sm.available))}
  ${tile('Monthly target', C.fmtRM(tgt))}${tile('Progress', p == null ? '–' : C.fmtNum(p, 0) + '%')}
  ${tile('Emergency fund', C.fmtRM(all_.emergency), 'all time')}${tile('Housing cashback', C.fmtRM(all_.cashbackExcluded), 'excluded from savings')}</div>
  ${p == null ? '' : `<div class="bar" style="margin-top:12px"><span>${C.fmtRM(sm.available)} of ${C.fmtRM(tgt)}</span><span>${C.fmtNum(p, 0)}%</span><i style="width:${Math.min(100, Math.max(0, p))}%"></i></div>`}
  <p class="mut">Savings are what you actually set aside: long-term, short-term and emergency contributions less withdrawals. Housing cashback is recorded but never counted as income or savings.</p>
  <h2>Transactions</h2>${mo.length ? `<div class="list">${mo.sort((a, b) => b.date.localeCompare(a.date)).map(row).join('')}</div>` : '<div class="empty">No savings transactions this month.</div>'}`;
}
function openCommit(x, catId) {
  x = x || { scenario: S.scenario, active: true, catId };
  sheet(x.id ? 'Edit item' : 'New item', `<form id="cf2" novalidate>
    ${fld('name', 'Item name', x.name, 'text', 'text', 'full')}${fld('amount', 'Monthly amount (RM)', sen(x.amount))}${selF('scenario', 'Scenario', x.scenario, [['current', 'Current'], ['future', 'Future']])}
    ${selF('catId', 'Category', C.catOf(x, cats)?.id, cats.map(c => [c.id, c.name]), 'full')}
    <label class="chk full"><input type="checkbox" name="active" ${x.active !== false ? 'checked' : ''}>Active (untick to pause)</label>
    <label class="full">Notes<textarea name="notes" rows="2">${esc(x.notes)}</textarea></label>${actions('savecommit', x.id, 'delcommit', 'Save item')}</form>`);
}
async function saveCommit(id) {
  const f = $('#cf2').elements, err = m => { $('#err').textContent = m; }, cat = cats.find(c => c.id === f.catId.value);
  const d = { name: f.name.value.trim(), amount: C.toSen(f.amount.value), scenario: f.scenario.value, catId: cat?.id, bucket: cat?.kind, active: f.active.checked, notes: f.notes.value.trim() };
  if (!cat) return err('Choose a category.');
  if (!d.name) return err('Enter a name.');
  if (!(d.amount > 0)) return err('Enter a monthly amount above zero.');
  if (commits.find(o => o.id !== id && o.scenario === d.scenario && o.name.toLowerCase() === d.name.toLowerCase())) return err('This scenario already has an item with that name.');
  await put('financial_commitments', { ...(id ? commits.find(x => x.id === id) : {}), ...d });
  await load(); $('#sheet').remove(); render(); toast('Item saved');
}
function openCat(x) {
  x = x || { kind: 'essential' };
  sheet(x.id ? 'Edit category' : 'New category', `<form id="cgf" novalidate>
    ${fld('name', 'Name', x.name, 'text', 'text', 'full')}${fld('percent', 'Percent of income', x.percent)}${selF('kind', 'Type', x.kind, Object.entries(C.KINDS))}
    <p class="mut full" style="margin:0">Type decides how your savings are matched. Percentages across all categories should total 100.</p>${actions('savecat', x.id, 'delcat', 'Save category')}</form>`);
}
async function saveCat(id) {
  const f = $('#cgf').elements, err = m => { $('#err').textContent = m; };
  const d = { name: f.name.value.trim(), percent: C.num(f.percent.value), kind: f.kind.value };
  if (!d.name) return err('Enter a name.');
  if (d.percent == null || d.percent < 0 || d.percent > 100) return err('Enter a percent from 0 to 100.');
  if (cats.find(o => o.id !== id && o.name.toLowerCase() === d.name.toLowerCase())) return err('A category with that name already exists.');
  await put('budget_categories', { ...(id ? cats.find(x => x.id === id) : { order: cats.length }), ...d });
  await load(); $('#sheet').remove(); render(); toast('Category saved');
}

function openSaving(x) {
  x = x || { date: C.klToday(), type: 'longterm' };
  sheet(x.id ? 'Edit savings transaction' : 'New savings transaction', `<form id="sf2" novalidate>
    ${fld('date', 'Date', x.date, 'text', 'date')}${fld('amount', 'Amount (RM)', sen(x.amount))}
    ${selF('type', 'Type', x.type, Object.entries(C.STYPES), 'full')}
    ${fld('notes', 'Notes', x.notes, 'text', 'text', 'full')}${actions('savesaving', x.id, 'delsaving', 'Save transaction')}</form>`);
}
async function saveSaving(id) {
  const f = $('#sf2').elements, err = m => { $('#err').textContent = m; };
  const d = { date: f.date.value, type: f.type.value, amount: C.toSen(f.amount.value), notes: f.notes.value.trim() };
  if (!d.date) return err('Enter the date.');
  if (!(d.amount > 0)) return err('Enter an amount above zero.');
  if (d.type === 'withdrawal' && d.amount > C.savingsTotals(savings.filter(o => o.id !== id)).available) return err('Withdrawal is more than your available savings.');
  if (savings.find(o => o.id !== id && o.date === d.date && o.type === d.type && o.amount === d.amount)) return err('This looks like a duplicate of an existing transaction.');
  await put('savings_transactions', { ...(id ? savings.find(x => x.id === id) : {}), ...d });
  await load(); $('#sheet').remove(); render(); toast('Savings saved');
}

/* ---------- charts and report export ---------- */
const rmS = v => { if (v == null) return ''; const r = v / 100, a = Math.abs(r); return (r < 0 ? '-' : '') + 'RM' + (a >= 1000 ? (a / 1000).toFixed(1) + 'k' : a >= 10 ? a.toFixed(0) : a.toFixed(2)); };
const rmF = v => v == null ? '–' : C.fmtRM(Math.round(v));
const plabel = (k, g) => g === 'month' ? new Date(k + '-01T00:00:00Z').toLocaleDateString('en-MY', { month: 'short', year: '2-digit', timeZone: 'UTC' }) : k.slice(8) + '/' + k.slice(5, 7);
const METRICS = { gross: ['Gross', 'gross'], profit: ['Net profit', 'profit'], grossPerHr: ['Per hour', 'grossPerHr'], grossPerKm: ['Per km', 'grossPerKm'], profitPerKm: ['Profit per km', 'profitPerKm'] };
function reportData() {
  const r = range(), cf = cfg(); let ss = inR(sessions, r); if (chart.area) ss = ss.filter(x => (x.area || '') === chart.area);
  return { r, cf, ss, series: C.periodSeries(ss, chart.area ? [] : inR(wallet, r), cf, chart.gran, S.weekStart) };
}
function vCharts() {
  const { r, cf, ss, series } = reportData(), recent = series.slice(-30), labels = recent.map(p => plabel(p.key, chart.gran));
  const areas = [...new Set(sessions.map(x => x.area || '').filter(Boolean))].sort(), m = C.summarise(ss, cf);
  const chip = (act, key, val, label, on) => `<button class="chip ${on ? 'on' : ''}" data-act="${act}" data-${key}="${val}">${label}</button>`;
  const mk = METRICS[chart.metric], isMoney = true;
  const recs = C.usageRecords(inR(sessions, r), inR(trips, r)).filter(x => !chart.purpose || x.purpose === chart.purpose), mc = C.mileageByCategory(recs);
  const fi = C.fuelIntervals(fuelLogs).intervals.filter(x => x.date >= r[0] && x.date <= r[1]), fm = C.fuelByMonth(inR(fuelLogs, r)).reverse(), mm = C.maintByMonth(inR(maint, r)), sv = C.savingsByMonth(inR(savings, r));
  const allKm = C.mileageByCategory(C.usageRecords(inR(sessions, r), inR(trips, r))).total, oc = C.ownershipCost(inR(fuelLogs, r), inR(maint, r), allKm);
  const wd = C.byWeekday(ss, cf), ar = C.byArea(ss, cf), mlabel = k => plabel(k, 'month');
  const rows = series.slice(-8).reverse().map(p => `<div class="item" style="min-height:44px"><span>${plabel(p.key, chart.gran)}</span><span class="r"><b>${C.fmtRM(p.gross)}</b><span class="sub">profit ${C.fmtRM(p.profit)}</span></span></div>`).join('');
  return `<div class="grid" style="margin-bottom:8px"><label>Operating area<select id="carea"><option value="">All areas</option>${areas.map(a => `<option ${chart.area === a ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select></label>
  <label>Trip purpose (mileage)<select id="cpurp"><option value="">All purposes</option>${Object.entries(C.PURPOSES).map(([k, l]) => `<option value="${k}" ${chart.purpose === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
  <div class="grid">${tile('Gross', C.fmtRM(m.gross))}${tile('Net profit', C.fmtRM(m.profit + (chart.area ? 0 : C.walletAdjust(inR(wallet, r)).net)))}${tile('Driving days', new Set(ss.map(x => x.date)).size)}${tile('Per hour', perHr(m.grossPerHr))}</div>
  <div class="chips" style="margin-top:12px">${['day', 'week', 'month'].map(g => chip('chgran', 'g', g, { day: 'Daily', week: 'Weekly', month: 'Monthly' }[g], chart.gran === g)).join('')}</div>
  <h2>Gross vs net profit</h2><div class="card">${G.barChart({ labels, series: [{ name: 'Gross', values: recent.map(p => p.gross) }, { name: 'Net profit', values: recent.map(p => p.profit) }], fmt: rmF, axis: rmS })}</div>
  <div class="list">${rows || ''}</div>
  <h2>Trend</h2><div class="chips">${Object.entries(METRICS).map(([k, [l]]) => chip('chmetric', 'm', k, l, chart.metric === k)).join('')}</div>
  <div class="card">${G.lineChart({ labels, series: [{ name: mk[0], values: recent.map(p => p[mk[1]]) }], fmt: rmF, axis: rmS })}</div>
  <h2>By day of week (average per driving day)</h2><div class="card">${G.barChart({ labels: wd.map(x => x.label), series: [{ name: 'Gross', values: wd.map(x => x.avgGross) }, { name: 'Net profit', values: wd.map(x => x.avgProfit) }], fmt: rmF, axis: rmS })}</div>
  <h2>By operating area</h2><div class="card">${G.hbars(ar.map(x => ({ label: x.area, value: x.gross, sub: `${perKm(x.grossPerKm)}, ${x.n} sessions` })), v => C.fmtRM(v))}</div>
  <h2>Fuel efficiency trend</h2><div class="card">${G.lineChart({ labels: fi.map(x => C.fmtDate(x.date).slice(0, 5)), series: [{ name: 'km/L', values: fi.map(x => x.kmPerL) }], fmt: v => C.fmtNum(v) + ' km/L', axis: v => v.toFixed(1) })}</div>
  <h2>Fuel spend per month</h2><div class="card">${G.barChart({ labels: fm.map(x => mlabel(x[0])), series: [{ name: 'Fuel', values: fm.map(x => x[1]) }], fmt: rmF, axis: rmS })}</div>
  <h2>Mileage by purpose, ${C.fmtNum(mc.total)} km</h2><div class="card">${G.hbars(Object.entries(C.PURPOSES).filter(([k]) => mc[k] > 0).map(([k, l]) => ({ label: l, value: mc[k], sub: C.fmtNum(mc[k] / mc.total * 100, 0) + '%' })), v => C.fmtNum(v) + ' km')}</div>
  <h2>Maintenance cost per month</h2><div class="card">${G.barChart({ labels: mm.map(x => mlabel(x.key)), series: [{ name: 'Wear and tear', values: mm.map(x => x.wear) }, { name: 'Insurance, road tax', values: mm.map(x => x.fixed) }], fmt: rmF, axis: rmS })}</div>
  <h2>Total vehicle ownership cost</h2><div class="list">${line('Fuel bought', C.fmtRM(oc.fuel))}${line('Maintenance and repairs', C.fmtRM(oc.wear))}${line('Insurance and road tax', C.fmtRM(oc.fixed))}${line('<b>Total</b>', C.fmtRM(oc.total))}${line('Per km driven', perKm(oc.perKm))}</div>
  <h2>Monthly savings performance</h2><div class="card">${G.barChart({ labels: sv.map(x => mlabel(x.key)), series: [{ name: 'Saved (net)', values: sv.map(x => x.net) }], fmt: rmF, axis: rmS })}<p class="mut" style="margin:6px 0 0">Monthly target ${C.fmtRM(S.savingsTargetSen)}.</p></div>
  <button class="btn" data-act="csvreport">Export this report (CSV)</button>
  <p class="mut">Charts follow the date range above. Operating area filters the earnings charts. Wallet cashback and deductions are left out when an area is chosen, because they are not tied to an area.</p>`;
}

/* ---------- backup, sample data ---------- */
async function saveFile(name, text, type) {
  const blob = new Blob([text], { type }), file = new File([blob], name, { type });
  try { if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] }); else throw 0; }
  catch (e) { if (e?.name === 'AbortError') return false; const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); }
  return true;
}
async function exportBackup() {
  if (!(await saveFile(`driveledger-backup-${C.klToday()}.json`, JSON.stringify(await dumpAll(), null, 2), 'application/json'))) return;
  S.lastBackup = new Date().toISOString(); await put('application_settings', S); render(); toast('Backup exported');
}
async function storageInfo() {
  const el = $('#pstat'); if (!el || !navigator.storage) return;
  const p = await navigator.storage.persisted?.(), e = await navigator.storage.estimate?.();
  el.textContent = `Persistent storage: ${p ? 'granted' : 'not granted'}${e?.usage != null ? `. Using ${(e.usage / 1048576).toFixed(1)} MB` : ''}. Even when granted, iOS can clear website data if you delete it or reset the phone, so keep backups.`;
}
async function importBackup(file) {
  try {
    const d = JSON.parse(await file.text());
    const bad = validateBackup(d, DB_VERSION); if (bad) throw new Error(bad);
    if (!confirm(`Replace ALL current data with this backup (${d.grab_sessions.length} sessions, exported ${d.exportedAt?.slice(0, 10)})? This cannot be undone.`)) return;
    await replaceAll(d);
    const st = (await all('application_settings')).find(x => x.id === 'main'); S = { ...DEFAULTS, ...st };
    await seedFinance(); applyTheme(); await load(); render(); toast('Backup restored');
  } catch (e) { alert('Restore failed: ' + e.message); }
}
async function loadSample() {
  const t = C.klToday(), mk = (st, x) => put(st, { sample: true, notes: 'Sample record', ...x });
  let odo = 45000, lastFull = 45000, partial = 0;
  const fill = async (date, full, first) => {
    let l = first || 12;
    if (full && !first) { l = Math.max(1, (odo - lastFull) / 18.5 - partial); partial = 0; lastFull = odo; } else if (!full) partial += 12;
    l = Math.round(l * 100) / 100;
    await mk('fuel_logs', { date, odo, station: 'Petronas', fuelType: 'RON95', litres: l, pricePerL: 205, amount: Math.round(l * 205), fullTank: full, payment: 'card', paidBy: 'Me' });
  };
  await fill(C.addDays(t, -15), true, 30);
  for (let i = 14; i >= 1; i--) {
    const date = C.addDays(t, -i), k = (i * 7919) % 17;
    if (i % 6 === 0 || i === 3) {
      const km = 28 + (i % 4) * 3;
      await mk('vehicle_trips', { date, driver: 'partner', purpose: 'partner_commute', odoStart: odo, odoEnd: odo + km, description: 'Work commute' }); odo += km;
    } else {
      const km = 150 + k * 4;
      await mk('grab_sessions', { date, start: '07:00', end: '16:30', odoStart: odo, odoEnd: odo + km, onlineHours: 8 + (k % 3) * .5, trips: 16 + k % 6,
        cashless: 5200 + k * 130, cash: 1200 + (k % 5) * 160, cashback: k % 4 === 1 ? 200 : 0, floatUsed: 1000, cashCounted: k % 2 === 0 ? 2200 + (k % 5) * 160 : null, incentives: k % 4 === 0 ? 1000 : 0, tips: k % 3 * 100, fee: 0, feeIncluded: true, tolls: k % 5 === 0 ? 350 : 0, parking: 0, otherExp: 0, area: ['KLCC', 'Bangsar', 'Mid Valley', 'Petaling Jaya'][k % 4] });
      odo += km;
    }
    if (i === 9) odo += 18; // deliberate unrecorded gap, to show the mileage check
    if (i === 4) { await mk('vehicle_trips', { date, driver: 'me', purpose: 'household', odoStart: odo, odoEnd: odo + 25, description: 'Groceries' }); odo += 25; }
    if (i === 10 || i === 6 || i === 2) await fill(date, true);
    if (i === 8) await fill(date, false);
  }
  await load();
  const made = [], add = async x => { made.push(await mk('wallet_transactions', { status: 'completed', ...x })); };
  await add({ date: C.addDays(t, -16), type: 'opening', amount: 5000 });
  const wk = {};
  for (const x of sessions) { const w = C.weekStartOf(x.date, S.weekStart), o = (wk[w] ??= { inn: 0, c: 0 }); o.inn += x.cashless + x.tips + x.incentives + (x.cashback || 0); o.c += x.cash; }
  const keys = Object.keys(wk).sort(); let n = 0;
  for (const w of keys) {
    const o = wk[w], d = C.addDays(w, 6) > t ? t : C.addDays(w, 6), last = ++n === keys.length, co = Math.round(o.inn * 0.9);
    await add({ date: d, type: 'deduction', amount: Math.round(o.c * 0.02), notes: 'Sample extra charge' });
    await add({ date: d, type: 'cashout', amount: co, received: last ? null : co - 100, status: last ? 'pending' : 'completed' });
    if (n === 2) await add({ date: d, type: 'balance_check', amount: C.walletExpected(sessions, made, d) - 1250, notes: 'Sample: app balance is RM12.50 lower' });
  }
  await mk('maintenance_logs', { date: C.addDays(t, -45), odo: 44600, category: 'service', workshop: 'Sample Auto', description: 'Oil and filter service', parts: 8500, labour: 3000, total: 11500, nextOdo: odo + 300, nextDate: C.addDays(t, 20) });
  await mk('maintenance_logs', { date: C.addDays(t, -200), odo: 38000, category: 'transmission', workshop: 'Sample Auto', description: 'Gearbox fluid', parts: 9000, labour: 3000, total: 12000, nextOdo: 46000 });
  await mk('maintenance_logs', { date: C.addDays(t, -120), odo: 40100, category: 'tyres', workshop: 'Sample Tyres', description: 'Four tyres', parts: 48000, labour: 4000, total: 52000 });
  await mk('maintenance_logs', { date: C.addDays(t, -5), odo: odo - 400, category: 'brake_pads', workshop: 'Sample Auto', description: 'Front pads', parts: 14000, labour: 6000, total: 20000 });
  await mk('maintenance_logs', { date: C.addDays(t, -100), odo: 41800, category: 'insurance', workshop: 'Sample Insurer', description: 'Annual policy', total: 118000, nextDate: C.addDays(t, 265) });
  for (const [d, ty, am] of [[-3, 'longterm', 30000], [-3, 'shortterm', 10000], [-2, 'emergency', 5000], [-35, 'longterm', 40000], [-10, 'cashback', 150000]]) await mk('savings_transactions', { date: C.addDays(t, d), type: ty, amount: am });
  await load(); render(); toast('Sample data loaded');
}

/* ---------- events ---------- */
document.addEventListener('click', async e => {
  const tip = e.target.closest('[data-tip]'); if (tip) { tip.closest('.chart').querySelector('.cap').textContent = tip.dataset.tip; return; }
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act; if (a === 'nav' || a === 'saveset' || a === 'savesession' || a === 'savetrip' || a === 'savefuel' || a === 'savemaint' || a === 'savewallet' || a === 'savecommit' || a === 'savecat' || a === 'savesaving') e.preventDefault();
  if (a === 'nav') { view = b.dataset.v; render(); }
  else if (a === 'filter') { filter.key = b.dataset.k; render(); }
  else if (a === 'add') openForm();
  else if (a === 'edit') openForm(sessions.find(s => s.id === b.dataset.id));
  else if (a === 'editrec') b.dataset.kind === 'trip' ? openTrip(trips.find(x => x.id === b.dataset.id)) : openForm(sessions.find(x => x.id === b.dataset.id));
  else if (a === 'addtrip') openTrip();
  else if (a === 'addfuel') openFuel();
  else if (a === 'addmaint') openMaint();
  else if (a === 'chgran') { chart.gran = b.dataset.g; render(); }
  else if (a === 'chmetric') { chart.metric = b.dataset.m; render(); }
  else if (a === 'persist') { const ok = await navigator.storage?.persist?.(); toast(ok ? 'Persistent storage granted' : 'iOS did not grant it'); storageInfo(); }
  else if (a === 'csv') { const d = datasets({ sessions, trips, fuelLogs, maint, wallet, commits, cats, savings }, C, cfg())[b.dataset.d]; if (await saveFile(`driveledger-${b.dataset.d}-${C.klToday()}.csv`, toCSV(d.cols, d.rows), 'text/csv')) toast('CSV exported'); }
  else if (a === 'csvreport') { const rd = reportData(); if (await saveFile(`driveledger-report-${chart.gran}-${C.klToday()}.csv`, toCSV(reportCols, rd.series), 'text/csv')) toast('Report exported'); }
  else if (a === 'mprev' || a === 'mnext') { finMonth = C.shiftMonth(finMonth, a === 'mprev' ? -1 : 1); render(); }
  else if (a === 'scen') { S.scenario = b.dataset.s; await put('application_settings', S); render(); }
  else if (a === 'additem') openCommit(null, b.dataset.cat);
  else if (a === 'editcommit') openCommit(commits.find(x => x.id === b.dataset.id));
  else if (a === 'savecommit') saveCommit(b.dataset.id || null);
  else if (a === 'rmitem') { if (confirm('Remove this item?')) { await del('financial_commitments', b.dataset.id); await load(); render(); toast('Item removed'); } }
  else if (a === 'addcat') openCat();
  else if (a === 'editcat') openCat(cats.find(x => x.id === b.dataset.id));
  else if (a === 'savecat') saveCat(b.dataset.id || null);
  else if (a === 'delcat') {
    const n = commits.filter(c => C.catOf(c, cats)?.id === b.dataset.id).length;
    if (n) alert(`This category still has ${n} item${n > 1 ? 's' : ''} across your scenarios. Remove or move them first.`);
    else if (confirm('Remove this category?')) { await del('budget_categories', b.dataset.id); await load(); $('#sheet').remove(); render(); toast('Category removed'); }
  }
  else if (a === 'addsaving') openSaving();
  else if (a === 'editsaving') openSaving(savings.find(x => x.id === b.dataset.id));
  else if (a === 'savesaving') saveSaving(b.dataset.id || null);
  else if (a === 'delcommit' || a === 'delsaving') { if (confirm('Delete this record? This cannot be undone.')) { await del(a === 'delcommit' ? 'financial_commitments' : 'savings_transactions', b.dataset.id); await load(); $('#sheet').remove(); render(); toast('Deleted'); } }
  else if (a === 'editmaint') openMaint(maint.find(x => x.id === b.dataset.id));
  else if (a === 'addwallet') openWallet();
  else if (a === 'editwallet') openWallet(wallet.find(x => x.id === b.dataset.id));
  else if (a === 'savemaint') saveMaint(b.dataset.id || null);
  else if (a === 'savewallet') saveWallet(b.dataset.id || null);
  else if (a === 'delmaint' || a === 'delwallet') { if (confirm('Delete this record? This cannot be undone.')) { await del(a === 'delmaint' ? 'maintenance_logs' : 'wallet_transactions', b.dataset.id); await load(); $('#sheet').remove(); render(); toast('Deleted'); } }
  else if (a === 'reptab') { repTab = b.dataset.t; render(); }
  else if (a === 'gomaint') { view = 'reports'; repTab = 'maint'; render(); }
  else if (a === 'editfuel') openFuel(fuelLogs.find(x => x.id === b.dataset.id));
  else if (a === 'savetrip') saveTrip(b.dataset.id || null);
  else if (a === 'savefuel') saveFuel(b.dataset.id || null);
  else if (a === 'deltrip' || a === 'delfuel') { if (confirm('Delete this record? This cannot be undone.')) { await del(a === 'deltrip' ? 'vehicle_trips' : 'fuel_logs', b.dataset.id); await load(); $('#sheet').remove(); render(); toast('Deleted'); } }
  else if (a === 'close') $('#sheet').remove();
  else if (a === 'savesession') saveSession(b.dataset.id || null);
  else if (a === 'delsession') { if (confirm('Delete this session? This cannot be undone.')) { await del('grab_sessions', b.dataset.id); await load(); $('#sheet').remove(); render(); toast('Session deleted'); } }
  else if (a === 'saveset') {
    const g = n => $('#setf').elements[n].value, pos = (v, d) => (C.num(v) > 0 ? C.num(v) : d);
    S = { ...S, reserveSenPerKm: Math.max(0, Math.round((C.num(g('reserve')) || 0) * 100)), kmPerL: pos(g('kmPerL'), S.kmPerL), fuelSenPerL: Math.round(pos(g('price'), S.fuelSenPerL / 100) * 100),
      weekStart: +g('ws'), useMeasured: g('fb') === '1', allocateFixed: g('af') === '1', remindDays: Math.round(pos(g('rd'), 30)), remindKm: Math.round(pos(g('rk'), 500)), salarySen: Math.round((C.num(g('sal')) || 0) * 100), savingsTargetSen: Math.round((C.num(g('tgt')) || 0) * 100), grabMode: g('gm'), grabPlanSen: Math.round((C.num(g('gp')) || 0) * 100), floatSen: Math.max(0, Math.round((C.num(g('fl')) || 0) * 100)), theme: g('theme'), backupRemindDays: Math.round(pos(g('remind'), 7)) };
    await put('application_settings', S); applyTheme(); render(); toast('Settings saved');
  }
  else if (a === 'export') exportBackup();
  else if (a === 'import') $('#file').click();
  else if (a === 'sample') loadSample();
  else if (a === 'rmsample') { if (confirm('Remove all sample sessions?')) { for (const [st, arr] of [['grab_sessions', sessions], ['vehicle_trips', trips], ['fuel_logs', fuelLogs], ['maintenance_logs', maint], ['wallet_transactions', wallet], ['savings_transactions', savings]]) for (const x of arr.filter(x => x.sample)) await del(st, x.id); await load(); render(); toast('Sample data removed'); } }
  else if (a === 'reset') {
    if (confirm('Erase ALL DriveLedger data on this device? Export a backup first if unsure.') && confirm('Final confirmation: erase everything?')) {
      for (const s of ['grab_sessions', 'vehicle_trips', 'fuel_logs', 'maintenance_logs', 'wallet_transactions', 'financial_commitments', 'budget_categories', 'savings_transactions']) await clear(s);
      S = { ...DEFAULTS }; await put('application_settings', S); await seedFinance(); applyTheme(); await load(); render(); toast('All data erased');
    }
  }
});
document.addEventListener('change', e => {
  if (e.target.id === 'file' && e.target.files[0]) { importBackup(e.target.files[0]); e.target.value = ''; }
  if (e.target.id === 'carea') { chart.area = e.target.value; render(); }
  if (e.target.id === 'cpurp') { chart.purpose = e.target.value; render(); }
  if (e.target.id === 'cf') { filter.from = e.target.value; render(); }
  if (e.target.id === 'ct') { filter.to = e.target.value; render(); }
});
document.addEventListener('submit', e => e.preventDefault());
init();
