# DriveLedger 2.0.0

A lightweight, offline-first personal GrabCar ledger for iPhone. No server, paid services, account login, third-party libraries, build system or network API is required. Money is stored in Malaysian sen. Records remain in IndexedDB under the existing `driveledger` database.

## Upgrade from the existing GitHub Pages app

1. Keep the original exported JSON backup **outside GitHub**; it contains private financial information. Make a new backup from the existing app before deploying if you have recorded anything since the previous backup.
2. Extract this ZIP. Its files are at the ZIP root. Upload **all** files and folders into a new GitHub development branch, at the same level as the old `index.html`. Replace the old app files. Include the new `ui.js`, `config.js` and `calc.js`; without them the app cannot start.
3. Review the changes, run the tests, and deploy to your existing GitHub Pages URL only when ready. Do not change the repository path or origin if you want to keep the existing browser storage.
4. Open the existing app URL. The database upgrades from schema 1 to schema 2 **without dropping or renaming stores**. On upgrade, historic sessions lacking cost snapshots receive an explicitly marked frozen estimate based on the best fuel measurement available by that session date, or the saved configured rate if unavailable.
5. If an older cached app is still shown, close all open instances (Safari and the installed web app), then reopen while online. The new service worker activates once the previous version no longer has clients. Reload again if needed. **Do not clear website data** as a first remedy; it may erase records.
6. If data is missing, check that you are using the same URL and installation. In the new app, use Settings → Restore from JSON backup. Inspect the confirmation and restore the complete v1 or v2 JSON backup. Restoration replaces the current local database, so preserve a copy first.
7. Verify record counts and several totals against the original backup. Export a fresh v2 backup. Configure your private salary, savings target, cash float, fuel price and reserve if needed. Defaults are neutral or editable estimates.

## Navigation and everyday use

- **Home:** selected-period earnings, estimated operating costs and profit, four key metrics, savings goal, quick logging and recent sessions.
- **Activity:** session/other-mileage record search and type filters; Wallet for independent cashback, deductions, opening balance, cash-outs and balance checks.
- **Vehicle:** petrol, maintenance and mileage. Review unclassified odometer gaps and classify them deliberately.
- **Insights:** allocated cash flow vs estimated operational profit, profit trends, operating area efficiency, budget and savings.
- Settings (gear): local configuration, JSON backup/restore and consolidated CSV export.

### Calculation and privacy notes

- Earnings mean recorded wallet net earnings and cash fares, plus extras not already included. Don't enter the same amount twice. Cash-outs are transfers; a completed cash-out fee is deducted only if explicitly marked as not already recorded elsewhere. Legacy unknown fees are not charged automatically—edit those entries if appropriate.
- Enter cash fares directly, or use counted cash less your cash float. New cashback belongs in the Wallet; historical session cashback is preserved.
- Session fuel and maintenance reserve rates are frozen at entry (or estimated at upgrade for old records). Later settings changes do not change these session estimates. Legacy estimates are not reconstructed actual historical costs.
- Recorded mileage allocation uses recorded kilometres; unclassified gaps outside records are not assigned to either type. Large gaps and overlaps make allocated cash flow less reliable. Correct them in Vehicle/Activity.
- Actual fuel purchases and maintenance bills are used in a separate **allocated cash-flow estimate**; don't subtract them again from operational profit that already includes reserve and estimated fuel.
- Profit/hour is omitted when sessions have missing or zero hours. Profit figures are estimates rather than bank balances.
- Housing cashback continues to be excluded from regular savings and income.
- No private salary/commitment defaults are hardcoded in this release. The old published source history may still contain previous reference amounts; this package does not rewrite Git history.
- Keep a JSON backup in a private location. Browser/device storage may be lost, especially when site data is cleared or the phone is reset.

## Development and tests

Node.js 22+ recommended (zero dependencies):

```sh
npm test
```

To run the PWA locally, serve the project directory using a static server; for example:

```sh
python -m http.server 8000
```

Open `http://localhost:8000`. Opening index.html directly via file:// is not supported because ES modules and service workers require a suitable origin. Use HTTPS when deploying.

Tests cover financial functions, strict parsing, midnight timing, snapshots, fuel intervals, shared mileage, cashback, fees, savings, backup validation, schema migration rules, CSV and view/form generation. Screen generation and form saves use a lightweight mocked DOM/record store, not actual Safari. The complete synthetic schema-v1 backup is tested through the restore logic using that mock. Native iPhone layout, IndexedDB transaction behavior in Safari, installation, offline cache lifecycle and an actual user backup restore still need device acceptance testing.

## iPhone acceptance checklist

- [ ] Export and securely retain the original JSON backup.
- [ ] Confirm existing data opens after upgrade or can be restored from the backup.
- [ ] Compare session, mileage, fuel, wallet, maintenance and finance records with the original backup.
- [ ] Log a test session and check the profit preview, cash entry modes and saved rates.
- [ ] Record a partial and full refill; check calculated litres and fuel efficiency.
- [ ] Record cashback on a non-driving day and verify the expected wallet balance.
- [ ] Test cash-out entry and fee handling.
- [ ] Test editing, deleting (test records only), CSV export and backup restore.
- [ ] Check navigation and forms in portrait light/dark mode; check safe areas and keyboard.
- [ ] Enable Airplane Mode after successfully loading online and reopen from the Home Screen.
- [ ] Export a verified v2 backup before removing the old copy.

No actual deployment or GitHub commit is included with this source package.
