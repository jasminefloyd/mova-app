# December 16 R4 P1 follow-up

Tested locally on the production baseline `ba13302` with the P1 fixes. Production was not changed.

| Case | Verified outcome |
|---|---|
| S11-003 and S11-004 | The supplied 20-row CSV preview showed 17 new, 2 repeated and 1 invalid. Preview wrote zero rows. The browser imported 17 correctly mapped names and contacts. A repeated request returned the original batch. A reimport classified the same contacts as matches and created zero clients. Two concurrent batches for one contact produced one record and a stale-preview response. [Browser and database evidence](import-verification.log) |
| S04-009 | New locations start with a 0-minute buffer, 1-hour notice and 8 weeks book ahead. The browser test checked the saved policy payload. Existing-location edit cases still use the loaded policies. [Browser suite](browser.log) |
| S11-015 | Quick-add opens the new profile. Returning to Clients places the new record first in All and New when it qualifies, with a Just added badge. The marker is scoped to the current workspace and browser tab and survives reload. [Browser suite](browser.log) |
| C02-011 | The updated acceptance criteria retain the approved English-only public flow. Legacy Spanish QR and booking URLs still render English, and the signed-in language setting remains available. Actual email delivery remains separate. [Updated ledger](updated-case-ledger.csv) · [Browser suite](browser.log) |

All 30 focused browser cases, 536 Vitest tests, 34 Deno tests, and 1,711 database assertions passed. Typecheck, lint, and locale validation passed. The initial quick-add browser assertion expected a count in the New filter label. The corrected test selected the actual label and verified the expected order.

The release requires migration `20261216090000_mova_0153_client_import_preview_conflicts.sql`, a `client-import` Edge Function redeploy, and the web deployment, in that order.
