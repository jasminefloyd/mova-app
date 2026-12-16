# Final R4 P2 and P3 follow-up

Local browser checks used fixtures for Supabase data. Chromium exercised the signup round trip with a desktop pointer and emulated mobile touch. The focused checks also ran in desktop WebKit.

| Case | Local result | Verified behavior |
| --- | --- | --- |
| C01-008 · P2 | PASS | Legacy Spanish QR URLs and a saved Spanish preference still yield an English public QR page and booking flow without a locale selector. The signed-in app still offers a language setting. |
| S03-010 · P2 | PASS | The private preview uses the stylist’s English or Spanish for its controls and preview copy. The Services tab survives reload. Closing returns to Settings. The public profile stays English. |
| S03-019 · P2 | PASS | The published profile opens in the same tab with the keyboard or pointer even when popup scripts are blocked. Back returns to Settings. An unpublished profile offers Publish. |
| S01-002 · P3 | PASS | Back from Pricing restores name and email. Forward and Back preserve subsequent edits. The in-memory draft is scoped to that signup flow and is cleared on navigation to Sign in. A fresh browser context starts blank. |

The expanded local Chromium run passed 69 tests. A subsequent focused run with mobile touch coverage passed all five tests in Chromium and all five in WebKit. The Vitest run passed 536 tests and excluded the Deno-only marketing test file. Typecheck and lint passed. Production deployment and a post-deploy QA rerun remain pending. This batch changes only the web app and QA coverage.

- [Updated 331-case ledger](updated-case-ledger.csv)
- [Focused Chromium evidence](chromium.log)
- [Focused WebKit evidence](webkit.log)
