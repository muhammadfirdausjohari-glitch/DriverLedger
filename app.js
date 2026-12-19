import { DEFAULTS } from './config.js';
import { esc, fmtDate, heading, tabs, optional, tile, perKm, perHr, sen, fld, selF, actions, line, neg, sheet, closeSheet } from './ui.js';
import { openDB, all, put, del, clear, replaceAll, dumpAll, validateBackup, DB_VERSION } from './db.js';
import * as G from './charts.js';
import { toCSV, datasets, reportCols } from './csv.js';
import * as C from './calc.js';

const $ = s => document.querySelector(s);

let formFloat = 0, formRates = {}, activityTab = 'records', vehicleTab = 'fuel', activityQuery = '', activityType = 'all', chart = { gran: 'day', metric: 'profit', area: '', purpose: '' };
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
  await seedFinance(); applyTheme(); await load(); await freezeLegacyRates(); render();
  navigator.storage?.persist?.()?.catch(() => {});
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
const applyTheme = () => { document.documentElement.dataset.theme = ['auto','light','dark'].includes(S.theme) ? S.theme : 'auto'; };
async function freezeLegacyRates() {
  // Freeze the best available rate once, never silently reprice old sessions after this.
  for (const x of sessions) {
    if (Number.isFinite(x.fuelRateSenPerKm) && Number.isFinite(x.reserveRateSenPerKm)) continue;
    const rates = C.legacyRates(x, S, fuelLogs);
    await put('grab_sessions', { ...x, ...rates, rateBasis: 'legacy-estimate' });
  }
  await load();
}
const legacyCount = () => sessions.filter(x => x.rateBasis === 'legacy-estimate').length;

function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('show'); setTimeout(() => e.classList.remove('show'), 2200); }

/* ---------- views ---------- */
function render(keepScroll = false) {
  const y = window.scrollY;
  document.querySelectorAll('#nav button').forEach(b => {
    const active = b.dataset.v === view;
    b.classList.toggle('on', active);
    if(active) b.setAttribute('aria-current','page'); else b.removeAttribute('aria-current');
  });
  const v = { dashboard: vDash, activity: vActivity, vehicle: vVehicle, reports: vReports, settings: vSet }[view] || vDash;
  $('#main').innerHTML = v();
  if (view === 'settings') storageInfo().catch(()=>{});
  window.scrollTo(0, keepScroll ? y : 0);
}


const FILTERS = [['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['lastMonth', 'Last month'], ['year', 'This year'], ['all', 'All'], ['custom', 'Custom']];
const range = () => C.rangeFor(filter.key, C.klToday(), S.weekStart, filter);
const inR = (arr, r) => arr.filter(x => x.date >= r[0] && x.date <= r[1]);
const filterBar = () => `<div class="filterline"><label for="period">Period</label><select id="period" aria-label="Date range">${FILTERS.map(([k,l])=>`<option value="${k}" ${filter.key===k?'selected':''}>${l}</option>`).join('')}</select></div>` +
  (filter.key === 'custom' ? `<div class="formgrid customdates"><label>From<input type="date" id="cf" value="${esc(filter.from)}"></label><label>To<input type="date" id="ct" value="${esc(filter.to)}"></label></div>${filter.from&&filter.to&&filter.from>filter.to?'<p class="err">Start date must be before end date.</p>':''}` : '');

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
  const t = C.klToday(), r = range(), cf = cfg(), ss = inR(sessions,r), m = C.summarise(ss,cf), adj = C.walletAdjust(inR(wallet,r));
  const earned = m.gross + adj.cashback, profit = m.profit + adj.net, costs = earned-profit;
  const due = C.reminders(maint,t,currentOdo(),S.remindDays,S.remindKm).filter(x=>x.status!=='ok');
  const sv = C.savingsTotals(inR(savings,C.monthRange(t.slice(0,7)))), target = S.savingsTargetSen;
  const pct = target>0 ? Math.min(100,Math.max(0,sv.available/target*100)) : 0;
  const stale = (sessions.length||trips.length||fuelLogs.length||maint.length||wallet.length||savings.length) && (!S.lastBackup || (Date.now()-new Date(S.lastBackup))/864e5>S.backupRemindDays);
  const latest=ss.slice(0,3);
  const today=new Intl.DateTimeFormat('en-MY',{weekday:'long',day:'numeric',month:'long',timeZone:'Asia/Kuala_Lumpur'}).format(new Date());
  return `${heading('DriveLedger',today)}${filterBar()}
  <section class="hero"><span class="hero-label">Estimated net profit</span><div class="big">${C.fmtRM(profit)}</div><p class="hero-caption">After estimated fuel, reserve and expenses</p>
  <div class="hero-stats"><div><span>Earnings</span><strong>${C.fmtRM(earned)}</strong></div><div><span>Operating costs</span><strong>${C.fmtRM(costs)}</strong></div></div></section>
  <button class="btn primary-action" data-act="add"><span class="actionicon">＋</span> Log GrabCar session</button>
  <div class="quick compact"><button class="btn alt" data-act="addfuel"><span class="actionicon">⛽</span> Refuel</button><button class="btn alt" data-act="addtrip"><span class="actionicon">↗</span> Other mileage</button></div>
  <section class="metric-section"><h2>Driving performance</h2><div class="metric-grid">
    ${tile('GrabCar distance', C.fmtNum(m.km,0)+' km')}${tile('Recorded online hours',C.fmtNum(m.hours)+' h')}
    ${tile('Profit / hour',perHr(m.unknownHours===0&&m.hours>0?profit/m.hours:null))}${tile('Profit / km',perKm(m.km>0?profit/m.km:null))}
  </div></section>
  ${target>0?`<section class="card savings-card"><div class="sectionhead"><h2>Monthly savings</h2><button class="textbtn" data-act="gosavings">View</button></div><div class="saving-total"><strong>${C.fmtRM(sv.available)}</strong><span>of ${C.fmtRM(target)}</span></div><div class="progress" role="progressbar" aria-label="Savings goal" aria-valuenow="${Math.round(pct)}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div><p class="mut">${C.fmtNum(sv.available/target*100,0)}% of monthly target</p></section>`:`<button class="item settings-link" data-act="nav" data-v="settings">Set a monthly savings target <span>›</span></button>`}
  ${due.length||stale?`<section class="alerts"><h2>Reminders</h2>${due.length?`<button class="item" data-act="gomaint"><span>Service reminder · ${due.length} due or overdue</span><b>›</b></button>`:''}${stale?`<button class="item" data-act="nav" data-v="settings"><span>Backup recommended</span><b>›</b></button>`:''}</section>`:''}
  <div class="sectionhead"><h2>Recent sessions</h2><button class="textbtn" data-act="nav" data-v="activity">See all</button></div>
  ${latest.length?`<div class="list">${latest.map(x=>{const c=C.sessionCalc(x,cf);return `<button class="item" data-act="edit" data-id="${esc(x.id)}"><span><b>${esc(x.area||'GrabCar')}</b><span class="sub">${fmtDate(x.date)} · ${C.fmtNum(c.distance,0)} km${x.sample?' · SAMPLE':''}</span></span><span class="r"><b>${C.fmtRM(c.profit)}</b><span class="sub">Est. profit</span></span></button>`}).join('')}</div>`:'<div class="empty small">No sessions in this period. Log one to get started.</div>'}
  ${legacyCount()?`<p class="mut">Older sessions use frozen estimates. See Insights for details.</p>`:''}
  ${sessions.some(x=>x.sample)?'<p class="note">Sample records are included. Remove them in Settings before entering real data.</p>':''}`;
}
function vActivity() {
  return `${heading('Activity')}${tabs('activitytab',activityTab,[['records','Driving & mileage'],['wallet','Wallet']])}${filterBar()}${activityTab==='wallet'?repWallet():vTrips()}`;
}
function vVehicle() {
  return `${heading('Vehicle')}${tabs('vehicletab',vehicleTab,[['fuel','Fuel'],['maint','Maintenance'],['mileage','Mileage']])}${filterBar()}${({fuel:vFuel,maint:repMaint,mileage:vMileage}[vehicleTab])()}`;
}
function vMileage(){
  const r=range(), recs=C.usageRecords(sessions,trips), mc=C.mileageByCategory(recs.filter(x=>x.date>=r[0]&&x.date<=r[1])), issues=C.mileageIssues(recs);
  const gaps=issues.gaps.filter(g=>g.before.date>=r[0]&&g.before.date<=r[1]), unknown=gaps.reduce((n,g)=>n+g.km,0);
  return `<div class="grid">${tile('Recorded distance',C.fmtNum(mc.total,0)+' km')}${tile('GrabCar distance',C.fmtNum(mc.grabcar,0)+' km')}${tile('Unclassified gaps',C.fmtNum(unknown,0)+' km')}${tile('GrabCar · recorded share',mc.total?C.fmtNum(mc.grabcar/mc.total*100,0)+'%':'–')}</div>
  <p class="mut">Only recorded distances are allocated. Unclassified odometer gaps are not assumed to be GrabCar driving.</p>
  <h2>Usage by purpose</h2>${G.hbars(Object.entries(C.PURPOSES).filter(([k])=>mc[k]>0).map(([k,l])=>({label:l,value:mc[k]})),v=>C.fmtNum(v,0)+' km')}
  <h2>Review mileage gaps</h2>${gaps.length?`<div class="list">${gaps.map(g=>`<button class="item" data-act="fillgap" data-from="${g.from}" data-to="${g.to}" data-date="${esc(g.before.date)}"><span><b>${C.fmtNum(g.km,0)} km unclassified</b><span class="sub">${g.from}–${g.to} · review and classify</span></span><b>›</b></button>`).join('')}</div>`:'<p class="mut">No unclassified gaps in this period.</p>'}
  ${issues.overlaps.length?`<div class="note">${issues.overlaps.length} overlapping historical ranges. Review Activity before relying on allocation.</div>`:''}<button class="btn alt" data-act="addtrip">Log other mileage</button>`;
}

function vTrips() {
  const r = range(), cf = cfg(), all_ = C.usageRecords(sessions, trips);
  const q=activityQuery.trim().toLowerCase();
  const recs = all_.filter(x => x.date >= r[0] && x.date <= r[1] && (activityType==='all'||x.kind===activityType) && (!q||[x.date,x.label,C.PURPOSES[x.purpose],x.driver].join(' ').toLowerCase().includes(q))).sort((a, b) => b.date.localeCompare(a.date) || b.odoStart - a.odoStart);
  const iss = C.mileageIssues(all_);
  
  const row = x => { const ses = x.kind === 'session' ? sessions.find(s => s.id === x.id) : null, c = ses ? C.sessionCalc(ses, cf) : null;
    return `<button class="item" data-act="editrec" data-kind="${x.kind}" data-id="${esc(x.id)}">
    <span><b>${fmtDate(x.date)}</b>${x.sample ? '<span class="tag">SAMPLE</span>' : ''}<br><span class="mut">${C.PURPOSES[x.purpose]}${x.driver === 'partner' ? ' (partner)' : ''}: ${esc(x.label)}</span></span>
    <span class="r"><b>${C.fmtNum(x.km)} km</b>${c ? `<span class="sub ${c.profit < 0 ? 'neg' : ''}">${C.fmtRM(c.gross)} earnings, ${C.fmtRM(c.profit)} profit</span>` : `<span class="sub">${x.odoStart}–${x.odoEnd}</span>`}</span></button>`; };
  const gapTxt = iss.gaps.slice(-5).reverse().map(g => `<li>${C.fmtNum(g.km)} km unrecorded between odometer ${g.from} and ${g.to} (${fmtDate(g.after.date)} to ${fmtDate(g.before.date)})</li>`).join('');
  const ovTxt = iss.overlaps.slice(-5).reverse().map(([a, b]) => `<li>${fmtDate(a.date)} ${C.PURPOSES[a.purpose]} (${a.odoStart}–${a.odoEnd}) overlaps ${fmtDate(b.date)} ${C.PURPOSES[b.purpose]} (${b.odoStart}–${b.odoEnd})</li>`).join('');
  return `<div class="activity-controls"><label>Search<input id="activityq" type="search" placeholder="Area, purpose, date" value="${esc(activityQuery)}"></label><label>Record type<select id="activitytype">${[['all','All records'],['session','GrabCar'],['trip','Other mileage']].map(([k,l])=>`<option value="${k}" ${activityType===k?'selected':''}>${l}</option>`).join('')}</select></label></div>
  <div class="quick" style="grid-template-columns:1fr 1fr;margin:0 0 10px"><button class="btn" data-act="add">GrabCar session</button><button class="btn alt" data-act="addtrip">Other trip</button></div>
  ${iss.gaps.length || iss.overlaps.length ? `<div class="note"><b>Mileage check (all records)</b>${ovTxt ? `<br>Overlapping ranges:<ul style="margin:4px 0;padding-left:18px">${ovTxt}</ul>` : ''}${gapTxt ? `<br>Unrecorded mileage:<ul style="margin:4px 0;padding-left:18px">${gapTxt}</ul>` : ''}</div>` : ''}
  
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
  const row = f => `<button class="item" data-act="editfuel" data-id="${esc(f.id)}"><span><b>${fmtDate(f.date)}</b>${f.sample ? '<span class="tag">SAMPLE</span>' : ''}<br><span class="mut">${esc(f.station || 'Fuel')}, ${C.fmtNum(f.litres, 2)} L, ${f.fullTank ? 'full tank' : 'partial'}</span></span><span class="r"><b>${C.fmtRM(f.amount)}</b><span class="sub">odo ${f.odo}</span></span></button>`;
  return `
  <button class="btn" style="margin:0 0 12px" data-act="addfuel">Log refuel</button>
  <div class="grid"> ${tile(measured ? 'Efficiency (measured)' : 'Efficiency (estimated)', C.fmtNum(kmL) + ' km/L')}${tile('Fuel purchased', C.fmtRM(st.amount))}
  ${tile('Fuel cost per km', perKm(senKm))}${tile('Refuels in period', st.n)}</div>
  <p class="mut">${basis}${pend.pendingLitres > 0 ? ` ${C.fmtNum(pend.pendingLitres, 1)} L bought since the last full tank will count once you log the next full-tank refill.` : ''}</p>
  <h2>Purchased and consumed</h2>
  <div class="grid">${tile('Litres purchased', C.fmtNum(st.litres))}${tile('Recorded distance',C.fmtNum(mc.total,0)+' km')}
  ${tile('Fuel consumed (est.)', C.fmtRM(Math.round(mc.total * senKm)))}${tile('Litres consumed (est.)', C.fmtNum(mc.total / kmL))}
  ${tile('Allocated to GrabCar', C.fmtRM(Math.round(mc.grabcar * senKm)))}${tile('Non-GrabCar recorded', C.fmtRM(Math.round(other * senKm)))}
  ${tile('Avg days between refuels', C.fmtNum(st.avgDays))}${tile('Avg km between refuels', C.fmtNum(st.avgKm, 0))}</div>
  <p class="mut">Purchased is cash spent at the pump. Consumed is estimated from kilometres driven, so the two differ until the tank is topped up. Allocation uses each category's share of kilometres.</p>
  ${months ? `<h2>Monthly fuel spend</h2><div class="list">${months}</div>` : ''}
  <h2>Efficiency trend</h2><div class="card">${G.lineChart({labels:C.fuelIntervals(fuelLogs).intervals.slice(-12).map(x=>fmtDate(x.date).slice(0,5)),series:[{name:'km/L',values:C.fuelIntervals(fuelLogs).intervals.slice(-12).map(x=>x.kmPerL)}],fmt:v=>C.fmtNum(v)+' km/L'})}</div>
  <h2>Refuels</h2>${logs.length ? `<div class="list">${logs.map(row).join('')}</div>` : '<div class="empty">No refuels in this period. Tap “Log refuel” after your next fill-up.</div>'}`;
}

function vSet() {
  const sel = (v, o) => o.map(([k, l]) => `<option value="${esc(k)}" ${String(v) === String(k) ? 'selected' : ''}>${esc(l)}</option>`).join('');
  const hasSample = [...sessions, ...trips, ...fuelLogs, ...maint, ...wallet, ...savings].some(s => s.sample), hasData = sessions.length || trips.length || fuelLogs.length || maint.length || wallet.length || savings.length;
  return `<header class="pagehead"><h1>Settings</h1><button class="iconbtn" data-act="nav" data-v="dashboard" aria-label="Return home">×</button></header>
  <form id="setf" class="settings-form"><h2 class="full">Vehicle & operating costs</h2><label>Maintenance reserve (RM per km)<input name="reserve" inputmode="decimal" value="${S.reserveSenPerKm / 100}"></label>
  <label>Fuel efficiency (km per L)<input name="kmPerL" inputmode="decimal" value="${S.kmPerL}"></label>
  <label>Petrol price (RM per L)<input name="price" inputmode="decimal" value="${S.fuelSenPerL / 100}"></label>
  <label>Preferred fuel type<select name="fuelType">${sel(S.fuelType, [['RON95','RON95'],['RON97','RON97'],['Diesel','Diesel']])}</select></label><label>Fuel cost basis<select name="fb">${sel(S.useMeasured ? 1 : 0, [[1, 'Measured when available'], [0, 'Always manual']])}</select></label>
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
  <details class="card"><summary>Storage details</summary><p class="mut" id="pstat"></p><button class="btn alt" data-act="persist">Request persistent storage</button></details>
  <h2>Export CSV</h2><p class="mut">One file per module, for Excel, Python, SQL or Power BI. Money is in RM. Filtered report exports are in Insights → Trends.</p>
  <div class="export-row"><label>Data set<select id="exportkind">${[['sessions','Sessions'],['trips','Other trips'],['fuel','Fuel'],['maintenance','Maintenance'],['wallet','Wallet'],['savings','Savings'],['commitments','Budget items'],['categories','Budget categories']].map(([k,l])=>`<option value="${k}">${l}</option>`).join('')}</select></label><button class="btn alt" data-act="csvmenu">Export CSV</button></div>
  <details class="card advanced"><summary>Sample data & advanced options</summary>
  <h2>Sample data</h2>
  <button class="btn alt" data-act="sample" ${hasData ? 'disabled style="opacity:.5"' : ''}>Load sample data</button>
  ${hasSample ? '<button class="btn alt" data-act="rmsample">Remove all sample data</button>' : ''}
  <p class="mut">${hasData && !hasSample ? 'Sample data can only be loaded when there are no records.' : 'Sample records are tagged SAMPLE and can be removed in one tap.'}</p>
  <h2>Danger zone</h2><button class="btn danger" data-act="reset">Erase all data on this device</button>
  <p class="mut">DriveLedger 2.0.0 · schema v${DB_VERSION}. Records are stored on this device.</p></details>`;
}

/* ---------- session form ---------- */
const lastOdo = () => C.usageRecords(sessions, trips).reduce((m, s) => Math.max(m, s.odoEnd || 0), 0) || '';
const lastOdoAll = () => Math.max(Number(lastOdo()) || 0, ...fuelLogs.map(f => f.odo || 0)) || '';
function openForm(s) {
  const isNew=!s;
  s=s||{date:C.klToday(),odoStart:lastOdoAll(),feeIncluded:false};
  formFloat=s.floatUsed??S.floatSen;
  formRates=Number.isFinite(s.fuelRateSenPerKm)&&Number.isFinite(s.reserveRateSenPerKm)?{fuelRateSenPerKm:s.fuelRateSenPerKm,reserveRateSenPerKm:s.reserveRateSenPerKm,rateBasis:s.rateBasis||'recorded'}:C.snapshotRates(cfg());
  const method=s.cashCounted!=null?'counted':'direct';
  const hasExtra=!!(s.start||s.end||s.trips||s.incentives||s.tips||s.cashback||s.fee||s.tolls||s.parking||s.otherExp||s.notes);
  const areas=[...new Set(sessions.map(x=>x.area).filter(Boolean))];
  sheet(isNew?'Log GrabCar session':'Edit session',`<form id="sf" novalidate>
    ${fld('date','Date',s.date,'text','date')}${fld('onlineHours','Online hours',s.onlineHours??(s.start&&s.end?C.minutesBetween(s.start,s.end)/60:''))}
    <p class="formhint full">Confirm both odometer readings. Any gap stays unclassified.</p>
    ${fld('odoStart','Start odometer (km)',s.odoStart)}${fld('odoEnd','End odometer (km)',s.odoEnd)}
    ${fld('cashless','Wallet earnings (RM)',sen(s.cashless),'decimal','text','full')}
    <label class="full">Cash entry method<select name="cashmethod"><option value="direct" ${method==='direct'?'selected':''}>Enter cash fares</option>${formFloat>0||method==='counted'?`<option value="counted" ${method==='counted'?'selected':''}>Count cash including ${C.fmtRM(formFloat)} float</option>`:''}</select></label>
    <div id="cash-direct" class="full" ${method==='direct'?'':'hidden'}>${fld('cash','Cash fares (RM)',sen(s.cash))}</div>
    <div id="cash-counted" class="full" ${method==='counted'?'':'hidden'}>${fld('cashCounted','Cash counted (RM)',s.cashCounted==null?'':s.cashCounted/100)}<p class="formhint">Your float is automatically deducted.</p></div>
    <label class="full">Operating area <input name="area" list="areas" value="${esc(s.area)}" placeholder="e.g. Cheras"><datalist id="areas">${areas.map(a=>`<option value="${esc(a)}">`).join('')}</datalist></label>
    ${optional('Additional income & expenses',`
    ${fld('start','Start time',s.start,'text','time')}${fld('end','End time',s.end,'text','time')}
    ${fld('trips','Completed trips',s.trips,'numeric')}${fld('incentives','Extra incentives (RM)',sen(s.incentives))}
    ${fld('tips','Extra tips (RM)',sen(s.tips))}${s.cashback!=null&&s.cashback!==0?fld('cashback','Legacy session cashback (RM)',sen(s.cashback)):'<input type="hidden" name="cashback" value="0">'}
    ${fld('fee','Extra platform fees (RM)',sen(s.fee))}<label class="chk"><input type="checkbox" name="feeIncluded" ${s.feeIncluded?'checked':''}>Extra fee already deducted</label>
    ${fld('tolls','Unreimbursed tolls (RM)',sen(s.tolls))}${fld('parking','Parking (RM)',sen(s.parking))}
    ${fld('otherExp','Other expenses (RM)',sen(s.otherExp),'decimal','text','full')}
    <label class="full">Notes<textarea name="notes" rows="2">${esc(s.notes)}</textarea></label>
    <p class="formhint full">Only enter incentives or tips not included in wallet earnings. Record new cashback in Activity → Wallet.</p>`,hasExtra)}
    <div class="prev full" id="prev"></div>${actions('savesession',s.id,'delsession','Save session')}</form>`);
  const upd=()=>{
    const f=$('#sf').elements, counted=f.cashmethod.value==='counted';
    $('#cash-direct').hidden=counted; $('#cash-counted').hidden=!counted;
    f.cash.disabled=counted; f.cashCounted.disabled=!counted;
    const d=readForm(), c=C.sessionCalc(d,cfg());
    $('#prev').innerHTML=`<div class="previewhead"><span>Estimated profit</span><strong>${C.fmtRM(c.profit)}</strong></div><div class="previewrows"><span>Distance</span><b>${C.fmtNum(c.distance,0)} km</b><span>Earnings</span><b>${C.fmtRM(c.gross)}</b><span>Fuel & reserve</span><b>${C.fmtRM(c.fuel+c.reserve)}</b><span>Profit / hour · / km</span><b>${perHr(c.hours>0?c.profit/c.hours:null)} · ${perKm(c.profitPerKm)}</b></div>${formRates.rateBasis==='legacy-estimate'?'<p class="formhint">Historical costs are frozen estimates.</p>':''}`;
  };
  $('#sf').addEventListener('input',upd); $('#sf').addEventListener('change',upd); upd();
}
function readForm(){
  const g=n=>$('#sf').elements[n], v=n=>g(n)?.value??'', counted=v('cashmethod')==='counted';
  const cashCounted=counted&&v('cashCounted').trim()!==''?C.toSen(v('cashCounted')):null;
  return {date:v('date'),start:v('start'),end:v('end'),area:v('area').trim(),notes:v('notes').trim(),odoStart:C.num(v('odoStart')),odoEnd:C.num(v('odoEnd')),onlineHours:C.num(v('onlineHours')),trips:C.num(v('trips'))||0,
   cashless:C.toSen(v('cashless')),cash:counted?Math.max(0,(cashCounted??formFloat)-formFloat):C.toSen(v('cash')),cashCounted,floatUsed:formFloat,incentives:C.toSen(v('incentives')),tips:C.toSen(v('tips')),cashback:C.toSen(v('cashback')),fee:C.toSen(v('fee')),feeIncluded:g('feeIncluded').checked,tolls:C.toSen(v('tolls')),parking:C.toSen(v('parking')),otherExp:C.toSen(v('otherExp')),...formRates};
}

async function saveSession(id) {
  const d = readForm(), err = m => { $('#err').textContent = m; };
  if (!d.date) return err('Enter the session date.');
  if (d.odoStart == null || d.odoEnd == null) return err('Enter both odometer readings.');
  if (d.odoStart<0||d.odoEnd <= d.odoStart) return err('End odometer must be higher than a non-negative start odometer.');
  if (!!d.start !== !!d.end) return err('Enter both start and end time, or leave both blank.');
  if (d.onlineHours != null && (d.onlineHours < 0 || d.onlineHours > 24)) return err('Online hours must be between 0 and 24.');
  if (d.start && d.start===d.end) return err('Start and end times cannot be identical.');
  if (d.trips < 0 || !Number.isInteger(d.trips)) return err('Trips must be a whole non-negative number.');
  if ($('#sf').elements.cashmethod.value==='counted' && d.cashCounted==null) return err('Enter the cash amount counted.');
  if(d.onlineHours===0&&(d.cash+d.cashless)>0&&!confirm('Online hours are zero. Continue?'))return;
  if (d.onlineHours==null && !d.start && !confirm('Save without online hours? Profit per hour for this session will be unavailable.')) return;
  if (d.cashCounted != null) { if (d.cashCounted < formFloat) return err('Cash counted is less than your float. Check the amount.'); d.cash = C.floatCash(d.cashCounted, formFloat); }
  const clash = C.odoOverlap(C.usageRecords(sessions, trips), { ...d, id });
  if (clash) return err(`Odometer range overlaps the ${clash.kind} on ${fmtDate(clash.date)} (${clash.odoStart}–${clash.odoEnd} km). Correct the readings.`);
  const old = id ? sessions.find(s => s.id === id) : {};
  await put('grab_sessions', { ...old, ...d });
  await load(); closeSheet(); render(); toast('Session saved');
}

/* ---------- trip and fuel forms ---------- */


function openTrip(t) {
  t = t || { date: C.klToday(), odoStart: lastOdoAll(), driver: 'partner', purpose: 'partner_commute' };
  sheet(t.id ? 'Edit mileage' : 'Log other mileage', `<form id="tf" novalidate>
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
  if (d.odoStart<0||d.odoEnd <= d.odoStart) return err('End odometer must be higher than a non-negative start odometer.');
  const clash = C.odoOverlap(C.usageRecords(sessions, trips), { ...d, id });
  if (clash) return err(`Odometer range overlaps the ${clash.kind} on ${fmtDate(clash.date)} (${clash.odoStart}–${clash.odoEnd} km). Correct the readings.`);
  await put('vehicle_trips', { ...(id ? trips.find(x => x.id === id) : {}), ...d });
  await load(); closeSheet(); render(); toast('Trip saved');
}

function openFuel(x) {
  x=x||{date:C.klToday(),odo:lastOdoAll(),fuelType:S.fuelType};
  sheet(x.id?'Edit refuel':'Log refuel',`<form id="ff" novalidate>
    ${fld('date','Date',x.date,'text','date')}${fld('odo','Odometer (km)',x.odo)}
    ${fld('amount','Total paid (RM)',sen(x.amount),'decimal','text','full')}
    ${fld('price','Price per litre (RM)',x.pricePerL?+(x.pricePerL/100).toFixed(3):'')}${fld('litres','Litres',x.litres)}
    <p class="formhint full">Fill any two of amount, price and litres. The remaining value is calculated when you save.</p><p class="formhint full" id="fuelpreview"></p>
    ${selF('fill','Tank fill',x.fullTank===true?'full':x.fullTank===false?'partial':'',[['','Choose full or partial'],['full','Full tank'],['partial','Partial refill']],'full')}
    ${optional('Refuel details',`${selF('fuelType','Fuel type',x.fuelType||S.fuelType,[['RON95','RON95'],['RON97','RON97'],['Diesel','Diesel']])}${selF('payment','Payment',x.payment||'',[['','Not recorded'],['cash','Cash'],['card','Card'],['ewallet','E-wallet'],['other','Other']])}${fld('station','Petrol station',x.station,'text','text','full')}${fld('paidBy','Paid by',x.paidBy,'text','text','full')}<label class="full">Notes<textarea name="notes" rows="2">${esc(x.notes)}</textarea></label>`)}
    ${actions('savefuel',x.id,'delfuel','Save refuel')}</form>`);
  const preview=()=>{const f=$('#ff').elements,a=C.num(f.amount.value),p=C.num(f.price.value),l=C.num(f.litres.value);const el=$('#fuelpreview');if(!el)return;el.textContent=a>0&&p>0&&!l?'Calculated litres: '+C.fmtNum(a/p,3)+' L':a>0&&l>0&&!p?'Calculated price: RM'+C.fmtNum(a/l,3)+'/L':p>0&&l>0&&!a?'Calculated total: '+C.fmtRM(Math.round(p*l*100)):'';};
  $('#ff').addEventListener('input',preview);preview();
}

async function saveFuel(id) {
  const f = $('#ff').elements, err = m => { $('#err').textContent = m; };
  const date = f.date.value, odo = C.num(f.odo.value);
  let a = C.toSen(f.amount.value), p = (C.num(f.price.value) || 0) * 100, l = C.num(f.litres.value) || 0;
  if (!date) return err('Enter the refuel date.');
  if (!(odo > 0)) return err('Enter the odometer reading.');
  if (!['full','partial'].includes(f.fill.value)) return err('Choose full tank or partial refill.');
  if ((a > 0) + (p > 0) + (l > 0) < 2) return err('Enter at least two of: total paid, price per litre, litres.');
  if (!(l > 0)) l = a / p; else if (!(p > 0)) p = a / l; else if (!(a > 0)) a = Math.round(l * p);
  else if (Math.abs(l * p - a) > Math.max(10, a * 0.02)) return err(`Amount, price and litres do not match (${C.fmtNum(l, 2)} L × ${C.fmtRM(Math.round(p))} = ${C.fmtRM(Math.round(l * p))}). Check the numbers.`);
  if (l > 100) return err('Litres look too high. Check the number.');
  if (fuelLogs.find(o => o.id !== id && o.date === date && o.odo === odo)) return err('A refuel with this date and odometer already exists.');
  await put('fuel_logs', { ...(id ? fuelLogs.find(x => x.id === id) : {}), date, odo, station: f.station.value.trim(), fuelType: f.fuelType.value, payment: f.payment.value,
    amount: Math.round(a), pricePerL: Math.round(p * 10) / 10, litres: Math.round(l * 1000) / 1000, fullTank: f.fill.value==='full', paidBy: f.paidBy.value.trim(), notes: f.notes.value.trim() });
  await load(); closeSheet(); render(); toast('Refuel saved');
}

/* ---------- reports: profitability, maintenance, wallet ---------- */
function vReports(){
  return `${heading('Insights')}${tabs('reptab',repTab,[['profit','Profit'],['charts','Trends'],['budget','Budget'],['savings','Savings']])}${['budget','savings'].includes(repTab)?monthBar():filterBar()}${({profit:repProfit,charts:vCharts,budget:repBudget,savings:repSavings}[repTab]||repProfit)()}`;
}

function repProfit() {
  const r = range(), cf = cfg(), ss = inR(sessions, r), m = C.summarise(ss, cf), w = inR(wallet, r), adj = C.walletAdjust(w);
  const f = C.cashFlow(ss, inR(trips, r), inR(fuelLogs, r), inR(maint, r), w, S), rr = C.reserveReport(sessions, trips, maint, S), pct = C.fmtNum(f.share * 100, 0);
  const prof = m.profit + adj.net;
  return `<h2>1. Allocated cash flow</h2><div class="list">
  ${line('Earnings after recorded commission', C.fmtRM(f.gross))}${line('Platform fees', neg(f.fees))}${line('Tolls, parking, other', neg(f.direct))}
  ${line(`Fuel paid (${pct}% share)`, neg(f.fuelShare))}${line(`Maintenance paid (${pct}% share)`, neg(f.maintShare))}${S.allocateFixed ? line('Insurance and road tax share', neg(f.fixedShare)) : ''}
  ${line('Wallet cashback', C.fmtRM(f.cashback))}${line('Wallet deductions & cash-out fees', neg(f.deduction + f.cashoutFees))}${line('<b>Allocated cash flow (estimate)</b>', C.fmtRM(f.net), f.net < 0 ? 'neg' : '')}</div>
  <p class="mut">Fuel and maintenance paid are split by GrabCar's share of <b>recorded</b> kilometres (${pct}%). Not charged to GrabCar: ${C.fmtRM(f.otherPaid)} for non-GrabCar recorded use${S.allocateFixed ? '' : ', including insurance and road tax'}.</p>
  <h2>2. Estimated operational profit</h2><div class="list">
  ${line('Earnings after recorded commission', C.fmtRM(m.gross))}${line('Platform fees, tolls, parking, other', neg(m.feeDeducted + m.direct))}${line('Wallet cashback less deductions and fees', C.fmtRM(adj.net))}
  ${line('<b>Net before vehicle costs</b>', C.fmtRM(m.netBefore + adj.net))}${line(`Estimated fuel (saved session rates)`, neg(m.fuel))}${line('Maintenance reserve', neg(m.reserve))}
  ${line('<b>Estimated operational profit</b>', C.fmtRM(prof), prof < 0 ? 'neg' : '')}${line('Margin', m.gross > 0 ? C.fmtNum(prof / m.gross * 100) + '%' : '–')}
  ${line('Profit per km', perKm(m.km > 0 ? prof / m.km : null))}${line('Profit per hour', perHr(m.unknownHours===0&&m.hours > 0 ? prof / m.hours : null))}</div>
  <p class="mut">This view uses saved session rates and a maintenance reserve, not workshop bills. ${legacyCount()?legacyCount()+' historical sessions use frozen estimates from the upgrade or restore.':''}</p>
  <h2>3. Reserves and liabilities</h2><div class="list">
  ${line('Reserve accrued (this period)', C.fmtRM(m.reserve))}${line('Reserve balance (all time)', C.fmtRM(rr.balance), rr.balance < 0 ? 'neg' : '')}</div>
  <p class="mut">A positive balance is a calculated reserve surplus, not proof that funds were actually set aside. See Vehicle → Maintenance for details and reminders.</p>`;
}
function repMaint() {
  const r = range(), cf = cfg(), logs = inR(maint, r).sort((a, b) => b.date.localeCompare(a.date)), mt = C.maintTotals(logs), rr = C.reserveReport(sessions, trips, maint, S);
  const rem = C.reminders(maint, C.klToday(), currentOdo(), S.remindDays, S.remindKm), res = C.summarise(inR(sessions, r), cf).reserve;
  const remRows = rem.map(x => `<button class="item" data-act="editmaint" data-id="${esc(x.log.id)}"><span><b>${C.MAINT[x.cat]}</b><br><span class="mut">${x.why.join(', ')}</span></span><span class="r">${x.status === 'overdue' ? '<b class="neg">Overdue</b>' : x.status === 'soon' ? '<span class="tag">DUE SOON</span>' : '<span class="mut">OK</span>'}</span></button>`).join('');
  const row = x => `<button class="item" data-act="editmaint" data-id="${esc(x.id)}"><span><b>${fmtDate(x.date)}</b>${x.sample ? '<span class="tag">SAMPLE</span>' : ''}<br><span class="mut">${C.MAINT[x.category]}${x.workshop ? ', ' + esc(x.workshop) : ''}</span></span><span class="r"><b>${C.fmtRM(x.total)}</b><span class="sub">odo ${x.odo}</span></span></button>`;
  return `<button class="btn" style="margin:0 0 4px" data-act="addmaint">Log maintenance</button>
  <h2>Reminders</h2>${remRows ? `<div class="list">${remRows}</div>` : '<p class="mut">No reminders. Add a next service date or mileage when you log maintenance.</p>'}
  <h2>Reserve and actual spend</h2><div class="grid">${tile('Reserve accrued (period)', C.fmtRM(res))}${tile('Maintenance paid (period)', C.fmtRM(mt.wear))}
  ${tile('Reserve balance (all time)', C.fmtRM(rr.balance))}${tile('Insurance and road tax', C.fmtRM(mt.fixed))}</div>
  <p class="mut">Reserve is what profit sets aside per GrabCar km. Maintenance paid is the whole vehicle's wear-and-tear bills (all uses). The balance compares the reserve with GrabCar's ${C.fmtNum(rr.share * 100, 0)}% km share of those bills. Insurance and road tax are fixed costs, tracked separately.</p>
  <h2>Monthly costs</h2><div class="card">${G.barChart({labels:C.maintByMonth(logs).map(x=>x.key),series:[{name:"Wear & tear",values:C.maintByMonth(logs).map(x=>x.wear)},{name:"Fixed costs",values:C.maintByMonth(logs).map(x=>x.fixed)}],fmt:rmF,axis:rmS})}</div><h2>Records</h2>${logs.length ? `<div class="list">${logs.map(row).join('')}</div>` : '<div class="empty">No maintenance records in this period.</div>'}`;
}
function repWallet() {
  const r = range(), ss = inR(sessions, r), txs = inR(wallet, r).sort((a, b) => b.date.localeCompare(a.date)), bal = C.walletBalance(sessions, wallet);
  const cash = sumBy(ss, 'cash'), pay = sumBy(ss, 'cashless'), fares = cash + pay, share = v => fares > 0 ? C.fmtNum(v / fares * 100, 0) + '% of fares' : 'no fares yet';
  const weeks = C.walletWeekly(sessions, wallet, S.weekStart).filter(w => C.addDays(w.week, 6) >= r[0] && w.week <= r[1]);
  const co = txs.filter(t => t.type === 'cashout' && t.status !== 'pending'), cashed = sumBy(co, 'amount'), recv = co.reduce((a, t) => a + (t.received ?? t.amount), 0);
  const chk = wallet.filter(t => t.type === 'balance_check').sort((a, b) => b.date.localeCompare(a.date))[0], chkDiff = chk ? chk.amount - C.walletExpected(sessions, wallet, chk.date) : null;
  const legacy = wallet.filter(t => C.LEGACY_W.includes(t.type)).length;
  const wrow = w => `<div class="item"><span><b>Week of ${fmtDate(w.week)}</b><br><span class="mut">Cash ${C.fmtRM(w.cash)} (in hand), wallet net ${C.fmtRM(w.grabpay)}</span>
    <span class="sub">Into wallet ${C.fmtRM(w.credits)} (wallet net, incentives, tips, cashback)</span>
    <span class="sub">Out of wallet: deductions ${C.fmtRM(w.deductions)}, cash-outs ${C.fmtRM(w.cashout)}${w.pending ? ', pending ' + C.fmtRM(w.pending) : ''}</span>
    <span class="sub">Expected balance ${C.fmtRM(w.closing)}${w.check ? `, app showed ${C.fmtRM(w.check.actual)}` : ''}</span>
    ${w.feeWarn ? '<span class="sub neg">Session fees and wallet deductions both exist. Check they are not the same charge.</span>' : ''}</span>
    <span class="r">${w.status === 'none' ? '<span class="mut">No balance check</span>' : w.status === 'ok' ? '<b>Matches app</b>' : `<b class="neg">App is ${C.fmtRM(Math.abs(w.diff))} ${w.diff < 0 ? 'lower' : 'higher'}</b>`}</span></div>`;
  const trow = t => `<button class="item" data-act="editwallet" data-id="${esc(t.id)}"><span><b>${fmtDate(t.date)}</b>${t.sample ? '<span class="tag">SAMPLE</span>' : ''}<br><span class="mut">${C.WTYPES[t.type]}${t.status === 'pending' ? ', pending' : ''}</span></span><span class="r"><b>${C.fmtRM(t.amount)}</b>${t.type === 'cashout' && t.status !== 'pending' && t.received != null && t.received !== t.amount ? `<span class="sub">received ${C.fmtRM(t.received)}</span>` : ''}</span></button>`;
  return `<button class="btn" style="margin:0 0 4px" data-act="addwallet">Add wallet entry</button>
  <h2>How you were paid</h2>
  <div class="grid">${tile('Cash collected', C.fmtRM(cash), 'paid to you, not in wallet')}${tile('Wallet net earnings', C.fmtRM(pay), 'after Grab commission')}
  ${tile('Incentives', C.fmtRM(sumBy(ss, 'incentives')), 'entered separately')}${tile('Tips', C.fmtRM(sumBy(ss, 'tips')), 'entered separately')}${tile('Cashback', C.fmtRM(sumBy(ss, 'cashback')+C.walletAdjust(txs).cashback), 'credited separately or in legacy sessions')}${tile('Cash float', C.fmtRM(S.floatSen), 'your own money, not income')}</div>
  <p class="mut">Your end-of-day wallet figure is your net earnings, after Grab's commission. Enter it on each session as wallet net, and enter cash collected separately. Cash never enters the wallet. Because commission is already taken off, do not enter it again here. Record new cashback here on the credited date, even on non-driving days. Do not enter it twice. Your cash float is your own money for giving change and is never counted as income. Cash-outs only move money you already earned.</p>
  <h2>Grab wallet</h2>
  <div class="grid">${tile('Expected balance', C.fmtRM(bal.balance), 'from sessions and entries')}${tile('Pending cash-outs', C.fmtRM(bal.pending))}
  ${tile('Cashed out (period)', C.fmtRM(cashed))}${tile('Cash-out fees (recorded difference)', C.fmtRM(cashed - recv))}
  ${chk ? tile('Last balance check', Math.abs(chkDiff) <= 100 ? 'Matches' : C.fmtRM(chkDiff), Math.abs(chkDiff) <= 100 ? fmtDate(chk.date) : `app vs expected, ${fmtDate(chk.date)}`) : ''}</div>
  <p class="mut">Older cash-outs with unknown fee treatment are not charged automatically. Edit the entry to confirm whether the fee was already recorded.</p><p class="mut">To check your records, add a <b>balance check</b> with the balance shown in the Grab app. A difference means a missing session, deduction or cash-out. Add an <b>opening balance</b> if your wallet already held money when you started.</p>
  <h2>Weekly breakdown</h2>${weeks.length ? `<div class="list">${weeks.map(wrow).join('')}</div>` : '<div class="empty">No weeks in this period.</div>'}
  <h2>Wallet entries</h2>${txs.length ? `<div class="list">${txs.map(trow).join('')}</div>` : '<div class="empty">No wallet entries in this period.</div>'}
  ${legacy ? `<p class="mut">${legacy} older earning, incentive or cash-fare entries are no longer used, because those amounts now come from your sessions. You can delete them.</p>` : ''}`;
}

function openMaint(x) {
  x=x||{date:C.klToday(),odo:lastOdoAll(),category:'service'};
  sheet(x.id?'Edit maintenance':'Log maintenance',`<form id="mf" novalidate>
    ${fld('date','Date',x.date,'text','date')}${fld('odo','Odometer (km)',x.odo)}
    ${selF('category','Category',x.category,Object.entries(C.MAINT),'full')}
    ${fld('description','Description',x.description,'text','text','full')}${fld('total','Total cost (RM)',sen(x.total),'decimal','text','full')}
    ${optional('Service reminders & details',`${fld('nextOdo','Next service mileage (km)',x.nextOdo)}${fld('nextDate','Next service date',x.nextDate,'text','date')}${fld('workshop','Workshop',x.workshop,'text','text','full')}${fld('parts','Parts cost (RM)',sen(x.parts))}${fld('labour','Labour cost (RM)',sen(x.labour))}<label class="full">Notes<textarea name="notes" rows="2">${esc(x.notes)}</textarea></label>`,!!(x.nextOdo||x.nextDate))}
    ${actions('savemaint',x.id,'delmaint','Save record')}</form>`);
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
  await load(); closeSheet(); render(); toast('Maintenance saved');
}
const WHINT = { cashback: 'Cashback received (not already recorded)', cashout: 'Cash-out to bank (transfer, not income)', deduction: 'Other charge not already in your daily net (reduces profit)', opening: 'Opening wallet balance', balance_check: 'Balance check (what the Grab app shows)' };
function openWallet(x) {
  x=x||{date:C.klToday(),type:'cashout',status:'completed',feeAlreadyRecorded:false};
  const opts=Object.entries(WHINT);if(!WHINT[x.type])opts.push([x.type,C.WTYPES[x.type]||x.type]);
  sheet(x.id?'Edit wallet entry':'New wallet entry',`<form id="wf" novalidate>
    ${fld('date','Date',x.date,'text','date','full')}${selF('type','Transaction type',x.type,opts,'full')}
    ${fld('amount','Amount (RM)',x.amount==null?'':x.amount/100,'decimal','text','full')}
    <div class="full formgrid" id="cashoutdetails">${selF('status','Status',x.status||'completed',[['completed','Completed'],['pending','Pending']])}${fld('received','Amount received (RM)',x.received==null?'':x.received/100)}<label class="chk full"><input type="checkbox" name="feeAlreadyRecorded" ${x.feeAlreadyRecorded!==false?'checked':''}>Fee already recorded elsewhere (do not deduct twice)</label></div>
    <p class="formhint full" id="wallethelp">Record only amounts not already included in your driving sessions. Cash-outs are transfers, not income.</p>
    <label class="full">Notes<textarea name="notes" rows="2">${esc(x.notes)}</textarea></label>${actions('savewallet',x.id,'delwallet','Save entry')}</form>`);
  const update=()=>{const f=$('#wf').elements;const co=f.type.value==='cashout';$('#cashoutdetails').hidden=!co;f.received.disabled=!co||f.status.value==='pending';f.feeAlreadyRecorded.disabled=!co;};
  $('#wf').addEventListener('change',update);update();
}

async function saveWallet(id) {
  const f = $('#wf').elements, err = m => { $('#err').textContent = m; };
  const d = { date: f.date.value, type: f.type.value, status: f.status.value, amount: C.toSen(f.amount.value), received: f.received.value.trim()===''?null:C.toSen(f.received.value), feeAlreadyRecorded:f.feeAlreadyRecorded.checked, notes: f.notes.value.trim() };
  if (!d.date) return err('Enter the date.');
  if (d.type === 'balance_check' ? f.amount.value.trim() === '' : !(d.amount > 0)) return err(d.type === 'balance_check' ? 'Enter the balance shown in the Grab app.' : 'Enter an amount above zero.');
  if(d.type==='cashback'&&sessions.some(x=>x.date===d.date&&x.cashback===d.amount)&&!confirm('A session already records the same cashback on this date. Add another separate credit?'))return;
  if (d.type === 'cashout') { if (d.status === 'pending') d.received = null; else if (d.received == null) d.received = d.amount; if (d.received > d.amount) return err('Amount received cannot exceed the cash-out amount.'); }
  else { d.received = null; d.status = 'completed'; d.feeAlreadyRecorded = true; }
  if (wallet.find(o => o.id !== id && o.date === d.date && o.type === d.type && o.amount === d.amount && o.status === d.status)) return err('This looks like a duplicate of an existing entry.');
  await put('wallet_transactions', { ...(id ? wallet.find(x => x.id === id) : {}), ...d });
  await load(); closeSheet(); render(); toast('Wallet entry saved');
}

/* ---------- personal finance: budget and savings ---------- */
async function seedFinance() {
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
  const item = c => `<div class="irow"><button class="main" data-act="editcommit" data-id="${esc(c.id)}"><span>${esc(c.name)}${c.active === false ? '<span class="tag">PAUSED</span>' : ''}</span><b>${C.fmtRM(c.amount)}</b></button><button class="x" data-act="rmitem" data-id="${esc(c.id)}" aria-label="Remove ${esc(c.name)}">✕</button></div>`;
  const card = k => { const sav = k.actual != null, left = k.target - (sav ? k.actual : k.planned);
    const status = sav ? (left > 0 ? `<b>${C.fmtRM(left)} to go</b>` : '<b>Target met</b>') : left >= 0 ? `<b>${C.fmtRM(left)} left</b>` : `<b class="neg">${C.fmtRM(-left)} over</b>`;
    return `<div class="list" style="margin-bottom:12px"><button class="item" data-act="editcat" data-id="${esc(k.cat.id)}"><span><b>${esc(k.cat.name)}</b><br><span class="mut">${C.fmtNum(k.cat.percent, 0)}% = ${C.fmtRM(k.target)}</span>
      ${k.planned ? `<span class="sub">Planned items ${C.fmtRM(k.planned)}</span>` : ''}${sav ? `<span class="sub">Saved this month ${C.fmtRM(k.actual)}</span>` : ''}</span><span class="r">${status}</span></button>
      ${k.items.map(item).join('')}<button class="item add" data-act="additem" data-cat="${esc(k.cat.id)}">+ Add item</button></div>`; };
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
  <details class="card"><summary>Compare current and future plans</summary><div class="list">
  <div class="item" style="min-height:44px"><span>Total items</span><span class="r"><b>${C.fmtRM(cur.total)} → ${C.fmtRM(fut.total)}</b></span></div>
  <div class="item" style="min-height:44px"><span>Free after items</span><span class="r"><b>${C.fmtRM(a.free)} → ${C.fmtRM(b.free)}</b></span></div>
  <div class="item" style="min-height:44px"><span>GrabCar needed for target</span><span class="r"><b>${C.fmtRM(a.needed)} → ${C.fmtRM(b.needed)}</b></span></div></div>
  </details><p class="mut">Housing cashback is never counted as income or savings. Record it in Savings so it stays visible but excluded.</p>`;
}
function repSavings() {
  const r = C.monthRange(finMonth), mo = inR(savings, r), sm = C.savingsTotals(mo), all_ = C.savingsTotals(savings), tgt = S.savingsTargetSen, p = tgt > 0 ? sm.available / tgt * 100 : null;
  const row = x => `<button class="item" data-act="editsaving" data-id="${esc(x.id)}"><span><b>${fmtDate(x.date)}</b>${x.sample ? '<span class="tag">SAMPLE</span>' : ''}<br><span class="mut">${C.STYPES[x.type]}${x.notes ? ', ' + esc(x.notes) : ''}</span></span><span class="r"><b class="${x.type === 'withdrawal' ? 'neg' : ''}">${x.type === 'withdrawal' ? '-' : ''}${C.fmtRM(x.amount)}</b></span></button>`;
  return `<button class="btn" style="margin:0 0 6px" data-act="addsaving">Add savings transaction</button>
  <div class="grid">${tile('Available savings', C.fmtRM(all_.available), 'all time')}${tile('Saved this month', C.fmtRM(sm.available))}
  ${tile('Monthly target', C.fmtRM(tgt))}${tile('Progress', p == null ? '–' : C.fmtNum(p, 0) + '%')}
  ${tile('Emergency fund', C.fmtRM(all_.emergency), 'all time')}${tile('Housing cashback', C.fmtRM(all_.cashbackExcluded), 'excluded from savings')}</div>
  ${p == null ? '' : `<div class="bar" style="margin-top:12px"><span>${C.fmtRM(sm.available)} of ${C.fmtRM(tgt)}</span><span>${C.fmtNum(p, 0)}%</span><i style="width:${Math.min(100, Math.max(0, p))}%"></i></div>`}
  <p class="mut">Savings are what you actually set aside: long-term, short-term and emergency contributions less withdrawals. Housing cashback is recorded but never counted as income or savings.</p>
  <h2>Savings trend</h2><div class="card">${G.barChart({labels:C.savingsByMonth(savings).slice(-12).map(x=>x.key),series:[{name:"Net savings",values:C.savingsByMonth(savings).slice(-12).map(x=>x.net)}],fmt:rmF,axis:rmS})}</div><h2>Transactions</h2>${mo.length ? `<div class="list">${mo.sort((a, b) => b.date.localeCompare(a.date)).map(row).join('')}</div>` : '<div class="empty">No savings transactions this month.</div>'}`;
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
  await load(); closeSheet(); render(); toast('Item saved');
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
  await load(); closeSheet(); render(); toast('Category saved');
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
  await load(); closeSheet(); render(); toast('Savings saved');
}

/* ---------- charts and report export ---------- */
const rmS = v => { if (v == null) return ''; const r = v / 100, a = Math.abs(r); return (r < 0 ? '-' : '') + 'RM' + (a >= 1000 ? (a / 1000).toFixed(1) + 'k' : a >= 10 ? a.toFixed(0) : a.toFixed(2)); };
const rmF = v => v == null ? '–' : C.fmtRM(Math.round(v));
const plabel = (k, g) => g === 'month' ? new Date(k + '-01T00:00:00Z').toLocaleDateString('en-MY', { month: 'short', year: '2-digit', timeZone: 'UTC' }) : k.slice(8) + '/' + k.slice(5, 7);
const METRICS={profit:['Net profit','profit'],gross:['Earnings','gross'],profitPerHr:['Profit/hour','profitPerHr'],profitPerKm:['Profit/km','profitPerKm']};
function reportData(){
  const r=range(),cf=cfg(); let ss=inR(sessions,r);if(chart.area)ss=ss.filter(x=>(x.area||'')===chart.area);
  return {r,cf,ss,series:C.periodSeries(ss,chart.area?[]:inR(wallet,r),cf,chart.gran,S.weekStart)};
}
function vCharts(){
 const {r,cf,ss,series}=reportData(),recent=series.slice(-30),labels=recent.map(p=>plabel(p.key,chart.gran)),m=C.summarise(ss,cf),adj=chart.area?{net:0,cashback:0}:C.walletAdjust(inR(wallet,r)),profit=m.profit+adj.net;
 const days=new Set(ss.map(x=>x.date)).size,areas=[...new Set(sessions.map(x=>x.area).filter(Boolean))].sort();
 const ar=C.byArea(inR(sessions,r),cf),wd=C.byWeekday(ss,cf),metric=METRICS[chart.metric]||METRICS.profit;
 const chip=(act,key,val,label,on)=>`<button class="chip ${on?'on':''}" data-act="${act}" data-${key}="${val}" aria-pressed="${on}">${label}</button>`;
 return `<label class="area-filter">Operating area<select id="carea"><option value="">All areas</option>${areas.map(a=>`<option value="${esc(a)}" ${chart.area===a?'selected':''}>${esc(a)}</option>`).join('')}</select></label>
 <div class="grid">${tile('Earnings',C.fmtRM(m.gross+adj.cashback))}${tile('Estimated profit',C.fmtRM(profit))}${tile('Avg. profit / driving day',days?C.fmtRM(Math.round(profit/days)):'–')}${tile('Net / hour',perHr(m.unknownHours===0&&m.hours?profit/m.hours:null))}</div>
 <h2>Earnings & profitability trend</h2><div class="chips">${['day','week','month'].map(g=>chip('chgran','g',g,{day:'Daily',week:'Weekly',month:'Monthly'}[g],chart.gran===g)).join('')}</div>
 <label>Metric<select id="chartmetric">${Object.entries(METRICS).map(([k,[l]])=>`<option value="${k}" ${chart.metric===k?'selected':''}>${l}</option>`).join('')}</select></label>
 <div class="card">${G.barChart({labels,series:[{name:metric[0],values:recent.map(p=>p[metric[1]])}],fmt:rmF,axis:rmS})}</div>
 <h2>Operating areas · net profit per hour</h2>
 ${ar.length?`<div class="list">${ar.map(a=>`<div class="item"><span><b>${esc(a.area)}</b><span class="sub">${a.n} session${a.n===1?'':'s'} · ${C.fmtNum(a.km,0)} km · ${perKm(a.profitPerKm)} net</span></span><b>${perHr(a.profitPerHr)}</b></div>`).join('')}</div>`:'<p class="mut">No area data yet.</p>'}
 <h2>Day of week · average profit</h2><div class="card">${G.barChart({labels:wd.filter(x=>x.days).map(x=>x.label+' ('+x.days+')'),series:[{name:'Profit',values:wd.filter(x=>x.days).map(x=>x.avgProfit)}],fmt:rmF,axis:rmS})}</div>
 <p class="mut">Area and weekday comparisons use session profit only, excluding standalone wallet adjustments that cannot be attributed to a driving session. Sample sizes: sessions or driving days.</p>
 <button class="btn alt" data-act="csvreport">Export this report (CSV)</button>`;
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
    if (!confirm(`Replace ALL current data with this backup (${d.grab_sessions.length} sessions, exported ${String(d.exportedAt||'unknown').slice(0, 10)})? This cannot be undone. Keep a copy of your current backup.`)) return;
    const st=d.application_settings.find(x=>x.id==='main');
    const restoredSettings={...DEFAULTS,...st};
    d.grab_sessions=d.grab_sessions.map(x=>Number.isFinite(x.fuelRateSenPerKm)&&Number.isFinite(x.reserveRateSenPerKm)?x:{...x,...C.legacyRates(x,restoredSettings,d.fuel_logs),rateBasis:'legacy-estimate'});
    await replaceAll(d); S=restoredSettings;
    await seedFinance(); applyTheme(); await load(); await freezeLegacyRates(); render(); toast('Backup restored');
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
  await load(); await freezeLegacyRates(); render(); toast('Sample data loaded');
}

/* ---------- events ---------- */
function validateNumericForm(form){
  if(!form)return true;
  const err=form.querySelector('#err');
  for(const input of form.querySelectorAll('input[inputmode="decimal"],input[inputmode="numeric"]')){
    if(input.disabled||!input.value.trim())continue;
    const n=C.num(input.value), allowNegative=form.id==='wf'&&input.name==='amount'&&form.elements.type.value==='balance_check';
    if(n==null||(!allowNegative&&n<0)|| (input.inputMode==='numeric'&&!Number.isInteger(n))){
      const msg='Enter a valid '+(allowNegative?'number':'non-negative number')+' for '+(input.closest('label')?.textContent.trim()||input.name)+'.';
      if(err)err.textContent=msg;else toast(msg);
      const details=input.closest('details');if(details)details.open=true;
      input.focus();return false;
    }
  }
  return true;
}
let saving=false;
document.addEventListener('click', async e => {
  const tip = e.target.closest('[data-tip]'); if (tip) { tip.closest('.chart').querySelector('.cap').textContent = tip.dataset.tip; return; }
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act; if (a === 'nav' || a === 'saveset' || a === 'savesession' || a === 'savetrip' || a === 'savefuel' || a === 'savemaint' || a === 'savewallet' || a === 'savecommit' || a === 'savecat' || a === 'savesaving') e.preventDefault();
  if(a.startsWith('save')&&!validateNumericForm(b.closest('form')))return;
  if(a.startsWith('save')&&saving)return;
  if(a.startsWith('save')){saving=true;b.disabled=true;}
  try {
  if (a === 'nav') { view = b.dataset.v; render(); }
  else if(a==='activitytab'){activityTab=b.dataset.t;render();}
  else if(a==='vehicletab'){vehicleTab=b.dataset.t;render();}
  else if(a==='gosavings'){view='reports';repTab='savings';render();}
  else if(a==='fillgap'){openTrip({date:b.dataset.date,odoStart:+b.dataset.from,odoEnd:+b.dataset.to,driver:'other',purpose:'unclassified'});}
  else if(a==='csvmenu'){const key=$('#exportkind').value,d=datasets({sessions,trips,fuelLogs,maint,wallet,commits,cats,savings},C,cfg())[key]; if(await saveFile(`driveledger-${key}-${C.klToday()}.csv`,toCSV(d.cols,d.rows),'text/csv'))toast('CSV exported');}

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
  else if (a === 'savecommit') await saveCommit(b.dataset.id || null);
  else if (a === 'rmitem') { if (confirm('Remove this item?')) { await del('financial_commitments', b.dataset.id); await load(); render(); toast('Item removed'); } }
  else if (a === 'addcat') openCat();
  else if (a === 'editcat') openCat(cats.find(x => x.id === b.dataset.id));
  else if (a === 'savecat') await saveCat(b.dataset.id || null);
  else if (a === 'delcat') {
    const n = commits.filter(c => C.catOf(c, cats)?.id === b.dataset.id).length;
    if (n) alert(`This category still has ${n} item${n > 1 ? 's' : ''} across your scenarios. Remove or move them first.`);
    else if (confirm('Remove this category?')) { await del('budget_categories', b.dataset.id); await load(); closeSheet(); render(); toast('Category removed'); }
  }
  else if (a === 'addsaving') openSaving();
  else if (a === 'editsaving') openSaving(savings.find(x => x.id === b.dataset.id));
  else if (a === 'savesaving') await saveSaving(b.dataset.id || null);
  else if (a === 'delcommit' || a === 'delsaving') { if (confirm('Delete this record? This cannot be undone.')) { await del(a === 'delcommit' ? 'financial_commitments' : 'savings_transactions', b.dataset.id); await load(); closeSheet(); render(); toast('Deleted'); } }
  else if (a === 'editmaint') openMaint(maint.find(x => x.id === b.dataset.id));
  else if (a === 'addwallet') openWallet();
  else if (a === 'editwallet') openWallet(wallet.find(x => x.id === b.dataset.id));
  else if (a === 'savemaint') await saveMaint(b.dataset.id || null);
  else if (a === 'savewallet') await saveWallet(b.dataset.id || null);
  else if (a === 'delmaint' || a === 'delwallet') { if (confirm('Delete this record? This cannot be undone.')) { await del(a === 'delmaint' ? 'maintenance_logs' : 'wallet_transactions', b.dataset.id); await load(); closeSheet(); render(); toast('Deleted'); } }
  else if (a === 'reptab') { repTab = b.dataset.t; render(); }
  else if (a === 'gomaint') { view = 'vehicle'; vehicleTab = 'maint'; render(); }
  else if (a === 'editfuel') openFuel(fuelLogs.find(x => x.id === b.dataset.id));
  else if (a === 'savetrip') await saveTrip(b.dataset.id || null);
  else if (a === 'savefuel') await saveFuel(b.dataset.id || null);
  else if (a === 'deltrip' || a === 'delfuel') { if (confirm('Delete this record? This cannot be undone.')) { await del(a === 'deltrip' ? 'vehicle_trips' : 'fuel_logs', b.dataset.id); await load(); closeSheet(); render(); toast('Deleted'); } }
  else if (a === 'close') closeSheet();
  else if (a === 'savesession') await saveSession(b.dataset.id || null);
  else if (a === 'delsession') { if (confirm('Delete this session? This cannot be undone.')) { await del('grab_sessions', b.dataset.id); await load(); closeSheet(); render(); toast('Session deleted'); } }
  else if (a === 'saveset') {
    const g = n => $('#setf').elements[n].value; if(!(C.num(g('kmPerL'))>0)||!(C.num(g('price'))>0)){toast('Fuel efficiency and price must be above zero');return;} const pos = (v, d) => (C.num(v) > 0 ? C.num(v) : d);
    S = { ...S, reserveSenPerKm: Math.max(0, Math.round((C.num(g('reserve')) || 0) * 100)), kmPerL: pos(g('kmPerL'), S.kmPerL), fuelSenPerL: Math.round(pos(g('price'), S.fuelSenPerL / 100) * 100),
      fuelType:g('fuelType'), weekStart: +g('ws'), useMeasured: g('fb') === '1', allocateFixed: g('af') === '1', remindDays: Math.round(pos(g('rd'), 30)), remindKm: Math.round(pos(g('rk'), 500)), salarySen: Math.round((C.num(g('sal')) || 0) * 100), savingsTargetSen: Math.round((C.num(g('tgt')) || 0) * 100), grabMode: g('gm'), grabPlanSen: Math.round((C.num(g('gp')) || 0) * 100), floatSen: Math.max(0, Math.round((C.num(g('fl')) || 0) * 100)), theme: g('theme'), backupRemindDays: Math.round(pos(g('remind'), 7)) };
    await put('application_settings', S); applyTheme(); render(); toast('Settings saved');
  }
  else if (a === 'export') await exportBackup();
  else if (a === 'import') $('#file').click();
  else if (a === 'sample') {b.disabled=true;try{await loadSample();}finally{b.disabled=false;}}
  else if (a === 'rmsample') { if (confirm('Remove all sample records? Your real records will be retained.')) { for (const [st, arr] of [['grab_sessions', sessions], ['vehicle_trips', trips], ['fuel_logs', fuelLogs], ['maintenance_logs', maint], ['wallet_transactions', wallet], ['savings_transactions', savings]]) for (const x of arr.filter(x => x.sample)) await del(st, x.id); await load(); render(); toast('Sample data removed'); } }
  else if (a === 'reset') {
    if (confirm('Erase ALL DriveLedger data on this device? Export a backup first if unsure.') && confirm('Final confirmation: erase everything?')) {
      for (const s of ['grab_sessions', 'vehicle_trips', 'fuel_logs', 'maintenance_logs', 'wallet_transactions', 'financial_commitments', 'budget_categories', 'savings_transactions']) await clear(s);
      S = { ...DEFAULTS }; await put('application_settings', S); await seedFinance(); applyTheme(); await load(); render(); toast('All data erased');
    }
  }
  } catch(err){console.error(err);toast('Action failed. Check records before retrying.');const box=$('#err');if(box)box.textContent=err.message||'Unable to save.';} finally {if(a.startsWith('save')){saving=false;b.disabled=false;}}
});
document.addEventListener('change', e => {
  if (e.target.id === 'file' && e.target.files[0]) { importBackup(e.target.files[0]); e.target.value = ''; }
  if(e.target.id==='period'){filter.key=e.target.value;render();}
  if(e.target.id==='chartmetric'){chart.metric=e.target.value;render(true);}
  if(e.target.id==='activitytype'){activityType=e.target.value;render(true);}
  if(e.target.id==='activityq'){activityQuery=e.target.value;render(true);}
  if (e.target.id === 'carea') { chart.area = e.target.value; render(); }
  if (e.target.id === 'cpurp') { chart.purpose = e.target.value; render(); }
  if (e.target.id === 'cf') { filter.from = e.target.value; render(); }
  if (e.target.id === 'ct') { filter.to = e.target.value; render(); }
});
document.addEventListener('submit', e=>{e.preventDefault();const b=e.target.querySelector('button[type="submit"]');if(b&&!b.disabled)b.click();});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('#sheet'))closeSheet();});
init().catch(err=>{$('#main').innerHTML='<div class="card"><h1>Unable to open DriveLedger</h1><p>Your records have not been reset. Try reloading or check device storage.</p><p class="err">'+esc(err.message)+'</p></div>';console.error(err);});

