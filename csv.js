// CSV export. Money columns are in RM (not sen) for use in Excel, Python, SQL or Power BI.
export const csvCell = v => {
  if (v == null) return '';
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; // stop spreadsheet formula injection
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
export const toCSV = (cols, rows) => [cols.map(c => csvCell(c[0])).join(','), ...rows.map(r => cols.map(c => csvCell(c[1](r))).join(','))].join('\r\n') + '\r\n';
const rm = v => v == null ? '' : (v / 100).toFixed(2);
const base = [['id', r => r.id], ['created_at', r => r.createdAt], ['updated_at', r => r.updatedAt]];
const tail = [['sample', r => !!r.sample]];
export function datasets(st, C, cf) {
  const d = {};
  d.sessions = { cols: [...base, ['date', r => r.date], ['start_time', r => r.start], ['end_time', r => r.end], ['odo_start', r => r.odoStart], ['odo_end', r => r.odoEnd],
    ['distance_km', r => C.sessionCalc(r, cf).distance], ['online_hours', r => C.sessionCalc(r, cf).hours.toFixed(2)], ['trips', r => r.trips], ['wallet_net_rm', r => rm(r.cashless)], ['cash_rm', r => rm(r.cash)],
    ['cash_counted_rm', r => rm(r.cashCounted)], ['float_rm', r => rm(r.floatUsed)], ['incentives_rm', r => rm(r.incentives)], ['tips_rm', r => rm(r.tips)], ['cashback_rm', r => rm(r.cashback)], ['extra_fee_rm', r => rm(r.fee)],
    ['fee_included', r => !!r.feeIncluded], ['tolls_rm', r => rm(r.tolls)], ['parking_rm', r => rm(r.parking)], ['other_rm', r => rm(r.otherExp)], ['area', r => r.area], ['notes', r => r.notes],
    ['gross_rm', r => rm(C.sessionCalc(r, cf).gross)], ['earnings_rm', r => rm(C.sessionCalc(r, cf).gross)], ['fuel_rate_rm_per_km', r => r.fuelRateSenPerKm==null?'':(r.fuelRateSenPerKm/100).toFixed(4)], ['reserve_rate_rm_per_km', r=>r.reserveRateSenPerKm==null?'':(r.reserveRateSenPerKm/100).toFixed(4)], ['rate_basis',r=>r.rateBasis||'unspecified'], ['net_before_vehicle_rm', r => rm(C.sessionCalc(r, cf).netBefore)], ['est_fuel_rm', r => rm(C.sessionCalc(r, cf).fuel)],
    ['maintenance_reserve_rm', r => rm(C.sessionCalc(r, cf).reserve)], ['est_profit_rm', r => rm(C.sessionCalc(r, cf).profit)], ...tail], rows: st.sessions };
  d.trips = { cols: [...base, ['date', r => r.date], ['driver', r => r.driver], ['purpose', r => r.purpose], ['odo_start', r => r.odoStart], ['odo_end', r => r.odoEnd], ['distance_km', r => r.odoEnd - r.odoStart], ['description', r => r.description], ['notes', r => r.notes], ...tail], rows: st.trips };
  d.fuel = { cols: [...base, ['date', r => r.date], ['odometer', r => r.odo], ['station', r => r.station], ['fuel_type', r => r.fuelType], ['amount_rm', r => rm(r.amount)], ['price_per_litre_rm', r => (r.pricePerL / 100).toFixed(3)], ['litres', r => r.litres], ['full_tank', r => !!r.fullTank], ['payment', r => r.payment], ['paid_by', r => r.paidBy], ['notes', r => r.notes], ...tail], rows: st.fuelLogs };
  d.maintenance = { cols: [...base, ['date', r => r.date], ['odometer', r => r.odo], ['category', r => r.category], ['workshop', r => r.workshop], ['description', r => r.description], ['parts_rm', r => rm(r.parts)], ['labour_rm', r => rm(r.labour)], ['total_rm', r => rm(r.total)], ['next_odometer', r => r.nextOdo], ['next_date', r => r.nextDate], ['notes', r => r.notes], ...tail], rows: st.maint };
  d.wallet = { cols: [...base, ['date', r => r.date], ['type', r => r.type], ['status', r => r.status], ['amount_rm', r => rm(r.amount)], ['received_rm', r => rm(r.received)], ['fee_already_recorded',r=>r.feeAlreadyRecorded??'legacy unknown'], ['notes', r => r.notes], ...tail], rows: st.wallet };
  d.commitments = { cols: [...base, ['name', r => r.name], ['monthly_amount_rm', r => rm(r.amount)], ['scenario', r => r.scenario], ['category_id', r => r.catId], ['active', r => r.active !== false], ['notes', r => r.notes]], rows: st.commits };
  d.categories = { cols: [...base, ['name', r => r.name], ['percent', r => r.percent], ['type', r => r.kind]], rows: st.cats };
  d.savings = { cols: [...base, ['date', r => r.date], ['type', r => r.type], ['amount_rm', r => rm(r.amount)], ['notes', r => r.notes], ...tail], rows: st.savings };
  return d;
}
export const reportCols = [['period', r => r.key], ['sessions', r => r.n], ['gross_rm', r => rm(r.gross)], ['profit_rm', r => rm(r.profit)], ['km', r => r.km.toFixed(1)], ['online_hours', r => r.hours.toFixed(2)],
  ['gross_per_hour_rm', r => rm(r.grossPerHr)], ['gross_per_km_rm', r => rm(r.grossPerKm)], ['profit_per_km_rm', r => rm(r.profitPerKm)], ['profit_per_hour_rm',r=>rm(r.profitPerHr)]];
