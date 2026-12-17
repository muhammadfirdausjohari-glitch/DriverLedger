import { openDB, all, put, del, clear, replaceAll, dumpAll, DB_VERSION } from './db.js';
import * as C from './calc.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DEFAULTS = { id: 'main', reserveSenPerKm: 8, kmPerL: 20, fuelSenPerL: 205, weekStart: 1, theme: 'auto', lastBackup: null, backupRemindDays: 7 };
let S = { ...DEFAULTS }, sessions = [], view = 'dashboard', filter = { key: 'month', from: '', to: '' };

async function load() { sessions = (await all('grab_sessions')).sort((a, b) => (b.date + (b.start || '')).localeCompare(a.date + (a.start || ''))); }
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
  const v = { dashboard: vDash, trips: vTrips, settings: vSet }[view];
  $('#main').innerHTML = v ? v() : vSoon(view);
  window.scrollTo(0, 0);
}
const vSoon = v => { const [t, d] = { fuel: ['Fuel', 'Refill logging, km/L from full-tank readings and fuel cost split by mileage arrive in Phase 2.'], reports: ['Reports', 'Charts, breakdowns and CSV export arrive in Phase 5.'] }[v]; return `<h1>${t}</h1><div class="empty">${d}</div>`; };

const tile = (l, v) => `<div class="tile"><span class="mut">${l}</span><b>${v}</b></div>`;
const perKm = v => v == null ? '–' : C.fmtRM(Math.round(v)) + '/km';
const perHr = v => v == null ? '–' : C.fmtRM(Math.round(v)) + '/h';

function vDash() {
  const t = C.klToday(), r = C.rangeFor(filter.key, t, S.weekStart, filter);
  const m = C.summarise(sessions.filter(s => s.date >= r[0] && s.date <= r[1]), S);
  const td = C.summarise(sessions.filter(s => s.date === t), S);
  const chips = [['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['lastMonth', 'Last month'], ['year', 'This year'], ['custom', 'Custom']]
    .map(([k, l]) => `<button class="chip ${filter.key === k ? 'on' : ''}" data-act="filter" data-k="${k}">${l}</button>`).join('');
  const custom = filter.key === 'custom' ? `<form style="margin-bottom:12px"><label>From<input type="date" id="cf" value="${filter.from}"></label><label>To<input type="date" id="ct" value="${filter.to}"></label></form>` : '';
  const stale = sessions.length && (!S.lastBackup || (Date.now() - new Date(S.lastBackup)) / 864e5 > S.backupRemindDays);
  return `<h1>DriveLedger</h1>
  ${stale ? `<div class="note">${S.lastBackup ? 'Last backup was more than ' + S.backupRemindDays + ' days ago.' : 'You have not made a backup yet.'} <a href="#" data-act="nav" data-v="settings" style="color:inherit;font-weight:700">Back up now</a></div>` : ''}
  <div class="chips">${chips}</div>${custom}
  ${sessions.length ? '' : `<div class="empty">No sessions yet. Log your first GrabCar session, or load sample data in Settings to explore.</div>`}
  <div class="hero"><span>Estimated net profit</span><div class="big">${C.fmtRM(m.profit)}</div>
    <div class="row"><span>Gross ${C.fmtRM(m.gross)}</span><span>Margin ${m.margin == null ? '–' : C.fmtNum(m.margin) + '%'}</span><span>Today ${C.fmtRM(td.gross)}</span></div></div>
  <div class="grid">
    ${tile('Net before vehicle costs', C.fmtRM(m.netBefore))}${tile('Completed trips', m.trips)}
    ${tile('Online hours', C.fmtNum(m.hours))}${tile('GrabCar km', C.fmtNum(m.km))}
    ${tile('Gross per km', perKm(m.grossPerKm))}${tile('Gross per hour', perHr(m.grossPerHr))}
    ${tile('Profit per km', perKm(m.profitPerKm))}${tile('Sessions', m.n)}
    ${tile('Fuel (estimated)', C.fmtRM(m.fuel))}${tile('Maintenance reserve', C.fmtRM(m.reserve))}
  </div>
  <p class="mut" style="margin-top:14px">Fuel and maintenance are estimates from your Settings rates. Actual fuel and workshop records arrive in Phases 2 and 3. Total vehicle mileage will include non-Grab trips from Phase 2.</p>
  <button class="btn" data-act="add">Log GrabCar session</button>`;
}

function vTrips() {
  const rows = sessions.map(s => { const c = C.sessionCalc(s, S); return `<button class="item" data-act="edit" data-id="${s.id}">
    <span><b>${C.fmtDate(s.date)}</b>${s.sample ? '<span class="tag">SAMPLE</span>' : ''}<br><span class="mut">${esc(s.area || 'No area')} · ${C.fmtNum(c.distance)} km · ${s.trips || 0} trips</span></span>
    <span class="r"><b>${C.fmtRM(c.gross)}</b><br><span class="mut ${c.profit < 0 ? 'neg' : ''}">profit ${C.fmtRM(c.profit)}</span></span></button>`; }).join('');
  return `<h1>GrabCar sessions</h1><button class="btn" style="margin:0 0 14px" data-act="add">Log GrabCar session</button>
  ${rows ? `<div class="list">${rows}</div>` : '<div class="empty">No sessions yet. Tap “Log GrabCar session” to add one.</div>'}`;
}

function vSet() {
  const sel = (v, o) => o.map(([k, l]) => `<option value="${k}" ${String(v) === String(k) ? 'selected' : ''}>${l}</option>`).join('');
  const hasSample = sessions.some(s => s.sample);
  return `<h1>Settings</h1>
  <form id="setf"><label>Maintenance reserve (RM per km)<input name="reserve" inputmode="decimal" value="${S.reserveSenPerKm / 100}"></label>
  <label>Fuel efficiency (km per L)<input name="kmPerL" inputmode="decimal" value="${S.kmPerL}"></label>
  <label>Petrol price (RM per L)<input name="price" inputmode="decimal" value="${S.fuelSenPerL / 100}"></label>
  <label>Week starts on<select name="ws">${sel(S.weekStart, [[1, 'Monday'], [0, 'Sunday']])}</select></label>
  <label>Appearance<select name="theme">${sel(S.theme, [['auto', 'Match iPhone'], ['light', 'Light'], ['dark', 'Dark']])}</select></label>
  <label>Backup reminder (days)<input name="remind" inputmode="numeric" value="${S.backupRemindDays}"></label>
  <button class="btn full" type="submit" data-act="saveset">Save settings</button></form>
  <h2>Backup and restore</h2>
  <p class="mut">Last backup: ${S.lastBackup ? new Date(S.lastBackup).toLocaleString('en-MY', { timeZone: 'Asia/Kuala_Lumpur' }) : 'never'}. Data lives only on this device. Safari can clear it if you delete website data or reset the phone, so keep backups.</p>
  <button class="btn" data-act="export">Export JSON backup</button><button class="btn alt" data-act="import">Restore from JSON backup</button>
  <h2>Sample data</h2>
  <button class="btn alt" data-act="sample" ${sessions.length ? 'disabled style="opacity:.5"' : ''}>Load sample data</button>
  ${hasSample ? '<button class="btn alt" data-act="rmsample">Remove all sample data</button>' : ''}
  <p class="mut">${sessions.length && !hasSample ? 'Sample data can only be loaded when there are no sessions.' : 'Sample records are tagged SAMPLE and can be removed in one tap.'}</p>
  <h2>Danger zone</h2><button class="btn danger" data-act="reset">Erase all data on this device</button>
  <p class="mut">DriveLedger schema v${DB_VERSION}. Nothing is ever sent off this device.</p>`;
}

/* ---------- session form ---------- */
const sen = v => v ? v / 100 : '';
const lastOdo = () => sessions.reduce((m, s) => Math.max(m, s.odoEnd || 0), 0) || '';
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
  const upd = () => { const c = C.sessionCalc(readForm(), S); $('#prev').innerHTML = `Distance ${C.fmtNum(c.distance)} km · Duration ${c.minutes == null ? '–' : C.fmtNum(c.minutes / 60)} h<br>Gross ${C.fmtRM(c.gross)} · Net before vehicle ${C.fmtRM(c.netBefore)}<br>Fuel est. ${C.fmtRM(c.fuel)} · Reserve ${C.fmtRM(c.reserve)}<br><b>Profit ${C.fmtRM(c.profit)}</b> · ${perKm(c.grossPerKm)} · ${perHr(c.grossPerHr)}`; };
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
  const clash = C.odoOverlap(sessions, { ...d, id });
  if (clash) return err(`Odometer range overlaps the session on ${C.fmtDate(clash.date)} (${clash.odoStart}–${clash.odoEnd} km). Correct the readings.`);
  const old = id ? sessions.find(s => s.id === id) : {};
  await put('grab_sessions', { ...old, ...d });
  await load(); $('#sheet').remove(); render(); toast('Session saved');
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
  const t = C.klToday(); let odo = 45000;
  for (let i = 14; i >= 1; i--) {
    if (i % 6 === 0) continue; // partner's rest/commute pattern placeholder
    const k = (i * 7919) % 17, km = 150 + k * 4, cashless = 5200 + k * 130, cash = 1200 + (k % 5) * 160;
    await put('grab_sessions', { sample: true, date: C.addDays(t, -i), start: '07:00', end: '16:30', odoStart: odo, odoEnd: odo + km, onlineHours: 8 + (k % 3) * .5,
      trips: 16 + k % 6, cashless, cash, incentives: k % 4 === 0 ? 1000 : 0, tips: k % 3 * 100, fee: 0, feeIncluded: true, tolls: k % 5 === 0 ? 350 : 0, parking: 0, otherExp: 0, area: ['KLCC', 'Bangsar', 'Mid Valley', 'Petaling Jaya'][k % 4], notes: 'Sample record' });
    odo += km + 12;
  }
  await load(); render(); toast('Sample data loaded');
}

/* ---------- events ---------- */
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act; if (a === 'nav' || a === 'saveset' || a === 'savesession') e.preventDefault();
  if (a === 'nav') { view = b.dataset.v; render(); }
  else if (a === 'filter') { filter.key = b.dataset.k; render(); }
  else if (a === 'add') openForm();
  else if (a === 'edit') openForm(sessions.find(s => s.id === b.dataset.id));
  else if (a === 'close') $('#sheet').remove();
  else if (a === 'savesession') saveSession(b.dataset.id || null);
  else if (a === 'delsession') { if (confirm('Delete this session? This cannot be undone.')) { await del('grab_sessions', b.dataset.id); await load(); $('#sheet').remove(); render(); toast('Session deleted'); } }
  else if (a === 'saveset') {
    const g = n => $('#setf').elements[n].value, pos = (v, d) => (C.num(v) > 0 ? C.num(v) : d);
    S = { ...S, reserveSenPerKm: Math.max(0, Math.round((C.num(g('reserve')) || 0) * 100)), kmPerL: pos(g('kmPerL'), S.kmPerL), fuelSenPerL: Math.round(pos(g('price'), S.fuelSenPerL / 100) * 100),
      weekStart: +g('ws'), theme: g('theme'), backupRemindDays: Math.round(pos(g('remind'), 7)) };
    await put('application_settings', S); applyTheme(); render(); toast('Settings saved');
  }
  else if (a === 'export') exportBackup();
  else if (a === 'import') $('#file').click();
  else if (a === 'sample') loadSample();
  else if (a === 'rmsample') { if (confirm('Remove all sample sessions?')) { for (const s of sessions.filter(s => s.sample)) await del('grab_sessions', s.id); await load(); render(); toast('Sample data removed'); } }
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
