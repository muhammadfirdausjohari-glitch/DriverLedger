# Changelog

## 2.0.0 — 2026-12-19

### User experience
- Redesigned emerald Home dashboard with a single compact date picker, prominent estimated profit, four performance metrics, primary session action and compact reminders.
- Four primary tabs (Home, Activity, Vehicle, Insights), Settings in header.
- Simplified new session, fuel, maintenance and wallet forms with conditional and expandable fields.
- Direct cash versus cash-counted mode, area history suggestions, refuel preview and explicit tank-fill selection.
- Activity search/type filters, independent Wallet, mileage review and gap classification, maintenance in Vehicle.
- Single metric trend control, rankings by net hourly profit, savings chart in Savings, vehicle-specific charts in Vehicle.
- Consolidated CSV export menu, privacy-safe defaults, advanced storage and sample options.
- Consistent responsive light/dark styling with safe-area support and modal focus handling.

### Calculation/data integrity
- Strict numeric parsing and nonnegative form validation, no identical-time 24-hour error, overnight duration support.
- Per-session rate snapshots; tagged legacy estimates on upgrade/restore.
- Independent cashback entries, explicitly attributable cash-out fees and corrected wallet credit/period series.
- Odometer gap review and overlap checks; no automatic category assignment.
- Unknown or zero driving hours suppress aggregate hourly performance.
- Schema v2 migration retains all existing stores and identifiers. Complete v1 JSON backups accepted, validated before atomic store replacement.
- CSV retains previous gross field and includes earnings alias, cost-rate metadata and hourly profit.

### Engineering and limitations
- UI helpers/config extracted into ui.js and config.js; retained existing calculation, CSV, chart and DB modules.
- Updated versioned cache with same-origin offline assets and safe activation.
- Kept supplied app icons, recovered the missing calc.js from the user's repository.
- Added dependency-free tests; no actual iPhone, production deployment or personal backup verification performed here.
