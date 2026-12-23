# AGENTS.md (ezy-backend)

Updated Nov 21 2026. Read this first. Copy this file to the backend repo as `AGENTS.md`.

Shared project entry point: read the root `AGENTS.md` and `CHANGELOG.md` first. This file supplements those rules for backend implementation.

## Rule 0: Tontu's decisions win

Decisions Tontu makes in chat carry more weight than anything written in `AGENTS.md`, `PRODUCT-SPEC.md`, `DECISIONS.md` or any other `.md` file. If a file and a chat decision disagree, follow the chat decision and say so. Do not turn a Proposed item into a requirement. If something is unclear, ask before coding.

Read before any task: `PRODUCT-SPEC.md`, `DECISIONS.md`, `BLE-SIGNAL-SPEC-v2.md`, `OPEN-DECISIONS.md`, `REBUILD-PLAN.md`.

## What this repo is

Express API for EZY: students, coordinators, HOD website, admin website. Node 20, Express, plain JavaScript, PostgreSQL, zod, `node:test`. The current `ezy-backend49` workspace was created without the earlier backend base or migrations 001 to 004. Treat it as a fresh implementation unless that base is recovered; do not claim the old migrations or tests exist, and do not fabricate them. Start a new sequential migration history at 001. The demo-v0 routes (`/api/...`) are legacy; target routes live under `/api/v1`.

## Product rules the backend must enforce

- Roles: student, coordinator (a student with an appointment). No lecturer role at launch, but follow the lecturer seams: a role-to-actions table, `sessions.started_by` any authorised user, courses with `created_by` and who may run them, course-to-class many-to-many, a per-school "who creates courses" setting.
- Registration creates students only. No coordinator code. Matricule is normalized and unique per school; pattern is stored per school.
- Appointments: admin appoints and revokes. First coordinator by admin, a second permanent by the first (database cap of 2 per class), a one-session backup only when the school flag is on. Rows keep valid-from, valid-until, appointed by, kind. Every appointment, revocation, PIN reset and manual mark goes in `audit_log`.
- Signed role grant: login and refresh return a server-signed grant (user, class, valid until). Ed25519 signature over canonical UTF-8 JSON, base64url encoded; verification keys keyed by keyId and overlap during rotation. Valid until = semester end + 14 calendar days. Semester dates live in per-school records; never hard-code dates. Never trust a role from the client for online actions; check the database live.
- Session upload (offline-made sessions): accept only if the uploader was an appointed coordinator of that class at the session start, using valid-from and valid-until. Reject a future start or an upload after session end + 14 x 24 hours. Reject the whole session otherwise.
- Signal version 02: sync accepts session number, slot, course filter and check value. The server recomputes HMAC-SHA256 over version, session, slot and filter using the stored session secret. Check-in time = session start + slot x 120 seconds. The student phone clock is never used. Outcomes: `ok`, `duplicate`, `rejected`, `pending`. Online items post immediately; unknown sessions return pending and are reconciled when the coordinator uploads the session.
- Sync window: inclusive through 14 x 24 hours after session end. A coordinator can still add by hand.
- Official course codes come from department Form B: coordinator supplies, server trims and stores uppercase, unique per school, department, level, and semester. Separately, server makes a random 7-byte BLE signal code per course; its first 3 bytes form the filter. Refuse a new course whose filter collides with another in the same school. v02 check value includes the filter.
- One active device per account. Switching needs a coordinator or admin PIN reset (one-time temporary PIN, logged). Add a token version so PIN reset, account lock, device release or logout invalidates tokens. Role revocation does not invalidate authentication; session upload authorization uses appointment history so sessions started before revocation can sync.
- Login: 5 wrong PINs lock the account 15 minutes, doubling on repeats, plus a high per-IP limit. Use a native hashing library. Never store or log raw PINs or tokens.
- HOD: login with department code + name, no PIN, read-only endpoints, long random code, rate limit, log every login (name, time), rotation by script. Never return student phone numbers to HOD endpoints.
- Admin: email + password login, separate from student login. Endpoints for student search, appoint, revoke, coordinator PIN reset, "This is not me" reports, audit log.
- Face photo: optional small JPEG after account creation, store outside the database in private object storage, serve only to the student, the student's coordinators and the admin.
- Per-school settings are returned at login. A switched-off feature is refused by the server, not just hidden.
- Reports: matricule beside name, alphabetical, current semester only. Marks = percentage x maximum (5, 10, 15, 20, 30 or 1 to 100).
- Fee, wallet and Note Hub come later (phases 8 and 9) behind per-school flags. Fapshi for payments. Wallet pays out only to the number registered at sign-up.

## Build order

1. Schools, settings, roles, classes, semesters, audit log. 2. Signal v02 and session upload on the server. 3. Coordinator-made courses. 4. Accounts and security (registration without roles, photo, role grant, device binding, lock, reset, "This is not me"). 5. HOD and admin endpoints. 6. Coordinator tools (manual add, appointments, reports, marks). 7. `GET /api/v1/app-version` with recommended and minimum versions.

Admin work for school/department structures, HOD codes, semesters and ordered level maps is done by scripts. Admins toggle carryover courses and fee activation/grace days through the admin settings route; audit each change.

The Phase 2 server trust milestone is not complete in the current scaffold. Do not add session upload, attendance sync, or manual-mark endpoints without user identity, coordinator appointment-history, and course models. Revisit those endpoints and their end-to-end acceptance checks in Phase 6, after Phases 4 and 5 provide the account and appointment foundations and Phase 6 provides courses. QR handover also requires app-side validation.

## Working rules

- One milestone per task and one branch per task. Git operations are authorized when the user requests them or they are necessary to complete the task: Codex may commit, push task branches, create or update pull requests, and merge pull requests after checking their target, diff, and required status. Do not force-push or bypass repository protections or required checks. Push directly to `main` only when the user explicitly requests it. If the required Git hosting tool or credentials are unavailable, finish the local work and report the blocker.
- All new routes under `/api/v1`. Add fields only, never remove or rename. A breaking change is `/api/v2`.
- Validate every input with zod. Database constraints enforce uniqueness. Sync is idempotent.
- Schema changes through numbered migrations only. Two-step removal: add, deploy, remove later.
- Never log PINs, tokens or session secrets. Never send the session secret to students.
- If the earlier backend base is recovered, keep its parked trust-model code (`src/services/signal-check.js`, `src/trust-config.js`, migration 002 trust columns, `test/trust-model.test.js`) unchanged until Tontu decides reuse, revise or delete. These files are not currently present in this workspace.
- Each test suite creates its own department and school fixtures. Do not query the shared seeded row (`ORDER BY id LIMIT 1`).
- Fix the Clerk-era leftovers: the auth is built in-house now.
- Run `npm test` and report the result honestly, including failures that predate your change.
- After every task/prompt that changes project files, review all changed files and update every affected companion document before finishing. Add a newest-first dated entry to `CHANGELOG.md` for every project change. Review `API-CONTRACT.md` on every task; update it in the same change whenever a route, request/response field, error, authorization rule, or API behavior changes, and verify it remains accurate when no API contract change is needed. Update affected screen/spec cross-references too. Never make a no-op contract edit just to touch the file.

## Contract changes to apply (in order of the build)

Replace 48 hours with 14 days. Add the signed grant to the login response. Add school settings to the login response. Add admin and HOD routes. Add photo upload. Add session upload with secret and v02 sync fields. Mark manual-add and app-version routes as target until built.
