export const DB_VERSION = 1;
export const STORES = ['vehicles', 'grab_sessions', 'vehicle_trips', 'fuel_logs', 'maintenance_logs', 'wallet_transactions', 'financial_commitments', 'budget_categories', 'savings_transactions', 'application_settings'];
const DATED = ['grab_sessions', 'vehicle_trips', 'fuel_logs', 'maintenance_logs', 'wallet_transactions', 'savings_transactions'];
// Add a function per future version here. Each runs once, in order, on upgrade.
export const MIGRATIONS = {
  1: db => { for (const s of STORES) { const o = db.createObjectStore(s, { keyPath: 'id' }); o.createIndex('updatedAt', 'updatedAt'); if (DATED.includes(s)) o.createIndex('date', 'date'); } },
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
});
const run = (s, mode, f) => new Promise((res, rej) => { const t = db.transaction(s, mode); const q = f(t.objectStore(s)); t.oncomplete = () => res(q?.result); t.onerror = () => rej(t.error); });
export const all = s => run(s, 'readonly', o => o.getAll());
export const del = (s, id) => run(s, 'readwrite', o => o.delete(id));
export const clear = s => run(s, 'readwrite', o => o.clear());
export function put(s, rec) {
  const now = new Date().toISOString();
  rec.id ??= uid(); rec.createdAt ??= now; rec.updatedAt = now;
  return run(s, 'readwrite', o => o.put(rec)).then(() => rec);
}
export const replaceAll = data => new Promise((res, rej) => {
  const t = db.transaction(STORES, 'readwrite');
  for (const s of STORES) { const o = t.objectStore(s); o.clear(); for (const r of data[s] || []) o.put(r); }
  t.oncomplete = res; t.onerror = t.onabort = () => rej(t.error);
});
export async function dumpAll() { const out = { app: 'DriveLedger', schemaVersion: DB_VERSION, exportedAt: new Date().toISOString() }; for (const s of STORES) out[s] = await all(s); return out; }

// Returns an error message, or null when the backup is safe to restore.
export function validateBackup(d, current = DB_VERSION) {
  if (!d || typeof d !== 'object' || d.app !== 'DriveLedger') return 'This is not a DriveLedger backup.';
  if (!Number.isInteger(d.schemaVersion) || d.schemaVersion < 1) return 'The backup has no valid schema version.';
  if (d.schemaVersion > current) return 'Backup is from a newer app version. Update the app first.';
  for (const k of ['grab_sessions', 'application_settings']) if (!Array.isArray(d[k])) return 'Backup is missing data: ' + k;
  for (const s of STORES) {
    if (d[s] === undefined) continue;
    if (!Array.isArray(d[s])) return `Backup data for ${s} is damaged.`;
    const ids = new Set();
    for (const r of d[s]) { if (!r || typeof r.id !== 'string' || !r.id) return `A record in ${s} has no id.`; if (ids.has(r.id)) return `Duplicate record id in ${s}.`; ids.add(r.id); }
  }
  return null;
}
