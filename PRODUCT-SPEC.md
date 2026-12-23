# EZY Product Spec

Updated Dec 10 2026. Master direction for both repos. Tontu's decisions in chat outrank every Markdown file. Decision status is Decided, Default, Validation, Operational or Superseded. Detailed rules live in `DECISIONS.md`, `BLE-SIGNAL-SPEC-v2.md`, `API-CONTRACT.md`, `SCREENS-SPEC.md` and `REBUILD-PLAN.md`.

Implementation defaults were locked on Dec 10 2026. For signal, token, role-grant, expiry, wallet, note moderation, and consent details, `DECISIONS.md` and the detailed contracts are authoritative; earlier Proposed/Open labels in this document are historical.

## What EZY is

A phone-based attendance system for Cameroonian universities, built by Tekcon. Students check in by Bluetooth, with or without internet. Class coordinators run sessions and get reports. Heads of department (HODs) see department data on a website. Wallet and Note Hub come after attendance. First school: NAHPI, University of Bamenda.

One Flutter app for Android and iPhone (students and coordinators), one read-only HOD website, one admin website, one Express backend.

## Accounts and roles

| Account | Where | Login | What it can do |
|---|---|---|---|
| Student | App | Matricule + 4-digit PIN | Check in, see own history, share proof PDF, pay the fee, wallet, Note Hub |
| Class coordinator | Same app, same account | Same | Everything a student does, plus create courses for the class, start sessions, add a student by hand (add-only), reset class PINs, reports and marks, appoint a second coordinator. Exempt from the semester fee |
| HOD | Website | Department code + name, no PIN | Read-only department views and exports |
| Tekcon admin | Admin website, scripts | Email + password | Appoint and revoke coordinators, reset coordinator PINs, handle "This is not me" and account-deletion requests, and control carryover/fee switches. Scripts create schools, departments, HOD codes, semester dates and ordered class levels |

There are no lecturer accounts at launch. A lecturer is a plain name on a course. The design keeps seams so a school can switch lecturers on later (see Lecturer seams).

### Registration

- Everyone registers as a student. There is no role choice and no coordinator code.
- Fields: school, department, level, matricule, name, phone, 4-digit PIN, then a live face photo (Default, see Privacy).
- The matricule is checked against the school's configured pattern and stored in one standard case. NAHPI pattern (Decided): `UBa` + 2-digit entry year + 1 school letter (`E` NAHPI, `C` Higher Institute of Commerce and Management, `L` Law) + 4 digits (may start with 0). Test it on at least 5 real formats before release. Other school patterns are configuration, not code changes.
- A consent screen and privacy policy link come before the account is created.
- "This is not me": if a matricule is already registered by someone else, the real student can report it. The report goes to the admin, who can reset the account.
- Registration has no university-roster gate for the first release. The app validates matricule format and uniqueness only.

### Becoming a coordinator (Decided, Nov 21)

1. Before every semester the EZY team meets all the class coordinators. Each creates a normal student account and gives their matricule. The team assigns them as coordinators in the admin website (search matricule, check name and photo, pick class, appoint) and creates the courses with them. Each appointment is written to the audit log.
2. The coordinator taps the Refresh icon in Settings (the app also refreshes at login). The app downloads the signed role grant, the class, the courses and the course filters. A Switch icon then appears in the bottom navigation.
3. Switch moves between Student view and Coordinator view of the same account. It is not a second login, so it works offline and respects one phone per account. After the first load, switching works at any time, offline included, for the whole semester.
4. The role lasts for the semester. Before the next semester the team meets the coordinators again and assigns them again.
5. A permanent second coordinator (at most 2 per class, enforced by the database) is appointed at the same meeting, or later by the first coordinator in the app. The second coordinator also taps Refresh. A one-session backup coordinator exists only where the school flag is on.

### Offline role grant (Decided; lifetime changed Nov 21)

Starting a session works offline, so the phone cannot ask the server for the role.

- The grant says "this user is coordinator of class X, valid until date Y". The server signs it, the phone stores it in secure storage and checks signature and expiry with no internet.
- Y = end of the school's current semester plus 14 calendar days. Semester dates live in a per-school semester record that the admin sets by script and can extend. Never hard-code pilot or launch dates.
- Refresh renews the grant. A coordinator removed mid-semester keeps the Switch until their phone next refreshes, but the server rejects any session started after the removal.
- Actions that need internet (appoint, create course, reset PIN, server reports) are checked live by the server.
- At session upload the server checks that the uploader was an appointed coordinator of that class at the session start time, using the appointment's valid-from and valid-until dates, not the current state. If yes, accept (a coordinator removed afterwards still gets their attendance saved). If no, reject the whole session and its check-ins.

### One phone per account (Decided)

One active device. Switching phones needs a PIN reset by the student's coordinator (or the admin for coordinators).

## Courses

- Coordinators create the courses for their own class. On launch day Tekcon sits with every coordinator and registers the courses together. Source of truth is the department's Form B list for the semester.
- A course has name, code, credit value and one or more lecturer names as plain text. Starting a session asks which lecturer is teaching when there is more than one.
- Joint courses (for example Mathematics for Engineers): each coordinator creates a copy for their own class and runs their own session.
- Creating a course needs internet. Starting a session and checking in do not.
- Coordinators enter the official course code from the department's Form B. The server trims it and saves it in uppercase, and rejects a duplicate within the same school, department, level, and semester. Separately, the server makes a random 7-byte BLE signal code and derives the 3-byte course filter from its first three bytes; the server refuses same-school filter collisions. Student phones download their class course filters at login.
- Carryovers/resits: when the school-admin `carryoverCourses` switch is on, students may browse department courses in lower levels and enroll themselves. The app downloads filters for their own-class courses plus enrolled carryovers. It is off by default and requires internet to enroll; existing filters work offline.
- Year advancement: at year rollover, the student confirms their next level/class. Keep the same account, profile, matricule and PIN; retain previous attendance under its original course and class history. Do not delete/recreate accounts. This is self-reported because no roster is required.

## Attendance

- A student is marked present only when their phone hears the correct signal and they confirm, or when a coordinator adds them by hand. No typed codes. Phone-lock confirmation prevents accidental check-ins; it does not prove the user's identity.
- Signal format: version 02, see `BLE-SIGNAL-SPEC-v2.md`.
- Confirmation uses the phone's own lock: fingerprint, or Face ID on iPhone, then the phone passcode. A student whose phone has no screen lock creates a local check-in PIN stored only on that phone (Decided). The account PIN is not used, so confirmation works offline.
- Offline queue and 14-day window: every unsynced check-in shows a countdown from session end; window is inclusive through 14 x 24 hours. After expiry delete the payload and keep an "expired, not marked" local history note.
- Sync outcomes: `ok`, `duplicate`, `rejected`, `pending`. Sync is idempotent.
- Manual add is add-only. Nobody can remove or cancel a present mark, and there is no "late" status. Each manual mark stores who added it and when, with an optional note, and reports show manual marks differently.
- A coordinator who starts a session is marked present automatically.
- A starter can have only one active session.
- Large halls: a second coordinator's phone (QR handover) or, later, a hall beacon.
- Beacons are phone-fed repeaters (see signal spec). Start session has an optional "Connect hall beacon" step and Live session shows a "Beacon live" chip.
- At launch, all coordinators keep EZY open with the screen awake and students scan with the app open. Enable Android foreground-service broadcast only on device/OS combinations that pass the test matrix.
- Live feed: when a student confirms while online, submit the check-in immediately. Accepted marks appear in the coordinator's live feed. If the session is not yet on the server, retain the item as pending and reconcile when the coordinator uploads it. Offline students retain their local queue and are not shown as present to the coordinator until sync. Display accepted, pending and offline counts separately.
- Hall beacon range has no measured figure yet; it is tested hall by hall and the transmit power is set per hall (see the signal spec).
- Anti-cheat: one phone per account and device dedupe (one device cannot self-mark two different accounts in one session). The face-check at check-in is not implemented for now.

## Reports and marks

- PDF works offline in the app; Excel or CSV export is added.
- Reports list students alphabetically by name with matricule beside each name.
- Session report: every student in the class, present or absent, manual marks shown differently.
- Course summary: per student across the semester.
- Marks conversion: attendance percentage x maximum (5, 10, 15, 20, 30 or custom 1 to 100), rounded half up to a whole mark, counting only the current semester's sessions. Semester dates are configured per school. Sessions still inside their 14-day sync window can change; coordinators are warned.
- Risk alert: about 50% after at least 3 sessions, both numbers set per school (Default).
- Proof of attendance PDF for the student.

## HOD website (Decided)

A plain responsive website on the same API, not Flutter web. Login with a department code and a typed name, no PIN. Read-only.

Views: department overview, classes, class detail, courses, course detail, students, student profile, top students, at-risk students, exports (PDF, Excel or CSV).

Code risk: the code unlocks named student data and can be forwarded on WhatsApp. So: long random code, read-only, log every login with name and time, rate limit, and Tekcon can rotate the code. Student phone numbers are hidden from the HOD view (Default). A PIN can be added later without changing the design.

## Admin website (Decided direction)

A responsive website on the same API so staff can use it from a phone. Real login (email + password) because it can appoint people. Screens include login, student search, coordinator appointments/revocation, audit log, deletion requests, and school settings for carryover and fee switches. Schools, departments, HOD codes and semester/level structure stay on scripts for now.

## Per-school settings

Stored per school and downloaded at login so the app follows them offline. A switched-off feature is hidden in the app and refused by the server.

| Setting | NAHPI default | Effect |
|---|---|---|
| Who creates courses | Coordinator | `lecturer` for a school that wants it |
| Backup coordinators | On | Off removes it from app and API |
| Second permanent coordinator | On | Max 2 per class |
| Lecturer accounts | Off | Enables lecturer login, registration and approval |
| Semester fee | Off until the school agrees | 500 FCFA per semester, then lockout rules apply |
| Wallet | Off until ready | See below |
| Note Hub | Off until ready | See below |
| Risk alert | 50% after 3 sessions | Per school |

## Lecturer seams (build no lecturer feature now)

1. Permissions live in a role-to-actions table, not scattered role checks.
2. A session records `started_by` as any authorised user.
3. A course stores `created_by` and who may run it.
4. Course-to-class is many-to-many from day one.
5. A per-school setting says who creates courses.
6. Lecturers would use the same approval path as appointments.

## Fee, wallet and Note Hub

All three switch on per school; March ships whatever is ready. Build order: attendance, then Fapshi fee and deposit, then wallet, then Note Hub. Fapshi is integrated for the wallet either way. Whether March charges is decided with the school, and whether March is a pilot or a full launch depends on the state of the app.

- **Fee:** 500 FCFA per student per semester, class coordinators free. Fee stays off until the school authorizes it and sets the grace period. At the configured deadline the whole service locks until payment; only account access, support, payment and app-version functions remain. Preserve offline queued marks and sync them after payment restores access. The app uses its last server-issued deadline offline, but a modified device clock cannot be fully prevented without server contact. Default payment is Mobile Money through Fapshi, not from the wallet balance.
- **Wallet (Decided):** simplest possible layout: balance (available and locked), Deposit and Withdraw buttons, short history. Deposit can lock funds for 30, 90 or 180 days. One fixed phone number is set at registration: deposits and withdrawals must use that number. Re-enter the account PIN to confirm deposit, withdrawal or lock selection. EZY charges no fee or early-withdrawal penalty; early release requires an audited admin action after an in-person office visit.
- **Note Hub (Default):** PDFs and images; any student can upload to their department's courses; a report button; free; browsing and upload need internet; saved notes are readable offline.

## Privacy and data

- Collect only what the app uses. Consent screen at registration. Provide an in-app account-deletion request and an external web deletion path. Google Play requires both an in-app and external deletion path; Apple requires an in-app deletion option. Complete local legal review of Cameroon Law No. 2024/017 and publish consent, retention and deletion handling before pilot.
- Never store raw PINs. Never log PINs or tokens.
- Face photo (Default): optional, taken live in the app after account creation, shrunk to about 30 KB, shown only to the student, their coordinators and the admin (not the HOD), used only to recognise people, never to verify check-in. Fallback initials if skipped or the camera fails. Private object storage.
- Final attendance/photo retention periods must be agreed with the school and reviewed locally for legal obligations before publication; do not hard-code an assumed duration. Preserve only the minimum records covered by a disclosed retention basis after an account deletion request.

## Platforms and releases

- Flutter, Android and iPhone. Native Kotlin and Swift Bluetooth modules behind one Flutter interface.
- Updates never lock anyone out. `GET /api/v1/app-version` returns recommended and minimum versions; below recommended is a gentle banner; below minimum asks for an update but offline capture still works and nothing queued is lost. Give 14 days notice before raising minimum; support a release for at least 60 days.
- Android through Google Play testing tracks, iPhone through TestFlight (Apple Developer account, $99 a year; builds last 90 days). The team develops on Windows, so iOS builds run in a cloud build service such as Codemagic. Free Apple ID builds on a Mac expire after 7 days.
- English only at launch, text ready for French. Local notifications only at first; server push later.

## Design

Order: visual identity and components, student core flow, coordinator flow, HOD website, admin website. Logo (Decided): supplied Z mark in neon green and white on a near-black square. Start palette: dark navy `#0C1B2A`, neon green `#00FF87` (light mode `#008040`), pill buttons, 16px cards, Material 3. The full screen list is in `SCREENS-SPEC.md`. Every screen has loading, error and empty states and works with the offline banner. App opening shows the Tekcon wordmark and animated Z loader, then checks secure storage: no access token goes to sign-in/create-account; a saved access token goes to the student home. The home shows an empty state until account data is connected. Token presence is a local routing check; connect `GET /me` to validate the server session when the API is available.

## Out of scope for launch

Lecturer accounts, face check at check-in, server push, French text, hall-ID location proof, per-lecturer analytics.

## Locked implementation details (Dec 10 2026)

- BLE v02 uses 120-second slots and HMAC-SHA256 truncated to four bytes over version, session number, slot and course filter. Course filter is the first three bytes of a separate server-generated random seven-byte BLE signal code; same-school collisions are refused. The official Form B course code is separate. Secret is 32 random bytes, lowercase hex only in session-upload JSON.
- The sync window is inclusive through 14 x 24 hours after session end. Early end excludes slots after the end timestamp. Client session UUIDs make offline session and manual-mark retries idempotent.
- Signed coordinator grants use Ed25519, canonical UTF-8 JSON and base64url signatures. Grants expire 14 calendar days after semester end. Access tokens last 30 days and rotate on refresh.
- Fee lockout blocks service after a configurable school-set deadline; queued check-ins remain stored and sync once paid. Wallet lock periods are 30, 90 or 180 days, with account-PIN step-up. Note Hub uploads publish immediately and use private storage with short-lived links.
- Registration consent appears before details are collected. Photo is optional. BLE operations require the app foreground and screen awake unless an Android device/OS pairing has passed the matrix.
