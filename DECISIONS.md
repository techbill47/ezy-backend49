# Decisions

Decision log updated Dec 10 2026. `PRODUCT-SPEC.md` and `REBUILD-PLAN.md` are the masters. Tontu's explicit decisions in chat take precedence over every Markdown file, including this one.

Status: **Decided** (locked product or implementation choice), **Default** (configurable school/product default), **Validation** (empirical test required; not a protocol decision), **Operational** (deployment input), **Superseded** (history only). No active Proposed choices remain after Dec 10 2026.

## Product

| Decision | Meaning | Status |
|---|---|---|
| No lecturer accounts at launch | Lecturer is plain text on a course. Seams left so a school can enable lecturers later. | Decided |
| Everyone registers as a student | No role choice at registration, no coordinator code. | Decided |
| Coordinators assigned before each semester | The team meets all coordinators before the semester. They create normal student accounts and give matricules; the team assigns them in the admin website and creates the courses with them. A Refresh icon in Settings loads the role; a Switch icon in the bottom nav then toggles Student and Coordinator view of the same account. It lasts the whole semester and works offline after the first load. | Decided |
| Offline role grant | Ed25519 signature over canonical UTF-8 JSON, base64url signature, pinned public keys by keyId with overlap during rotation. Valid until = semester end + 14 calendar days. Server validates appointment history at upload. | Decided |
| Coordinators create courses | Registered together with Tekcon on launch day. Joint courses: one copy per coordinator. | Decided |
| Backup coordinators | Allowed, behind a per-school flag. Handover by QR scan at session start. | Decided |
| HOD website | Plain website, same API. Department code + typed name, no PIN, read-only. Sees classes, courses, students, top students, at-risk. | Decided |
| HOD sees no student phone numbers | Code can be forwarded, so hide them. | Default |
| Admin website | Responsive site on same API, email + password. Schools, departments, HOD codes and settings stay on scripts. | Decided direction |
| One phone per account | Switching phone needs a PIN reset by the coordinator. | Decided |
| Face photo at registration | Live, face only, small, visible to own coordinators and admin, not used for check-in. | Default (Tontu leaned yes) |
| Matricule format | `UBa` + year (2 digits) + school letter + 4 digits. | Decided |
| English only at launch | Text ready for French. | Default |
| Risk alert | About 50% after 3 sessions, per school. | Default |
| Wallet and Note Hub in the build | Wallet simplest layout. Each feature switches on per school. | Decided |
| Fapshi | Integrated in the March build for the wallet. Fee uses Mobile Money through Fapshi, not the wallet balance. | Decided; fee source Default |
| Fee | 500 FCFA per student per semester, coordinators free. Fee switch stays off until school authorization; school sets the grace days. After the configured deadline the whole service locks. | Decided rule; duration is school configuration |
| Pilot vs launch | Decided in March from the state of the app and the school's answer. | Decided |
| Wallet phone number | One fixed number set at registration for deposits and withdrawals. | Decided (earlier) |
| Reports | Matricule beside each name, alphabetical, PDF plus Excel or CSV, current semester only. | Decided |
| Onboarding and Tekcon splash | Show only on first open after install. | Decided (earlier) |
| Logo | Five-node green molecule on near-black. | Decided |

## Attendance and signal

| Decision | Meaning | Status |
|---|---|---|
| Offline-first | Only login, registration, course creation, appointments and reports need internet. Starting a session, broadcasting, check-in and queueing work offline. | Decided |
| Signal version 02 | 16 bytes: marker `EA5E`, version `02`, session number (4), slot (2), course filter (3), check value (4). Needed for iPhone; version 01 never worked on real phones. | Decided |
| Version 01 retired | Demo-v0 signal. Not read by new apps. | Decided |
| Session identity and secret | Broadcaster phone makes random session number and secret offline. Students never receive the secret. | Decided |
| Slot length | 120 seconds. | Decided |
| Course filter derivation | First 3 bytes of the 7-byte course code, with same-school collision refusal. | Decided |
| Check value | First 4 bytes of HMAC-SHA256(version, session, slot, filter), keyed by session secret. | Decided |
| Attendance time | Session start + slot x slot length. Only the broadcaster clock gives session start. | Decided |
| Early check-in | Before session upload returns `pending`, stays queued. Outcomes `ok`, `duplicate`, `rejected`, `pending`. | Decided |
| Sync window | 14 days, with a countdown on the phone. After it the check-in is deleted and the student stays absent. Supersedes 48 hours. | Decided |
| Count from session end | 14 x 24 hours from session end; boundary inclusive. | Decided |
| "Expired, not marked" note in history | Delete signal payload; preserve local history note. | Decided |
| Check-in confirmation | Phone lock: fingerprint or Face ID, then phone passcode. Account PIN is not used. | Decided |
| No phone lock | Student creates a local check-in PIN stored only on that phone. | Decided |
| Device dedupe | One device cannot self-mark two accounts in a session. | Decided |
| Face check at check-in | Not implemented for now. | Decided |
| Manual add | Add-only, audited, shown differently in reports. | Decided |
| Hall beacons | Repeaters fed by the coordinator phone, replaying the same 16 bytes. Optional step in Start session. | Decided direction |
| Beacon range | Test per hall; provision lowest power that reaches back row and not corridor. | Validation |
| Screen off | Launch uses foreground app and awake screen for all phones; Android foreground-service support only after combination passes matrix. | Decided policy; validation |
| Native Bluetooth | Kotlin and Swift modules behind the Flutter transport; Flutter BLE plugins removed. | Decided; real-phone tests pending |

## Platform and operations

| Decision | Meaning | Status |
|---|---|---|
| Flutter app, Android + iPhone | One app for students and coordinators. | Decided |
| Backend | Node 20, Express, plain JavaScript, PostgreSQL, zod, `node:test`. Reuse the existing base. | Decided |
| Authentication | Built in-house: matricule + PIN. Native hashing library. 5 wrong PINs lock the account 15 minutes, doubling on repeats. | Decided; lock numbers Default |
| Database | Local PostgreSQL on each laptop for development (migrate + seed). Hosted online before March. Provider choice is operational. | Decided architecture |
| Storage for photos and notes | Private object storage outside database; provider is deployment choice. | Decided architecture; operational provider |
| iOS builds | Windows team: cloud build service (for example Codemagic) to TestFlight, Apple Developer account. Real iPhone available for testing. | Decided direction |
| Updates | App-version enforcement never locks users out or blocks offline capture. A separately configured unpaid-fee lockout can block the full service after its deadline. | Decided |
| Phases | Core attendance first; fee, wallet, Note Hub follow. March ships what is ready. | Decided |
| Team | Tontu: design, spec, docs. Leonard: native BLE and Flutter bridge. Herman: backend, then beacon firmware. | Decided |
| Workflow | One milestone per task, one branch per task, pull request into main, never push to main, another teammate reviews. | Decided |
| Repositories | Visibility and organization placement are team operations. | Operational |

## Startup presentation decision (Dec 13 2026)

- App opening displays the Tekcon wordmark and animated Z loader, then checks secure storage. A missing/blank access token routes to sign-in/create-account; a saved access token routes directly to student home. Remove the sample startup dashboard and local role switch from the app flow.
- Token presence is a local route decision, not server validation. Wire `GET /me` when the API is available. Use the supplied Z mark as an Android adaptive icon with a black background and vector foreground; iOS uses the supplied full-bleed black icon artwork.

## Locked implementation decisions (Dec 10 2026)

| Area | Decision |
|---|---|
| BLE v02 | 120-second slots; 3-byte filter is first 3 bytes of random 7-byte course code; refuse same-school filter collision; check value is first 4 HMAC-SHA256 bytes over version + session + slot + filter; 32-byte secret represented as lowercase hex in API JSON. Frozen vectors are in `BLE-SIGNAL-SPEC-v2.md`. |
| Session/time | 14-day window is inclusive through session end + 14 x 24 hours. Early-end slot timestamps after `endedAt` are invalid. Session end is `endedAt`, otherwise start + duration. |
| Session idempotency | Client creates UUID `clientSessionId`; session upload is idempotent on course + session number and same body. Client IDs map to server session IDs. Coordinator IDs are informational; server authorizes from appointment history. |
| Offline manual marks | Queue by client session UUID and stable mark UUID. Upload the session first, then replay manual marks with idempotency keys. |
| Role grant | Ed25519 signature over canonical UTF-8 JSON; base64url signature; bundled public keys by key ID; overlapping keys during rotation; expires semester end + 14 calendar days. |
| Device binding and tokens | Random 128-bit installation ID persisted in secure storage, explicitly not hardware attestation. Access token 30 days, rotated on refresh; token version invalidated on PIN reset, lock, device release or logout. Role revocation does not invalidate authentication tokens: historical session uploads must remain possible, while the server checks appointment history for each action. |
| Marks | Round to nearest integer, half up. |
| Fee lockout | When an enabled fee is overdue, the service is locked; only login, refresh, fee/payment, account support and app-version functions remain accessible. Offline capture is disabled after the cached pay deadline. The number of days before lockout is configurable and must be set by the school before fees are enabled. Already queued marks are preserved and sync after payment restores service. (Supersedes prior sync-during-lockout decision.) |
| Carryover courses | When the school admin setting is on, students may enroll themselves in department courses from lower academic levels. A student's active course filters are the courses for their class plus explicitly enrolled carryovers. The setting is off by default. |
| Live attendance feed | When a student confirms and has internet, submit the check-in immediately. Server-accepted check-ins appear in the coordinator's live session feed. If session upload is not yet known, server returns pending; student retries and the coordinator sees it once verified. Offline students retain the local queue. Show online accepted, pending and offline counts separately. |
| Academic-year progression | Keep one account, matricule, PIN and persistent profile. At year change, update the student's class/level and archive prior-year enrollment state; never delete the account or create a duplicate. Previous attendance remains subject to retention policy. |
| Account deletion | Provide in-app deletion request and a public web deletion path. Delete account data that is not subject to a disclosed retention or legal hold; revoke tokens/devices and retain only the minimum records needed for the stated retention period. |
| PIN change | Logged-in student can change PIN with current PIN; reset flow remains for lost PIN. |
| Temporary PIN reset | Admin-issued 4-digit temporary PIN expires 30 minutes after issue, is single-use, releases the bound device, invalidates tokens, and requires a new account PIN. |
| Logout with queued marks | Warn that queued check-ins will remain only on this phone until sync/expiry; allow cancel or confirm logout. |
| Wallet | Lock options 30, 90, 180 days; no EZY fee or early-withdrawal penalty; early release only by audited admin action after office visit. |
| Wallet step-up (implementation default) | Draft API prompts for the account PIN on each deposit, withdrawal and locked-fund selection. Never log the PIN. Confirm the exact step-up method with Tontu before Phase 8 implementation. |
| HOD | Code is 32 random bytes base64url, rate limited, rotation invalidates prior HOD tokens. Log name, department, timestamp and outcome; no student phone or photo in HOD responses. |
| Rate limits | Student PIN lock: 5 wrong attempts, 15 minutes, doubling on repeated lockouts; additionally 100 login attempts per IP per 15 minutes. HOD: 10 failed logins per IP per 15 minutes, token lifetime 12 hours. Admin: 5 failed passwords lock account 15 minutes and 20 attempts per IP per 15 minutes. Return 429 at the IP limit. |
| Note Hub | Upload is published immediately; reports are recorded for admin review, not pre-moderation. Files use private storage and short-lived signed URLs. |
| Account deletion policy (pilot v0.1) | Tontu approved on 2026-12-23, with review required before launch. Confirm identity; complete within 30 days. Keep requests pending for wallet balance, pending payment/open dispute, an unhanded coordinator role, or an all-data legal hold. Delete or irreversibly anonymise phone, PIN hash, sessions/tokens, device/push identifiers, analytics identifiers, personal Note Hub data, and profile fields not covered by a retention rule. Retain attendance identity/status for 12 months after academic year end; payment/wallet accounting for 10 years; security/audit logs for 12 months; deletion request ID/dates/outcome for 3 years. Backups expire within 35 days and deletions must be reapplied after restore. Holds are privacy-officer managed, scoped, reviewed every 90 days, and pause only covered data. Notify the user of retained data unless law forbids. Complete only after deletion succeeds and every retained item has an expiry or hold. |
| Data retention legal review | The pilot deletion policy above is approved for pilot implementation, not a claim of legal compliance. Complete local legal review of consent, student/photo data, HOD access, retention/deletion, and cross-border hosting before launch. |
| Phone-lock confirmation | Phone biometrics/passcode/local PIN confirm intent and prevent accidental marks; they are not identity verification. |
| Roster checks | No roster validation at initial registration for launch; matricule format and uniqueness only. |
| Role revocation review | No extra manual review of sessions uploaded after revocation for the initial release. Continue to validate appointment at session start and audit uploads. |
| Release policy | 14 days notice before minimum-version increase; each release supported for at least 60 days. |
| BLE foreground policy | Launch requires app foreground and screen awake for coordinators and students on both platforms. Enable Android foreground-service broadcasting only on individually tested device/OS combinations. |
| QR handover | Base64url canonical JSON; random nonce; five-minute expiry; display only; secret stored only in secure storage on receiver; never log or back up QR payload. |
| Hall beacon | Phase 10: per-beacon 32-byte provisioned key; encrypted GATT challenge/HMAC-SHA256 authentication; max 60 slots / 2-hour table; 8-hour school-day battery target; provision by hall name. |
| Registration consent | Consent/privacy screen comes before collecting account details; photo is optional and can be skipped. |

Physical device compatibility, beacon range, and battery cost are measurements, not unresolved product choices. Record them in the BLE test matrix before claiming support.

## Superseded

| Old decision | Replaced by |
|---|---|
| Three account types including lecturer | No lecturer accounts at launch |
| Coordinator registration with a shared code | Admin appointment |
| 14-day signed role grant | Semester-long grant, renewed by Refresh |
| Signal version 01 (demo short code) | Version 02 |
| Shared 7-byte course code on air | 3-byte filter + 4-byte check value |
| 48-hour sync window | 14 days |
| Account PIN as fingerprint fallback | Phone passcode, or local check-in PIN |
| Clerk auth, Monetbil payments, Expo frontend (older notes) | In-house auth, Fapshi, Flutter |
| Wallet removed from scope (Oct) | Wallet is back, per-school switch |
