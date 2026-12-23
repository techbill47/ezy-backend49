# EZY Backend changelog

Keep newest entries first. Record backend project and documentation changes, why they were made, validation actually performed, and unresolved inputs. Review `API-CONTRACT.md` on every task and update it whenever API behavior changes. Do not claim checks that were not run.

## 2026-12-23 - Implement Phase 6 step 1 course and enrollment foundation

- Added migration `004_courses_enrollments.sql` with semester-scoped courses, official Form B codes, separate BLE signal codes/filters, and student carryover enrollments. No operational school or semester seed data was added.
- Added own-class course listing, coordinator course create/update and member routes, carryover catalog/enroll/remove behavior, and course/filter data in account login/refresh bundles. Course creation derives the semester from exactly one active coordinator appointment for that semester; missing or ambiguous current semester/appointment is rejected. Official codes are trimmed/uppercased and unique per school, department, level, semester; BLE signal filters remain separately generated and school-unique.
- Updated product, API, decision, BLE and screen references. Account deletion remains disabled and its policy remains draft. Phase 2 session trust is still incomplete; no session/attendance API was added.
- Validation: baseline `npm test` after pulling merged PR #5 passed (16 pass, 9 database tests skipped); final `npm test` passed (17 pass, 14 DB tests skipped); `npm run test:db` passed all 31 tests against a fresh local disposable PostgreSQL cluster and random database, then the cluster/database were dropped. Syntax checks and `git diff --check` passed.
- Remaining inputs: client-side course code capture and UI wiring are not part of this backend step. Carryover remains off unless school config enables it. Continue with session trust in a later Phase 6 step.

## 2026-12-23 - Mark deletion terms draft and expand Phase 5 security tests

- Corrected `DECISIONS.md`, `OPEN-DECISIONS.md`, `API-CONTRACT.md`, and `SCREENS-SPEC.md`: deletion policy status is “Draft - pending approval, review required before launch.” Production admin service has explicit closed defaults for policy approval and attendance-retention readiness, so deletion completion remains disabled. The expiry command also requires an explicit policy-approved flag before it can touch records.
- Added disposable PostgreSQL integration tests for admin lockout, rate limiting, admin session expiry/token-version invalidation, unauthorized admin routes, deletion blockers and PII scrubbing, privacy-officer legal hold lifecycle, and retention expiry preservation/deletion. The retention worker now uses one transaction connection and respects holds for audit, resolved reports, and deletion requests.
- Fixed PostgreSQL timestamp inference in the deletion completion path, found by the integration suite.
- Validation: `npm test` passed (16 passed, 9 database tests skipped without an explicit disposable database); `npm run test:db` passed all 25 tests against a fresh local PostgreSQL cluster/database. The test runner requires an explicit loopback `EZY_TEST_ADMIN_DATABASE_URL`, creates an empty random database, applies migrations, then drops it. The expiry worker ran only against this disposable database. No real-data database or production DB was used for the expiry tests.
- Remaining inputs: deletion policy approval, attendance/payment/wallet retention stores, and backup expiry/restore replay remain outstanding. Phase 2 session trust remains incomplete; no Phase 6 work was started.

## 2026-12-23 - Implement Phase 5 admin operations step 1

- Added migration `003_admin_operations.sql` without modifying migrations `001` or `002`: admin credentials/sessions, coordinator slots, temporary PIN state, legal holds, and retention fields. Added admin bootstrap and database retention-expiry scripts; migrations contain no operational school/semester/admin seed data.
- Added admin login/search, coordinator appointment and revocation, temporary PIN reset, report review, guarded deletion processing, legal-hold management and audit-log APIs. Temporary PINs expire after the user-approved 30 minutes and are hashed at rest; request secrets, admin passwords and bearer tokens are not logged.
- Recorded pilot deletion policy v0.1 in the decision registers and documented API/screen behavior. Completion remains blocked because attendance and wallet/payment records have no data models to retain or inspect; backup expiry and restore replay require deployment operations. Coordinator backup appointment behavior still depends on Phase 6 session records.
- Validation: `npm test` passed (16 tests); `git diff --check` passed; `npm run migration:up` applied `003_admin_operations.sql` to the configured local PostgreSQL database. No rollback was run. No production migration, deployed adapter, or device check was run.
- Remaining inputs: review pilot policy with local counsel before launch; configure private photo storage, schedule daily retention expiry, configure 35-day backup expiry/replay, create an admin through the operator-controlled bootstrap command, and implement attendance/payment retention models. Phase 2 session trust remains incomplete and resumes with Phase 6.

## 2026-12-23 - Confirm Phase 4 database migrations and tests

- Recorded the user-run validation against the configured PostgreSQL database: `npm run migration:up` applied `001_school_foundation.sql` and `002_accounts.sql`; `npm test` passed all 12 tests.
- No application code changed in this validation follow-up. PostgreSQL migration execution is now confirmed for the configured local database; production deployment and device/storage validation remain open.

## 2026-12-22 - Implement Phase 4 accounts

- Added fresh migration `002` for student accounts, one-device binding, hashed access sessions, database-backed IP rate counters, coordinator appointment history, deletion requests, and “This is not me” reports. Migration `001` was left unchanged; no operational school or semester data is seeded.
- Added public school registration references and student registration/login/refresh/logout, current-PIN changes, progression, deletion request/cancel, reports, and optional self-photo APIs. PINs use salted scrypt; bearer tokens are random opaque values stored only as SHA-256 hashes. Coordinator grants are Ed25519-signed from current appointment and semester records. Photo I/O uses an adapter boundary with no provider selected.
- Updated API and screen references, deployment notes, and this changelog. Flutter wiring, temporary-PIN reset and coordinator/admin photo access remain for later work. Required operational inputs: private signing key and client public-key distribution, private photo adapter, configured academic-year rollover date and level mapping, and approved privacy/retention terms.
- Validation: `npm test` passed (12 tests); `node --check` passed for `src/app.js` and `src/services/accounts.js`; `git diff --check` passed. PostgreSQL migration execution was not run because no migration target is configured. No device or hosted storage checks were run.
- Phase 2 remains incomplete: session upload, v02 validation/sync, pending reconciliation, 14-day boundary, session secret handling, and QR handover/app-side validation remain. They depend on Phase 4 account identity (now present), Phase 5 appointment management/history workflows, Phase 6 course models and session tooling, and app-side QR validation.

## 2026-12-22 - Track unfinished Phase 2 trust work in Phase 6

- Updated `REBUILD-PLAN.md` and `AGENTS-backend.md` to record that Phase 2 server trust endpoints remain unfinished and to resume their end-to-end completion during Phase 6, after accounts, coordinator appointment history, and courses exist. Added its acceptance checks to Phase 6 so it is not treated as complete early.
- Reviewed `API-CONTRACT.md`; no route shape or behavior changed. Documentation-only change; no application tests were run.
- Open input: Phase 2 implementation and real app-side QR handover verification remain for Phase 6.

## 2026-12-22 - Provision local NAHPI school configuration

- Provisioned `ezy_49` through the external school configuration script using NAHPI's published seven-department list, the published five-year engineering programme structure, the project-defined NAHPI matricule pattern and settings defaults, and the MINESUP 2026/2027 semester calendar. The migration remains free of operational seed rows.
- Verified the database contains one NAHPI school, seven departments, five ordered levels, 35 department/year classes and two semesters with the configured dates. Tontu confirmed the class matrix. A temporary second-school configuration was provisioned and removed after checking that a separate department, level, class, semester and settings record can be added with the same script. No department codes or sample matricules were invented.
- Sources: [NAHPI departments](https://nahpi.cm/index.php), [NAHPI 2026/2027 admissions decision](https://www.nahpi.cm/public/uploads/news/docs/T66z0bJpetCPQfy4hZrv2vYN5Bw0uu6m2Lz665Wc.pdf), and [MINESUP 2026/2027 academic calendar](https://minesup.gov.cm/wp-content/uploads/2026/08/Calendrier_Academique_2026_2027.pdf).
- No API or screen behavior changed. `npm test` passed (6 tests), the temporary second-school database check passed, and `npm run migration:up` completed without pending migrations.
- Open input: confirm future semester dates and settings with NAHPI when its academic year or feature choices change.

## 2026-12-22 - Authorize task-scoped Git operations

- Updated `AGENTS.md` and `AGENTS-backend.md` to allow Codex to commit, push task branches, create/update pull requests, and merge pull requests when requested or needed to complete a task, while forbidding force-pushes and protection/check bypasses. Direct pushes to `main` still require an explicit request.
- Created and merged bootstrap PR #1 into `main` after verifying it targeted `main`, was mergeable, and had no required checks or reviews outstanding. No application tests were run for this documentation and bootstrap merge task.

## 2026-12-22 - Start Phase 3 school foundation

- Added fresh migration `001` for schools, departments, ordered school levels, classes, semesters, school settings, role/action mappings, and audit log; no real school or semester data is seeded.
- Added a validated, transactional school provisioning script and Phase 3 checks for configuration relationships, dates, fee grace input, and the absence of operational rows in the migration. Documented deployment configuration use in `README.md`.
- Reviewed `API-CONTRACT.md`, `PRODUCT-SPEC.md`, `DECISIONS.md`, `OPEN-DECISIONS.md`, `REBUILD-PLAN.md`, and `SCREENS-SPEC.md`. No route or screen behavior changed, so no contract or screen crosswalk edits were needed.
- Validation: `npm test` and `node --check` on changed JavaScript. PostgreSQL migration execution was not run because no migration target is configured in the workspace.
- Open inputs: operational school, department, class/level and semester configuration; final confirmation of per-school settings. This milestone is now based on the merged bootstrap commit.

## 2026-12-22 - Reconcile missing historical backend base

- Updated backend instructions and rebuild-plan status to record that migrations 001-004 and the earlier source/test base are absent from this workspace. Documented a fresh sequential migration history starting at 001 if the earlier base cannot be recovered.
- Reviewed API and screen contracts; no API route, field, or app behavior changed. No application tests were run.
- Open input: whether the earlier backend source can be recovered; if not, implementation will proceed from the current scaffold without a legacy data import.

## 2026-12-22 - Set up the backend development environment

- Added the Node.js/Express ES module application shell, environment validation with Zod, PostgreSQL pool wiring, npm scripts, local environment template, ignore rules, and a README with setup steps.
- Added sequential SQL migration creation and up/down tooling. The backend folder had no source or migrations, so no schema or undocumented API endpoint was invented.
- Reviewed the API contract; no routes or contract behavior changed. `npm install` succeeded with 0 vulnerabilities, and `node --check` passed for all six JavaScript files. No application tests were added or run.
- Open inputs: local PostgreSQL URL/credentials and the first approved schema milestone; the installed Node is v24.11.1 while the documented target is Node 20+.

## 2026-12-22 - Import shared EZY backend specifications

- Copied the shared project instructions and backend-relevant product, API, BLE, screen-crosswalk, decision, rebuild, open-input, and backend agent documents from `ezyfront end` into this backend workspace.
- Added the backend end-of-task documentation review rule: review the API contract every task, update it when API behavior changes, and update other affected companion docs and this changelog for project changes.
- Validation: checked the copied file list and reviewed the backend instructions and contract guidance. No backend source files or application tests were present or run in this initial documentation setup.
- Open inputs: operational settings and validation items remain as recorded in `OPEN-DECISIONS.md`.
