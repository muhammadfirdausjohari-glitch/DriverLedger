import { openDB, all, put, del, clear, replaceAll, dumpAll, DB_VERSION } from './db.js';
import * as C from './calc.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DEFAULTS = { id: 'main', reserveSenPerKm: 8, kmPerL: 20, fuelSenPerL: 205, weekStart: 1, theme: 'auto', lastBackup: null, backupRemindDays: 7, useMeasured: true };
let S = { ...DEFAULTS }, sessions = [], trips = [], fuelLogs = [], view = 'dashboard', filter = { key: 'month', from: '', to: '' };

async function load() {
  trips = await all('vehicle_trips'); fuelLogs = await all('fuel_logs'); sessions = (await all('grab_sessions')).sort((a, b) => (b.date + (b.start || '')).localeCompare(a.date + (a.start || ''))); }
async function init() {
  await openDB();
  const saved = (await all('application_settings')).find(x => x.id === 'main');
  S = saved ? { ...DEFAULTS, ...saved } : await put('application_settings', { ...DEFAULTS });
  if (!(await all('vehicles')).length) await put('vehicles', { name: 'Perodua Bezza', fuelType: 'RON95' });
  applyTheme(); await load(); render();
  navigator.storage?.persist?.();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
const applyTheme = () => document.documentElement.dataset.theme = S.theme;
function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('show'); setTimeout(() => e.classList.remove('show'), 2200); }

/* ---------- views ---------- */
function render() {
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.v === view));
  const v = { dashboard: vDash, trips: vTrips, fuel: vFuel, settings: vSet }[view];
  $('#main').innerHTML = v ? v() : vSoon(view);
  window.scrollTo(0, 0);
}
const vSoon = v => { const [t, d] = { reports: ['Reports', 'Charts, breakdowns and CSV export arrive in Phase 5.'] }[v]; return `<h1>${t}</h1><div class="empty">${d}</div>`; };

const tile = (l, v) => `<div class="tile"><span class="mut">${l}</span><b>${v}</b></div>`;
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

function vDash() {
  const t = C.klToday(), r = range(), cf = cfg();
  const m = C.summarise(inR(sessions, r), cf), td = C.summarise(sessions.filter(s => s.date === t), cf);
  const mc = C.mileageByCategory(C.usageRecords(inR(sessions, r), inR(trips, r)));
  const bought = inR(fuelLogs, r).reduce((a, f) => a + f.amount, 0);
  const stale = sessions.length && (!S.lastBackup || (Date.now() - new Date(S.lastBackup)) / 864e5 > S.backupRemindDays);
  return `<h1>DriveLedger</h1>
  ${stale ? `<div class="note">${S.lastBackup ? 'Last backup was more than ' + S.backupRemindDays + ' days ago.' : 'You have not made a backup yet.'} <a href="#" data-act="nav" data-v="settings" style="color:inherit;font-weight:700">Back up now</a></div>` : ''}
  ${filterBar()}
  ${sessions.length ? '' : `<div class="empty">No sessions yet. Log your first GrabCar session, or load sample data in Settings to explore.</div>`}
  <div class="hero"><span>Estimated net profit</span><div class="big">${C.fmtRM(m.profit)}</div>
    <div class="row"><span>Gross ${C.fmtRM(m.gross)}</span><span>Margin ${m.margin == null ? '–' : C.fmtNum(m.margin) + '%'}</span><span>Today ${C.fmtRM(td.gross)}</span></div></div>
  <div class="quick"><button class="btn" data-act="add">Session</button><button class="btn alt" data-act="addfuel">Refuel</button><button class="btn alt" data-act="addtrip">Other trip</button></div>
  <div class="grid">
    ${tile('Net before vehicle costs', C.fmtRM(m.netBefore))}${tile('Completed trips', m.trips)}
    ${tile('Online hours', C.fmtNum(m.hours))}${tile('GrabCar km', C.fmtNum(m.km))}
    ${tile('Total vehicle km', C.fmtNum(mc.total))}${tile('GrabCar share of km', mc.total > 0 ? C.fmtNum(mc.grabcar / mc.total * 100) + '%' : '–')}
    ${tile('Gross per km', perKm(m.grossPerKm))}${tile('Gross per hour', perHr(m.grossPerHr))}
    ${tile('Profit per km', perKm(m.profitPerKm))}${tile('Fuel bought (actual)', C.fmtRM(bought))}
    ${tile('Fuel for GrabCar (est.)', C.fmtRM(m.fuel))}${tile('Maintenance reserve', C.fmtRM(m.reserve))}
  </div>
  <p class="mut" style="margin-top:14px">Profit subtracts the estimated GrabCar fuel (${fuelBasis()}) and the maintenance reserve. “Fuel bought” is what you paid at the pump and is not deducted a second time. Workshop records and savings arrive in Phases 3 and 4.</p>`;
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
  const hasSample = [...sessions, ...trips, ...fuelLogs].some(s => s.sample), hasData = sessions.length || trips.length || fuelLogs.length;
  return `<h1>Settings</h1>
  <form id="setf"><label>Maintenance reserve (RM per km)<input name="reserve" inputmode="decimal" value="${S.reserveSenPerKm / 100}"></label>
  <label>Fuel efficiency (km per L)<input name="kmPerL" inputmode="decimal" value="${S.kmPerL}"></label>
  <label>Petrol price (RM per L)<input name="price" inputmode="decimal" value="${S.fuelSenPerL / 100}"></label>
  <label>Fuel cost basis<select name="fb">${sel(S.useMeasured ? 1 : 0, [[1, 'Measured when available'], [0, 'Always manual']])}</select></label>
  <label>Week starts on<select name="ws">${sel(S.weekStart, [[1, 'Monday'], [0, 'Sunday']])}</select></label>
  <label>Appearance<select name="theme">${sel(S.theme, [['auto', 'Match iPhone'], ['light', 'Light'], ['dark', 'Dark']])}</select></label>
  <label>Backup reminder (days)<input name="remind" inputmode="numeric" value="${S.backupRemindDays}"></label>
  <button class="btn full" type="submit" data-act="saveset">Save settings</button></form>
  <h2>Backup and restore</h2>
  <p class="mut">Last backup: ${S.lastBackup ? new Date(S.lastBackup).toLocaleString('en-MY', { timeZone: 'Asia/Kuala_Lumpur' }) : 'never'}. Data lives only on this device. Safari can clear it if you delete website data or reset the phone, so keep backups.</p>
  <button class="btn" data-act="export">Export JSON backup</button><button class="btn alt" data-act="import">Restore from JSON backup</button>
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
  const isNew = !s; s = s || { date: C.klToday(), odoStart: lastOdo(), feeIncluded: true };
  const f = (n, l, v, mode = 'decimal', type = 'text', cls = '') => `<label class="${cls}">${l}<input name="${n}" type="${type}" inputmode="${mode}" value="${esc(v ?? '')}"></label>`;
  const el = document.createElement('div'); el.id = 'sheet';
  el.innerHTML = `<div class="in"><h1>${isNew ? 'New session' : 'Edit session'}</h1><form id="sf" novalidate>
    ${f('date', 'Date', s.date, 'text', 'date')}${f('area', 'Area or hotspot', s.area, 'text')}
    ${f('start', 'Start time', s.start, 'text', 'time')}${f('end', 'End time', s.end, 'text', 'time')}
    ${f('odoStart', 'Start odometer (km)', s.odoStart)}${f('odoEnd', 'End odometer (km)', s.odoEnd)}
    ${f('onlineHours', 'Online hours (blank = from times)', s.onlineHours)}${f('trips', 'Completed trips', s.trips, 'numeric')}
    ${f('cashless', 'Cashless earnings (RM)', sen(s.cashless))}${f('cash', 'Cash earnings (RM)', sen(s.cash))}
    ${f('incentives', 'Incentives (RM)', sen(s.incentives))}${f('tips', 'Tips (RM)', sen(s.tips))}
    ${f('fee', 'Platform fee (RM)', sen(s.fee))}<label class="chk" style="align-self:end;min-height:46px"><input type="checkbox" name="feeIncluded" ${s.feeIncluded ? 'checked' : ''}>Earnings already net of fees</label>
    ${f('tolls', 'Unreimbursed tolls (RM)', sen(s.tolls))}${f('parking', 'Parking (RM)', sen(s.parking))}
    ${f('otherExp', 'Other expenses (RM)', sen(s.otherExp), 'decimal', 'text', 'full')}
    <label class="full">Notes<textarea name="notes" rows="2">${esc(s.notes)}</textarea></label>
    <div class="prev full" id="prev"></div><div class="err full" id="err"></div>
    <button class="btn full" type="submit" data-act="savesession" data-id="${s.id || ''}">Save session</button>
    ${isNew ? '' : `<button class="btn danger full" type="button" data-act="delsession" data-id="${s.id}">Delete session</button>`}
    <button class="btn alt full" type="button" data-act="close">Cancel</button></form></div>`;
  document.body.appendChild(el);
  const upd = () => { const c = C.sessionCalc(readForm(), cfg()); $('#prev').innerHTML = `Distance ${C.fmtNum(c.distance)} km · Duration ${c.minutes == null ? '–' : C.fmtNum(c.minutes / 60)} h<br>Gross ${C.fmtRM(c.gross)} · Net before vehicle ${C.fmtRM(c.netBefore)}<br>Fuel est. ${C.fmtRM(c.fuel)} · Reserve ${C.fmtRM(c.reserve)}<br><b>Profit ${C.fmtRM(c.profit)}</b> · ${perKm(c.grossPerKm)} · ${perHr(c.grossPerHr)}`; };
  $('#sf').addEventListener('input', upd); upd();
}
function readForm() {
  const g = n => $('#sf').elements[n];
  return { date: g('date').value, start: g('start').value, end: g('end').value, area: g('area').value.trim(), notes: g('notes').value.trim(),
    odoStart: C.num(g('odoStart').value), odoEnd: C.num(g('odoEnd').value), onlineHours: C.num(g('onlineHours').value), trips: Math.round(C.num(g('trips').value) || 0),
    cashless: C.toSen(g('cashless').value), cash: C.toSen(g('cash').value), incentives: C.toSen(g('incentives').value), tips: C.toSen(g('tips').value),
    fee: C.toSen(g('fee').value), feeIncluded: g('feeIncluded').checked, tolls: C.toSen(g('tolls').value), parking: C.toSen(g('parking').value), otherExp: C.toSen(g('otherExp').value) };
}
async function saveSession(id) {
  const d = readForm(), err = m => { $('#err').textContent = m; };
  if (!d.date) return err('Enter the session date.');
  if (d.odoStart == null || d.odoEnd == null) return err('Enter both odometer readings.');
  if (d.odoEnd <= d.odoStart) return err('End odometer must be higher than start odometer.');
  if (!!d.start !== !!d.end) return err('Enter both start and end time, or leave both blank.');
  if (d.onlineHours != null && (d.onlineHours < 0 || d.onlineHours > 24)) return err('Online hours must be between 0 and 24.');
  if (d.trips < 0) return err('Trips cannot be negative.');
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

/* ---------- backup, sample data ---------- */
async function exportBackup() {
  const data = await dumpAll(), name = `driveledger-backup-${C.klToday()}.json`;
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), file = new File([blob], name, { type: 'application/json' });
  try { if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] }); else throw 0; }
  catch (e) { if (e?.name === 'AbortError') return; const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); }
  S.lastBackup = new Date().toISOString(); await put('application_settings', S); render(); toast('Backup exported');
}
async function importBackup(file) {
  try {
    const d = JSON.parse(await file.text());
    if (d.app !== 'DriveLedger') throw new Error('This is not a DriveLedger backup.');
    if (!Number.isInteger(d.schemaVersion) || d.schemaVersion > DB_VERSION) throw new Error('Backup is from a newer app version.');
    for (const k of ['grab_sessions', 'application_settings']) if (!Array.isArray(d[k])) throw new Error('Backup is missing data: ' + k);
    if (!confirm(`Replace ALL current data with this backup (${d.grab_sessions.length} sessions, exported ${d.exportedAt?.slice(0, 10)})? This cannot be undone.`)) return;
    await replaceAll(d);
    const st = (await all('application_settings')).find(x => x.id === 'main'); S = { ...DEFAULTS, ...st };
    applyTheme(); await load(); render(); toast('Backup restored');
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
        cashless: 5200 + k * 130, cash: 1200 + (k % 5) * 160, incentives: k % 4 === 0 ? 1000 : 0, tips: k % 3 * 100, fee: 0, feeIncluded: true, tolls: k % 5 === 0 ? 350 : 0, parking: 0, otherExp: 0, area: ['KLCC', 'Bangsar', 'Mid Valley', 'Petaling Jaya'][k % 4] });
      odo += km;
    }
    if (i === 9) odo += 18; // deliberate unrecorded gap, to show the mileage check
    if (i === 4) { await mk('vehicle_trips', { date, driver: 'me', purpose: 'household', odoStart: odo, odoEnd: odo + 25, description: 'Groceries' }); odo += 25; }
    if (i === 10 || i === 6 || i === 2) await fill(date, true);
    if (i === 8) await fill(date, false);
  }
  await load(); render(); toast('Sample data loaded');
}

/* ---------- events ---------- */
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act; if (a === 'nav' || a === 'saveset' || a === 'savesession' || a === 'savetrip' || a === 'savefuel') e.preventDefault();
  if (a === 'nav') { view = b.dataset.v; render(); }
  else if (a === 'filter') { filter.key = b.dataset.k; render(); }
  else if (a === 'add') openForm();
  else if (a === 'edit') openForm(sessions.find(s => s.id === b.dataset.id));
  else if (a === 'editrec') b.dataset.kind === 'trip' ? openTrip(trips.find(x => x.id === b.dataset.id)) : openForm(sessions.find(x => x.id === b.dataset.id));
  else if (a === 'addtrip') openTrip();
  else if (a === 'addfuel') openFuel();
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
      weekStart: +g('ws'), useMeasured: g('fb') === '1', theme: g('theme'), backupRemindDays: Math.round(pos(g('remind'), 7)) };
    await put('application_settings', S); applyTheme(); render(); toast('Settings saved');
  }
  else if (a === 'export') exportBackup();
  else if (a === 'import') $('#file').click();
  else if (a === 'sample') loadSample();
  else if (a === 'rmsample') { if (confirm('Remove all sample sessions?')) { for (const [st, arr] of [['grab_sessions', sessions], ['vehicle_trips', trips], ['fuel_logs', fuelLogs]]) for (const x of arr.filter(x => x.sample)) await del(st, x.id); await load(); render(); toast('Sample data removed'); } }
  else if (a === 'reset') {
    if (confirm('Erase ALL DriveLedger data on this device? Export a backup first if unsure.') && confirm('Final confirmation: erase everything?')) {
      for (const s of ['grab_sessions', 'vehicle_trips', 'fuel_logs', 'maintenance_logs', 'wallet_transactions', 'financial_commitments', 'budget_categories', 'savings_transactions']) await clear(s);
      S = { ...DEFAULTS }; await put('application_settings', S); applyTheme(); await load(); render(); toast('All data erased');
    }
  }
});
document.addEventListener('change', e => {
  if (e.target.id === 'file' && e.target.files[0]) { importBackup(e.target.files[0]); e.target.value = ''; }
  if (e.target.id === 'cf') { filter.from = e.target.value; render(); }
  if (e.target.id === 'ct') { filter.to = e.target.value; render(); }
});
document.addEventListener('submit', e => e.preventDefault());
init();
