# EZY Rebuild Plan

Updated Dec 10 2026. Master for order, owners and Done-when. Replaces the Nov 13 plan and `ROADMAP.md` (delete `ROADMAP.md`). Scope is in `PRODUCT-SPEC.md`, choices in `DECISIONS.md`, validation/operational inputs in `OPEN-DECISIONS.md`. Tontu's decisions in chat outrank this file. Times are estimates, not measurements, to be replaced after the first real-phone tests.

## Current backend workspace status (Dec 22 2026)

The `ezy-backend49` workspace and GitHub repository were created without the earlier Express base, migrations 001 to 004, or its reported test suite. The retained-base statements and estimates below describe the earlier plan, not files currently available here. If that base is recovered, inspect and reconcile it before implementation. If it remains unavailable, use this phase order against the new scaffold and create a fresh numbered migration history starting at 001; do not invent the missing historical migrations or assume there is legacy data to migrate.

Phase 3 is implemented in migration 001 and merged. Phase 2 is still unfinished. Its server endpoints need account identity, coordinator appointment history, and course records, which are supplied by Phases 4, 5, and 6; QR handover also needs app-side support. Revisit and finish the Phase 2 server trust work as an explicit carryover in Phase 6, after those dependencies exist. Do not mark Phase 2 complete before its acceptance checks pass.

Phase 6 step 1 now covers course and carryover models/APIs only. Courses belong to a configured semester. Their official code is supplied from Form B and is distinct from the private random BLE signal code/filter. Session upload, v02 sync, pending reconciliation, manual marks, reports and app-side QR work remain later Phase 6 items.

## What is kept and what changes

Kept: the Express backend base (migrations 001 to 004, offline sessions, sync with `pending`, about 45 tests), the Flutter offline queue, PDF reports and marks conversion, the native Kotlin and Swift modules.

Changes: no lecturer accounts, everyone registers as a student, admin-appointed coordinators with a signed role grant, signal version 02, 14-day sync window, carryover-course enrollment behind a school flag, online live attendance feed plus offline queue, school-configured fee lockout, academic-year profile progression, account deletion, PIN change and wallet step-up PIN. Schools and per-school settings, HOD/admin websites, optional face photo, wallet and Note Hub remain in scope.

## Team

| Owner | Owns | First week |
|---|---|---|
| Tontu | Design system, all screens, HOD and admin design, spec and docs | Identity and components, student flow, put these docs into both repos, plan launch-day course registration |
| Leonard | Native Bluetooth (Kotlin, then Swift), Flutter bridge, signal v02 review | Confirm slot length, filter and check value; Android module sends and hears the fixed test payload on two phones, with readable failures |
| Herman | Backend phases 3 to 6, then beacon firmware | Schools, settings and roles migrations; session upload with secret; v02 sync check with tests |

Working rules: one milestone per task, one branch per task, pull request into main, never push to main, a different teammate reviews, `flutter analyze` and `npm test` reported honestly, anything unclear is asked before it is coded.

## Phases

Core attendance (phases 0 to 7) must be pilot-ready by about early March, roughly 15 weeks. Phase 1 (Leonard) and phases 3 to 5 (Herman) run in parallel.

Phase 1 is the BLE go/no-go gate for the attendance UI and pairing claims. First prove Android-to-Android and one Android/iPhone direction with the frozen payload and check-in confirmation on real phones. Continue independent school/account groundwork in parallel, but do not claim Bluetooth support or commit to the full attendance interface until the gate passes. If a pairing fails, document the tested coordinator-phone/beacon fallback before expanding.

| Phase | What | Estimate | Needs first |
|---|---|---|---|
| 0 | Docs in both repos, API contract v0.3, frozen BLE vectors, tag `demo-v0`, migrations tool, matricule pattern, repos into the Tekcon organization | 2 to 3 days | Nothing |
| 1 | Bluetooth v02: Kotlin module, Flutter bridge, Swift module, frozen-vector agreement, real-phone matrix, phone-lock confirmation | 3 to 5 weeks | 0 |
| 2 | Trust model on the server: session upload with secret, v02 sync check, 14-day window, QR handover, manual add | 2 weeks | 0, signal frozen; end-to-end completion is carried into Phase 6 after account, appointment, and course foundations |
| 3 | Schools, departments, classes, semesters, settings (including carryover switch), role-to-actions table, audit log | 1 to 2 weeks | 0 |
| 4 | Accounts: registration without roles/roster gate, optional face photo, consent, "This is not me", PIN change/reset, device binding, signed role grant, academic-year progression, account deletion | 2 weeks | 3 |
| 5 | Admin website (appoint, revoke, audit) and HOD website (read-only views, exports) | 2 weeks | 3, 4 |
| 6 | Coordinator tools and Phase 2 carryover: coordinator-made courses, carryovers, finish session upload/v02 sync/pending reconciliation/14-day validation/manual add, verify QR handover with the app, live feed, reports, marks, risk alerts, local notifications | 3 to 4 weeks | 3 to 5; signal frozen |
| 7 | Release safety: version check, store tracks, TestFlight, hosted database, staging, crash reporting | 1 to 2 weeks | 4 |
| 8 | Fapshi fee and deposit, then wallet | 6 to 8 weeks | 6, company registered, Fapshi account |
| 9 | Note Hub | 3 to 4 weeks | 6 |
| 10 | Beacons (parallel) | 4 to 6 weeks | Signal frozen |
| 11 | March pilot or launch: 1 to 2 classes, consent, metrics, first monitor report | 4 to 6 weeks | 0 to 7 |

Reality check: phases 8 and 9 do not fit before March on top of attendance. Fee, wallet and Note Hub switch on per school, so March ships whatever is ready. Build order after attendance: Fapshi fee and deposit, wallet, Note Hub. A thin Fapshi test (one sandbox deposit) can happen early.

## Done when

- **Phase 0:** both repos hold identical contract/spec docs; empty database builds through migrations and tests pass; matricule pattern tested on 5 real formats.
- **Phase 1:** Kotlin, Swift and Flutter match all frozen test vectors; two Android phones exchange the fixed payload and each failure shows a clear message; each supported Android/iPhone pairing is measured on real phones; attendance is saved only after confirmation. Keep foreground/screen-awake policy for any unverified pairing.
- **Phase 2:** a copied signal fails after its slot; a forged check value is rejected; an offline check-in syncs correctly after the session ends; a check-in older than 14 days is refused; a second coordinator broadcasts the same session after a QR scan.
- **Phase 3:** a second school with its own departments, matricule pattern and settings is added without code changes.
- **Phase 4:** wrong matricule format rejected (no roster gate); a student cannot become coordinator without an appointment; Refresh makes the Switch appear and it keeps working offline; a locked account stays locked across IPs; a second phone cannot log in without a reset; expired grant shows Refresh; a coordinator removed after a session started still gets that session accepted; PIN change and in-app/web deletion requests work.
- **Phase 5:** an admin appoints a coordinator and the Switch appears after Refresh; an HOD sees only their department; a forwarded HOD code can be rotated; every HOD login is logged.
- **Phase 6 (including Phase 2 carryover):** a coordinator creates a course and starts a session; the server validates uploader appointment history, the session secret and v02 check values; forged checks and slots outside the session are rejected; offline check-ins return pending before upload and reconcile after upload; the inclusive 14-day boundary is enforced; manual marks are idempotent and audited; a second coordinator broadcasts the same session after QR handover; online check-ins appear in the live feed; carryovers, reports, marks and risk alerts work. Rejected uploads show a clear state and reason.
- **Phase 7:** release test passes: install the previous version, log in, save five check-ins offline, update, still logged in and all five sync, on a real Android phone and a real iPhone.
- **Phase 8:** a sandbox deposit and a withdrawal to the registered number complete with account-PIN step-up; configured fee deadline lockout and reminders work.
- **Phase 10:** a beacon replays a phone-made session; a student at the back row of each tested NAHPI hall hears it; a student in the corridor does not (transmit power set per hall); range results recorded.
- **Phase 11:** consent screen live, privacy policy published, first monitor report written.

## Risks

- Android broadcasting and all iPhone behaviour are untested on real phones.
- An iPhone broadcasts only while EZY is on screen.
- A relayed signal within one slot can mark an absent friend present.
- A forwarded HOD code exposes named attendance until it is rotated.
- A removed coordinator keeps the Switch until their phone next refreshes; the server still rejects sessions started after the removal.
- The team is on Windows, so iOS builds depend on a cloud build service.
- Estimates assume three people working at the same time.

## Launch day

Before every semester Tekcon meets all coordinators: they create normal accounts and give matricules, the admin assigns them, and the courses are registered together from the Form B list. Then each coordinator taps Refresh. Semester dates are set in the admin semester record; pilot and launch dates are not known yet. Collect matricule examples beforehand.
