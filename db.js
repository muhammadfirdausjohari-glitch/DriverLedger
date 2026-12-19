export const DB_VERSION = 2;
export const STORES = ['vehicles', 'grab_sessions', 'vehicle_trips', 'fuel_logs', 'maintenance_logs', 'wallet_transactions', 'financial_commitments', 'budget_categories', 'savings_transactions', 'application_settings'];
const NUMERIC = {
  grab_sessions:['odoStart','odoEnd','onlineHours','trips','cashless','cash','cashCounted','floatUsed','incentives','tips','cashback','fee','tolls','parking','otherExp','fuelRateSenPerKm','reserveRateSenPerKm'],
  vehicle_trips:['odoStart','odoEnd'],fuel_logs:['odo','amount','pricePerL','litres'],maintenance_logs:['odo','parts','labour','total','nextOdo'],
  wallet_transactions:['amount','received'],financial_commitments:['amount','order'],budget_categories:['percent','order'],savings_transactions:['amount'],
  application_settings:['reserveSenPerKm','kmPerL','fuelSenPerL','weekStart','backupRemindDays','remindDays','remindKm','salarySen','savingsTargetSen','grabPlanSen','floatSen']
};
const DATED = ['grab_sessions', 'vehicle_trips', 'fuel_logs', 'maintenance_logs', 'wallet_transactions', 'savings_transactions'];
// Add a function per future version here. Each runs once, in order, on upgrade.
export const MIGRATIONS = {
  1: db => { for (const s of STORES) { const o = db.createObjectStore(s, { keyPath: 'id' }); o.createIndex('updatedAt', 'updatedAt'); if (DATED.includes(s)) o.createIndex('date', 'date'); } },
  2: () => {}, // New optional fields; keep all v1 stores and IDs.
};
// Runs each missing version step once, in order. Existing data is never dropped by a step.
export function runMigrations(db, tx, oldV, newV, table = MIGRATIONS) { for (let v = oldV + 1; v <= newV; v++) table[v]?.(db, tx); }
let db;
export const uid = () => crypto.randomUUID();
export const openDB = () => new Promise((res, rej) => {
  const r = indexedDB.open('driveledger', DB_VERSION);
  r.onupgradeneeded = e => runMigrations(r.result, r.transaction, e.oldVersion, e.newVersion);
  r.onsuccess = () => { db = r.result; res(db); };
  r.onerror = () => rej(r.error);
  r.onblocked = () => rej(new Error('Close other DriveLedger tabs and reload.'));
});
const run = (s, mode, f) => new Promise((res, rej) => { const t = db.transaction(s, mode); const q = f(t.objectStore(s)); t.oncomplete = () => res(q?.result); t.onerror = t.onabort = () => rej(t.error); });
export const all = s => run(s, 'readonly', o => o.getAll());
export const del = (s, id) => run(s, 'readwrite', o => o.delete(id));
export const clear = s => run(s, 'readwrite', o => o.clear());
export function put(s, rec) {
  const now = new Date().toISOString();
  rec.id ??= uid(); rec.createdAt ??= now; rec.updatedAt = now;
  return run(s, 'readwrite', o => o.put(rec)).then(() => rec);
}
export const replaceAll = data => new Promise((res, rej) => {
  const bad = validateBackup(data); if (bad) return rej(new Error(bad));
  const t = db.transaction(STORES, 'readwrite');
  t.oncomplete = res; t.onerror = t.onabort = () => rej(t.error||new Error('Restore aborted'));
  try { for (const s of STORES) { const o = t.objectStore(s); o.clear(); for (const r of data[s] || []) o.put(r); } } catch(e) { t.abort(); rej(e); }
});
export async function dumpAll() { const out = { app: 'DriveLedger', schemaVersion: DB_VERSION, exportedAt: new Date().toISOString() }; for (const s of STORES) out[s] = await all(s); return out; }

// Returns an error message, or null when the backup is safe to restore.
export function validateBackup(d, current = DB_VERSION) {
  if (!d || typeof d !== 'object' || d.app !== 'DriveLedger') return 'This is not a DriveLedger backup.';
  if (!Number.isInteger(d.schemaVersion) || d.schemaVersion < 1) return 'The backup has no valid schema version.';
  if (d.schemaVersion > current) return 'Backup is from a newer app version. Update the app first.';
  for (const k of ['grab_sessions', 'application_settings']) if (!Array.isArray(d[k])) return 'Backup is missing data: ' + k;
  for (const s of STORES) {
    if (d[s] === undefined) return 'Backup is missing data: '+s;
    if (!Array.isArray(d[s])) return `Backup data for ${s} is damaged.`;
    const ids = new Set();
    for (const r of d[s]) { if (!r || typeof r!=='object' || typeof r.id !== 'string' || !r.id) return `A record in ${s} has no id.`; if (ids.has(r.id)) return `Duplicate record id in ${s}.`; ids.add(r.id); if(DATED.includes(s)&&(typeof r.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(r.date)||!Number.isFinite(Date.parse(r.date))))return 'Invalid date in '+s;
      for(const k of NUMERIC[s]||[])if(r[k]!=null&&(typeof r[k]!=='number'||!Number.isFinite(r[k])))return 'Invalid numeric field '+s+'.'+k;
      if(s==='grab_sessions'&&(!Number.isFinite(r.odoStart)||!Number.isFinite(r.odoEnd)))return 'Session is missing odometer readings';
      if(s==='vehicle_trips'&&(!Number.isFinite(r.odoStart)||!Number.isFinite(r.odoEnd)))return 'Trip is missing odometer readings';
      if(s==='fuel_logs'&&(!Number.isFinite(r.odo)||!Number.isFinite(r.amount)||!Number.isFinite(r.litres)))return 'Invalid fuel record';
      if(s==='maintenance_logs'&&(!Number.isFinite(r.odo)||!Number.isFinite(r.total)))return 'Invalid maintenance record';
      if((s==='wallet_transactions'||s==='savings_transactions'||s==='financial_commitments')&&!Number.isFinite(r.amount))return 'Missing amount in '+s;
      if(s==='application_settings'&&r.id==='main'&&((r.kmPerL!=null&&r.kmPerL<=0)||(r.fuelSenPerL!=null&&r.fuelSenPerL<=0)))return 'Invalid fuel settings';
 }
  }
  return null;
}
