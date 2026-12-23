# EZY API Contract

Full-app draft v0.4, Dec 10 2026. Replaces v0.3. Covers every area in PRODUCT-SPEC, SCREENS-SPEC and DECISIONS. Base path: `/api/v1`. Tontu's chat decisions outrank this file.

## How to use this file (read first, Codex and humans)

- Master copy lives in `ezy-backend`. Frontend keeps an identical copy. Any route change updates this file in the same pull request, and the frontend copy is replaced with the new version.
- Never invent fields, endpoints or error codes. If a screen needs data this file does not have, stop and ask.
- Status labels on every endpoint: **Target** (not built yet), **Built** (live), **Reserved** (not at launch, shape kept so nothing breaks later). Contract decisions are frozen in `DECISIONS.md`; empirical BLE compatibility remains a release gate.
- Frontend mock phase: put every server call behind one data layer that returns fake data in exactly the shape written here. Swap in the real client when the backend slice is ready.
- Add fields only, never remove or rename. A breaking change becomes `/api/v2`.

## 1. Conventions

- JSON in and out. Exceptions are file upload (multipart) and file download.
- Ids are opaque strings. Never parse them.
- Times: ISO 8601 UTC with `Z` (for example `2026-12-14T09:30:00Z`). Dates: `YYYY-MM-DD`. Money: integer XAF (FCFA), no decimals.
- Auth header: `Authorization: Bearer <token>` on every endpoint except those marked Public.
- Headers the app sends on every call: `X-Device-Id`, `X-Platform` (`android` or `ios`), `X-App-Version` (for example `1.0.0`). `X-Device-Id` is a random 128-bit installation ID stored in secure storage; it is not hardware attestation and must not be described as proof of a physical phone.
- Access token lifetime is 30 days. Refresh rotates the token. PIN reset, account lock, device release, or logout revokes the token version immediately. Role revocation leaves authentication valid so a coordinator can upload sessions started while appointed; the server checks appointment history for every protected action. Refresh is online and uses the existing bearer token.
- Lists use cursor paging where long: request `?limit=50&cursor=<opaque>`, response `{ "items": [...], "nextCursor": "..." | null }`. Short lists (courses, class members) may return plain arrays, noted per endpoint.
- Every side-effect POST that can be retried takes an `Idempotency-Key`; money uses a UUID key. Reuse returns the original result and payload mismatch returns `IDEMPOTENCY_CONFLICT` (409).
- Names in lists are sorted alphabetically by name, matricule beside the name.
- Never return or log PINs, tokens, session secrets or student phone numbers outside the owner's own account. HOD endpoints never return phone numbers or photos.

### Error format

```
{ "error": { "code": "SOME_CODE", "message": "Readable text", "details": {} } }
```

### Error codes

| Code | HTTP | Meaning |
|---|---|---|
| VALIDATION_FAILED | 400 | Bad or missing input. `details.fields` lists them |
| UNAUTHORIZED | 401 | Missing, expired or wrong token or credentials |
| PAYMENT_REQUIRED | 402 | Semester fee unpaid after configured deadline. Only login/logout, refresh, fee/payment, deletion/support and app-version routes remain available |
| FORBIDDEN | 403 | Logged in but not allowed (wrong role, not your class) |
| FEATURE_OFF | 403 | Feature switched off for this school |
| NOT_FOUND | 404 | |
| MATRICULE_TAKEN | 409 | Matricule already registered. App offers "This is not me" |
| DEVICE_NOT_ALLOWED | 409 | Account is bound to another phone. Needs a PIN reset |
| COURSE_EXISTS | 409 | Official Form B code already exists for this school, department, level, and semester |
| COURSE_FILTER_COLLISION | 409 | Server could not give the course a unique filter, retry |
| SEMESTER_UNAVAILABLE | 409 | No current configured semester exists for carryover enrollment |
| SEMESTER_AMBIGUOUS | 409 | More than one active coordinator appointment matches the class and semester |
| SESSION_NUMBER_CONFLICT | 409 | Session number already used for this course with different data |
| SESSION_REJECTED | 422 | Session upload failed validation or coordinator appointment check; none of its signal marks are accepted |
| IDEMPOTENCY_CONFLICT | 409 | Idempotency key was reused with a different request body |
| UNSYNCED_DATA | 409 | Local attendance queue must be synced or its loss explicitly acknowledged before account deletion |
| ALREADY_APPOINTED | 409 | |
| COORDINATOR_LIMIT | 409 | Class already has 2 coordinators (database cap) |
| PHASE_NOT_READY | 409 | Requested workflow depends on a later phase's server model |
| POLICY_REQUIRED | 409 | Approved operational or retention policy is required before this action |
| DELETION_BLOCKED | 409 | Account deletion has unresolved blockers; `details.blockers` lists reason codes |
| PIN_CHANGE_REQUIRED | 403 | A one-time reset PIN must be replaced before other account actions |
| ACCOUNT_LOCKED | 423 | 5 wrong PINs. `details.retryAfterSeconds` |
| UPDATE_REQUIRED | 426 | App below the minimum version. Offline capture is never blocked by this |
| RATE_LIMITED | 429 | |
| INTERNAL | 500 | |

## 2. Shared objects

```
School: { id, name, shortName, matriculeHint, matriculeExample }

Department: { id, name }

Class: { id, schoolId, departmentId, level, name }          // level like "L100" or "Year 1"

Semester: { id, name, startDate, endDate }                  // set per school by the admin, extendable

SchoolSettings: {
  backupCoordinators: bool,
  carryoverCourses: bool,                                 // admin-controlled; false by default
  secondCoordinator: bool,
  lecturerAccounts: bool,                                   // Reserved, false at launch
  whoCreatesCourses: "coordinator" | "lecturer",
  fee: { enabled: bool, amount: 500, currency: "XAF", payWithinDays: integer | null },
  wallet: bool,
  noteHub: bool,
  hallBeacons: bool,                                        // Reserved (phase 10)
  riskAlert: { percent: 50, minSessions: 3 },
  syncWindowDays: 14,
  academicYearRolloverDate: "YYYY-MM-DD" | null,           // school-configured; progression refused while null
  semester: Semester | null
}

User: {
  id, matricule, name, phone, schoolId, departmentId, level, classId | null,
  hasPhoto: bool, isCoordinator: bool, locale: "en",
  enrolledCourseIds: [courseId]                         // own-class courses plus opted-in carryovers
}
// UI shows initials (first letters of the first two names, capitals) when hasPhoto is false.
// The server returns no initials field. The app builds it from `name`.

RoleGrant: {
  payload: { userId, schoolId, classId, role: "coordinator", issuedAt, validUntil, keyId },
  signature: string
}
// null for a plain student. Payload JSON uses UTF-8, lexicographically sorted keys,
// compact separators, fixed fields shown here, and ISO-8601 UTC timestamps. Ed25519
// signature is unpadded base64url over those exact payload bytes.
// Public verification keys ship in the app keyed by keyId; rotate with overlapping keys for
// at least one supported release. validUntil = semester end + 14 calendar days.

Course: {
  id, classId, semesterId, name, code, credits, lecturers: [string],
  filter: string,                                           // 3 bytes, 6 hex chars, not secret
  createdBy
}

ClassMember: { id, matricule, name, hasPhoto, isCoordinator }

Money: integer XAF
```

## 3. Public reference data

### GET /schools (Public, Built)
Returns `[School]`. Short list, no paging. Lets the app support more than one school.

### GET /schools/{schoolId}/registration-options (Public, Built)
```
Returns 200: { departments: [Department], levels: [string], settings: SchoolSettings }
```
Registration shows only what the school allows. Departments and schools are admin-managed reference data, never typed freely.

### GET /app-version?platform=android|ios&current=1.0.0 (Public, Target)
```
Returns 200: { platform, current, recommended, minimum,
               status: "ok" | "update_recommended" | "update_required" }
```
Below recommended is a banner. Below minimum asks for an update but never blocks offline check-in or loses the queue. Give 14 days notice before raising the minimum; support each release for at least 60 days.

## 4. Account and security

Rate limits: student accounts lock after 5 wrong PINs for 15 minutes, doubling on repeated lockouts; additionally cap login at 100 attempts per IP per 15 minutes. Public deletion and “This is not me” requests are capped at 10 per IP per 15 minutes. Admin login locks after 5 wrong passwords for 15 minutes and caps at 20 attempts per IP per 15 minutes. HOD login caps at 10 failed attempts per IP per 15 minutes. Exceeding an IP cap returns `RATE_LIMITED` (429). HOD tokens last 12 hours. Photo and Note Hub files use private object storage; signed file URLs expire after 15 minutes. Account-deletion retention remains draft pending approval; no deletion completion is permitted before approval and required retention support.

### POST /auth/register (Public, Built)
```
Send: { schoolId, departmentId, level, matricule, name, phone, pin,
        consentAccepted: true, deviceId }
Returns 201: { token, user, roleGrant: null, schoolSettings, class: null, courses: [], filters: [] }
Errors: VALIDATION_FAILED (matricule pattern, pin not 4 digits, consent false),
        MATRICULE_TAKEN
```
Everyone registers as a student. No role choice, no coordinator code. Matricule is checked against the school's pattern and stored in one standard case. Matricule is unique per school. The device is bound to the account.

### POST /auth/login (Public, Built)
```
Send: { matricule, pin, deviceId, schoolId? }
Returns 200: { token, user, roleGrant, schoolSettings, class: Class | null, courses: [], filters: [] }
Errors: UNAUTHORIZED, ACCOUNT_LOCKED, DEVICE_NOT_ALLOWED
```
`schoolId` is needed only when the same matricule exists in more than one school. Login includes the same cached app bundle as refresh so the student can start offline after first login.

### POST /auth/logout (Built)
```
Returns 200: { ok: true }
```

### GET /me (Built)
Returns `{ user, schoolSettings }`.

### POST /me/refresh (Built)
```
Returns 200: {
  token, user, roleGrant, schoolSettings,
  class: Class | null,
  courses: [Course],
  filters: [string]
}
```
The login and refresh bundle now includes own-class courses and opted-in carryover courses plus their BLE filters. Refresh rotates the access token and renews the signed role grant from current coordinator appointment and semester records. Grants are Ed25519 signatures over canonical UTF-8 JSON. Coordinator signing requires `ROLE_GRANT_PRIVATE_KEY` and `ROLE_GRANT_KEY_ID`; deployment must distribute matching public keys to supported clients. All authenticated requests require matching `X-Device-Id` and bearer token values tied to the same active device. After a role change the Switch icon appears once the phone refreshes.

### POST /auth/set-pin (Built: current-PIN change only)
```
Send: { currentPin, newPin }              // normal change
  or  { temporaryPin, newPin }            // after a reset by the coordinator or admin; expires 30 minutes after issue
Returns 200: { ok: true }
```
Both current and one-time temporary PIN changes are built. A temporary PIN can authenticate only to install a replacement PIN; the account response includes `user.mustChangePin: true` and omits the coordinator grant until changed. Setting a new PIN clears the temporary credential, bumps the token version and revokes sessions.

### POST /me/academic-profile (Built)
At or after the configured `schoolSettings.academicYearRolloverDate` (`YYYY-MM-DD`), student confirms their current level/class. This is self-reported because no roster is assumed. Server permits only the next ordered level in the same department and keeps the account, matricule, PIN, profile and historical attendance. The date and level/class mapping are operational school configuration; progression is refused when the date is absent or has not arrived.
```
Send: { level, classId }
Returns 200: { user, schoolSettings, roleGrant: null }
```
Any coordinator appointment must be refreshed and reissued for the new class; past records remain attached to their historical class/course.

### POST /me/account-deletion (Built)
Authenticated in-app request. Send `{ acknowledgeQueuedCheckinsLoss: boolean }`. Queued marks are local to the phone, so the server cannot verify whether the queue is non-empty; the client must warn and set the acknowledgement based on its local queue. Returns `{ requestId, status: "pending", scheduledFor }`. The request can be cancelled by the caller before processing. Completion and retention review are admin/operations work and are not implemented in Phase 4.

### DELETE /me/account-deletion/{requestId} (Built)
Cancel a pending request before processing. Returns `{ requestId, status: "cancelled" }`.

### POST /account-deletion-requests (Public, Built)
Web deletion path. Send `{ matricule, registeredPhone, message? }`; always return a generic `{ requestId, status: "received" }` to avoid account enumeration. Rate limited; support staff verify identity before processing. Website must link its privacy/retention explanation and provide request status/contact instructions.

### POST /me/photo (Built; storage adapter required)
Multipart field `photo`, small JPEG (about 30 KB), live camera, face only.
```
Returns 200: { hasPhoto: true }
```
Not forced. Registration works without a photo, then the app prompts the student to add one and the student can skip. The server cannot prove the picture is a live face, so that rule is enforced by the app.

### GET /me/photo (Built; storage adapter required)
Returns the student's own photo (`image/jpeg`) or 404.

### GET /users/{userId}/photo (Target; Phase 5 authorization)
Allowed for coordinators of the same class and for admins only. Never HOD. Returns the JPEG or 404.

### POST /reports/not-me (Public, Built)
```
Send: { schoolId, matricule, name, phone, message }
Returns 201: { reportId }
```
Someone took the real student's matricule. The report goes to the admin.

### Lock and PIN rules (behaviour)
- 5 wrong PINs lock the account 15 minutes, doubling on repeats, plus a high per-IP limit (Default).
- One active device per account. A new phone needs a PIN reset by the coordinator (students) or the admin (coordinators).
- Phase 4 stores PINs as salted scrypt hashes, stores only SHA-256 hashes of random bearer tokens, and binds one 128-bit hex installation ID per account. Five failed PINs invalidate active sessions and lock the account for 15 minutes; subsequent lock periods double. Login is limited to 100 attempts per IP per 15 minutes. Coordinator/admin PIN reset and device release are Phase 5.
- Check-in confirmation uses the phone's own lock (fingerprint, Face ID, phone passcode) or a local check-in PIN. None of that touches the server and the account PIN is never used for it.

## 5. Courses and class (coordinator)

### GET /courses (Built)
Courses for the caller's class in the school's current configured semester (student or coordinator view). Returns `[Course]`.

### GET /me/course-catalog (Built, Carryovers)
When `schoolSettings.carryoverCourses` is on, returns courses in the caller's department whose class level is below the caller's current level, plus their own class courses. Own-class courses are identified separately; lower-level choices are sorted by level then course name. When off, return `FEATURE_OFF`.
```
Returns 200: { courses: [{ courseId, classId, semesterId, className, level, name, code, credits, lecturers, filter,
                           ownClass: bool, enrolled: bool }] }
```

### POST /me/course-enrollments (Built, Carryovers)
Send `{ courseId }`. Enrollment is limited to a lower-level course in the caller's own department while the school flag is on. Returns `{ courseId, enrolled: true }`. Same-class courses are already included and cannot be removed. Duplicate enrollment is idempotent.

### DELETE /me/course-enrollments/{courseId} (Built, Carryovers)
Removes the caller's carryover enrollment. Returns `{ courseId, enrolled: false }`. Historical attendance is retained; course filter is removed from the next local refresh.

### POST /courses (Coordinator, Built)
```
Send: { name, code, credits, lecturers: [string] }
Returns 201: Course
Errors: COURSE_EXISTS, COURSE_FILTER_COLLISION, FORBIDDEN, SEMESTER_UNAVAILABLE, SEMESTER_AMBIGUOUS
```
`code` is the official department Form B code. The server trims leading/trailing spaces, stores it in uppercase, and enforces uniqueness for school, department, level, and semester. The client does not submit `semesterId`: each permanent coordinator appointment is tied to one semester, which supplies the course semester. Course creation requires exactly one active appointment for the caller's class whose validity covers the current time. No matching active appointment returns `FORBIDDEN`; multiple matching appointments return `SEMESTER_AMBIGUOUS`. The server separately generates a random 7-byte signal code for BLE and derives the 3-byte filter from its first 3 bytes. Signal filters must remain unique across the school. Joint courses: each coordinator creates a copy for their own class. `whoCreatesCourses` can be set to `lecturer` per school (Reserved).

### PATCH /courses/{courseId} (Coordinator, Built)
Send any of `{ name, credits, lecturers }`. Code and semester are not editable. Requires the caller to have an active coordinator appointment for the course class and semester. Returns `Course`.

### GET /class/members?query= (Coordinator, Target)
Returns `[ClassMember]`, sorted by name. Used for appointments and PIN resets.

### GET /courses/{courseId}/members (Coordinator, Built)
Returns the enrolled roster for this course, including carryover students, sorted by name. Used for manual attendance and course reports.

### POST /class/members/{userId}/reset-pin (Coordinator, Target)
```
Returns 200: { temporaryPin: "1234", expiresAt }
```
One-time temporary PIN, shown once. Also releases the phone (one phone per account). Written to the audit log. The student then calls `POST /auth/set-pin` with `temporaryPin`.

## 6. Appointments

### POST /class/coordinators (Coordinator, Target)
```
Send: { userId, kind: "second" | "backup", sessionId? }
Returns 201: { appointmentId, kind, validFrom, validUntil }
Errors: COORDINATOR_LIMIT, FEATURE_OFF, ALREADY_APPOINTED, FORBIDDEN
```
The first coordinator appoints one permanent second coordinator (max 2 per class, database cap). A backup is for one session and exists only where `backupCoordinators` is on. Admin appointments use the admin route. Every appointment is written to the audit log. Appointment rows keep valid-from, valid-until, appointed by, kind (primary, second, backup). Handing a live session to a second phone is offline by QR and has no API.

## 7. Sessions and check-ins (the core)

Signal format: see BLE-SIGNAL-SPEC-v2.md. Version 02 is frozen; real-phone matrix remains a release validation task.

### POST /sessions (Coordinator, Target)
Create/register a session at start when online, or upload the completed offline session when connectivity returns. Idempotent on (`courseId`, `sessionNumber`, identical payload). Upload includes the secret; it is never returned to students. `endedAt: null` means active; a completed session sends the actual end time.
```
Send: {
  clientSessionId,                    // UUID generated offline; idempotency/mapping key
  courseId, sessionNumber,            // random uint32; conflict checked per course
  secret,                             // 32 random bytes, lowercase hex
  startedAt,                          // UTC, the broadcaster phone's clock
  durationMinutes, slotLengthSeconds, // slot length MUST be 120
  endedAt | null,                     // null while active; set when session ends
  lecturerName | null,
  anchorType: "phone" | "hall_beacon",
  coordinatorIds: [userId]            // informational; server derives and validates appointments
}
Returns 201 (new):   { clientSessionId, sessionId, status: "active" | "accepted" }
Returns 200 (same session sent again): { clientSessionId, sessionId, status: "active" | "accepted" }
Errors: SESSION_NUMBER_CONFLICT, FORBIDDEN, VALIDATION_FAILED
```
Rules: uploader must have been appointed for the class at `startedAt` (using appointment valid-from/until). Server ignores client-supplied coordinatorIds for authorization and derives valid broadcasters from appointment history. Reject future start, upload after session end + 14 days, or unauthorized uploader; rejection refuses the whole session and dependent check-ins. A null `endedAt` means active; closing sets actual end time and finalizes the session. Starter is marked present automatically. One active session per starter. Identical retry returns the same IDs; different data for same course/session number returns SESSION_NUMBER_CONFLICT. When a session arrives after student sync items, resolve its pending items and emit accepted results into the live feed.

The app sends the same session UUID and session number when closing/updating. Ending early sets `endedAt` to the captured UTC time; normal end sets it to the planned end. Client retries must not create another session.

### PATCH /sessions/{sessionId}/end (Coordinator, Target)
Send `{ endedAt }` in UTC. Idempotently ends an online-registered session. For offline sessions, the final POST body includes `endedAt` instead. Reject end times before start or after planned end plus 5 minutes.

### POST /attendance/sync (Target)
Student phone syncs its queue. Idempotent per item.
```
Send: { items: [{
  clientId,                           // UUID, unique per queued check-in
  sessionNumber, slot, filter, checkValue,
  signalStrength,                     // nullable integer dBm, pilot diagnostics only
  confirmedWith: "biometric" | "passcode" | "local_pin"
}] }
Returns 200: { results: [{
  clientId,
  outcome: "ok" | "duplicate" | "rejected" | "pending",
  reason: null | "BAD_CHECK_VALUE" | "UNKNOWN_FILTER" | "NOT_IN_CLASS"
        | "WINDOW_EXPIRED" | "DEVICE_DUPLICATE" | "SESSION_REJECTED",
  sessionId: string | null,
  attendanceTime: string | null       // session start + slot x slot length, UTC
}] }
```
Rules:
- Server finds the course from the signal filter among the student's own-class courses and explicit carryover enrollments, then finds the session from the session number.
- Check value is recomputed with the stored session secret (HMAC-SHA256 first 4 bytes over version, session, slot, filter). A mismatch is `rejected`.
- The app posts each confirmed item immediately when online. A check-in that reaches the server before its session upload returns `pending`, stays in the phone queue, and is retried until resolved; the server also retains it for reconciliation when the session uploads. Unmatched server-side pending items expire 14 days after first receipt. Offline items remain only on the phone until connectivity returns.
- Attendance time uses the broadcaster's session start. The student phone clock is never used.
- 14-day window after session end. The boundary is inclusive; reject only after `sessionEnd + 14 * 24h`. After that the phone deletes the payload and keeps a local "expired, not marked" note.
- Slot must be within session duration and no later than early end time. A session upload must be accepted before dependent manual marks are sent.
- One device cannot self-mark two different accounts in one session (`DEVICE_DUPLICATE`).
- Repeated detections in one session count as a single mark.

### POST /sessions/{sessionId}/manual-attendance (Coordinator, Target)
```
Send: { userId, note? }
Returns 201: { sessionId, userId, source: "manual", markedAt, markedBy }
```
Add-only. Offline marks queue locally by `clientSessionId`; after session upload maps that UUID to `sessionId`, the app sends each mark with stable `Idempotency-Key: clientId`. Same key returns the original result. Nobody can remove or cancel a mark and there is no "late". Audited and shown differently in reports.

### GET /sessions?courseId=&from=&to=&cursor= (Coordinator, Target)
Past sessions. `courseId` is optional; omitted returns sessions for all courses in the caller's class. `from` and `to` are optional UTC instants and inclusive. Returns paged `Session` list.
```
Session: { id, courseId, courseName, startedAt, endedAt | null, status: "active" | "accepted" | "rejected", durationMinutes,
           slotLengthSeconds, lecturerName | null, startedBy: { id, name },
           anchorType, presentCount, enrolledCount, uploadStatus: "accepted" }
```

### GET /sessions/{sessionId} (Coordinator, Target)
```
Returns 200: { session: Session, attendees: [{
  userId, matricule, name, status: "present" | "absent",
  source: "signal" | "manual" | "starter" | null,
  markedAt | null, markedBy | null, note | null
}] }
```
Every student enrolled in the course, present or absent. Manual marks are visible by `source`.

### GET /sessions/{sessionId}/live-feed (Coordinator, Target)
Server-sent events stream for the TikTok-style arrival feed. Reconnect with `Last-Event-ID`; retain events for session lifetime plus 14 days. Emit only accepted attendance; pending/unverified marks are excluded. Client shows separate accepted-online, waiting-for-verification, and offline-unsynced counts. The coordinator cannot see marks that remain only on student phones.
```text
event: checkin
data: { eventId, userId, matricule, name, attendanceTime, source: "signal" | "manual" | "starter" }
```

## 8. Student attendance

### GET /me/attendance (Target)
```
Returns 200: { courses: [{ courseId, name, code, present, sessionsHeld, percent, atRisk }] }
```
`atRisk` follows `riskAlert` (about 50% after 3 sessions, per school).

### GET /me/attendance/courses/{courseId} (Target)
```
Returns 200: { courseId, name, sessions: [{ sessionId, date, status: "present" | "absent", source }] }
```
Expired, not-marked notes are local to the phone. Proof-of-attendance PDF is built in the app from this data and works offline from cache.

## 9. Reports and marks (coordinator)

### GET /courses/{courseId}/summary (Coordinator, Target)
```
Returns 200: { course: Course, sessionsHeld, students: [{
  userId, matricule, name, present, percent, atRisk
}] }
```
Current semester only. Includes all students enrolled in the course, including carryovers. Sorted by name, matricule beside the name.

### GET /courses/{courseId}/marks?max=20 (Coordinator, Target)
```
Returns 200: { maxMark, sessionsCounted, youngSessions, students: [{
  userId, matricule, name, percent, marks
}] }
```
`max` is 5, 10, 15, 20, 30 or any integer 1 to 100. Marks are rounded to the nearest whole mark, half up. `youngSessions` is the number of sessions still inside their 14-day sync window.

### GET /courses/{courseId}/export?format=csv|xlsx&type=summary|marks|session&sessionId= (Coordinator, Target)
Returns the file. PDF reports are built in the app (they work offline), not here.

## 10. Fee (per-school switch, Target)

When `schoolSettings.fee.enabled` is false every fee route returns `FEATURE_OFF`. Fees stay off until the school explicitly enables them with an agreed `payWithinDays` value.

### GET /me/fee
```
Returns 200: {
  enabled, amount, currency: "XAF",
  status: "not_started" | "unpaid" | "paid" | "exempt",
  firstUsedAt | null, payBy | null, paidUntil | null
}
```
Coordinators are `exempt`. The school sets `payWithinDays` before enabling fees; it is not hard-coded. After `payBy` while unpaid, the whole service is locked: only login, refresh, fee/payment, account deletion/support and app-version routes remain available. Queued check-ins are preserved locally and may sync after payment restores access. The app uses the last server-issued `payBy` and saved server-time offset to disable offline capture at the deadline. Device-clock tampering cannot be fully prevented while a phone is offline; the server also rejects requests outside the account's server-authorized fee period where timestamps are server-verifiable.

### POST /fee/pay
```
Headers: Idempotency-Key
Send: { }                                 // pays from the registered number
Returns 202: { paymentId, status: "pending", provider: "fapshi" }
```
Fee uses Mobile Money through Fapshi, not the wallet balance (Default). The payer's number is the registered number.

### GET /payments/{paymentId}
```
Returns 200: { paymentId, kind: "fee" | "wallet_deposit" | "wallet_withdrawal",
               status: "pending" | "success" | "failed", amount, createdAt, paidUntil? }
```
The app polls this after a payment request. The provider confirms by a server-side webhook, not an app endpoint.

## 11. Wallet (per-school switch, Target)

When `schoolSettings.wallet` is false every wallet route returns `FEATURE_OFF`. EZY charges no wallet fees; the student pays aggregator charges; no early-withdrawal penalty. Lock periods are 30, 90, or 180 days. Early release is available only through an audited admin action after an in-person EZY office visit.

### GET /wallet
```
Returns 200: { available, locked, registeredPhoneMasked }   // Money
```
One fixed phone number set at registration for all deposits and withdrawals.

### POST /wallet/deposit
```
Headers: Idempotency-Key
Send: { amount, lockDays?: number, pin }  // account PIN step-up; lockDays: 30, 90, or 180
Returns 202: { paymentId, status: "pending", aggregatorCharge }
```
The student pays the aggregator charge, not EZY.

### POST /wallet/withdraw
```
Headers: Idempotency-Key
Send: { amount, pin }                     // account PIN step-up
Returns 202: { paymentId, status: "pending", aggregatorCharge }
Errors: VALIDATION_FAILED (more than available balance)
```
Pays out only to the registered number.

Implementation default for Phase 8: every money-moving action prompts for the account PIN again, including deposit, withdrawal and lock selection. Tontu must confirm this step-up factor before wallet implementation. Never log the PIN; verify it using the same server-side PIN hashing path as login. Admin early release is a separate audited action.

### GET /wallet/locks
```
Returns 200: [{ id, amount, lockedAt, releasesAt, status: "locked" | "released" }]
```

### GET /wallet/transactions?cursor=
Paged. Each item: `{ id, kind: "deposit" | "withdrawal" | "lock" | "release", amount, aggregatorCharge, status, createdAt }`.

## 12. Note Hub (per-school switch, Target)

When `schoolSettings.noteHub` is false every route here returns `FEATURE_OFF`. v1: PDFs and images, free, browsing and upload need internet, saved notes are readable offline on the phone. Any student can upload to their department's courses. Rewarded ads in Note Hub are an idea, not decided (see section 17).

### GET /notehub/courses?departmentId=
Courses with notes. Returns `[{ id, name, code, noteCount }]`. Department defaults to the caller's own.

### GET /notehub/notes?courseId=&query=&cursor=
Paged. Each item: `{ id, title, courseId, uploader: { name }, fileType: "pdf" | "image", sizeBytes, createdAt }`.

### GET /notehub/notes/{noteId}
Returns the item plus `{ previewUrl, downloadUrl }`. URLs are short-lived signed URLs (15 minutes).

### POST /notehub/notes
Multipart: `file` (PDF or image), `courseId`, `title`.
```
Returns 201: { id, status: "published" }
```

### GET /me/notes
The caller's own uploads with status. Returns paged items.

### DELETE /me/notes/{noteId}
Deletes the caller's own note. Returns `{ ok: true }`.

### POST /notehub/notes/{noteId}/report
```
Send: { reason }
Returns 201: { reportId }
```

## 13. HOD website (read-only, Target)

Plain responsive website on the same API (not Flutter web). Login with a department code and a typed name, no PIN. Long random code, read-only, every login is logged (name, time), rate limited, rotatable by script. Responses never include student phone numbers or photos.

### POST /hod/login (Public)
```
Send: { departmentCode, name }
Returns 200: { token, department: Department, school: School, semester }
Errors: UNAUTHORIZED, RATE_LIMITED
```
The HOD token is a separate type from a student token.

### Read endpoints (Bearer HOD token)

| Method and path | Returns |
|---|---|
| GET /hod/overview | `{ attendanceRate, classCount, courseCount, studentCount, atRiskCount }` |
| GET /hod/classes | `[{ id, name, level, attendanceRate, studentCount }]` |
| GET /hod/classes/{classId} | `{ class, courses: [{ id, name, code, attendanceRate }], students: [HodStudentRow] }` |
| GET /hod/courses?classId= | `[{ id, classId, name, code, attendanceRate, sessionsHeld }]` |
| GET /hod/courses/{courseId} | `{ course, sessions: [{ id, startedAt, presentCount }], students: [{ id, matricule, name, percent }] }` |
| GET /hod/students?query=&cursor= | paged `[HodStudentRow]` |
| GET /hod/students/{userId} | `{ id, matricule, name, classId, courses: [{ courseId, name, percent, atRisk }] }` |
| GET /hod/top-students?limit= | `[HodStudentRow]` highest attendance |
| GET /hod/at-risk | `[HodStudentRow]` below the school's risk line |
| GET /hod/export?format=csv\|xlsx&type=classes\|courses\|students\|at-risk\|top&classId=&courseId= | file |

```
HodStudentRow: { id, matricule, name, classId, level, percent, atRisk }
```

## 14. Admin website

Responsive website on the same API. Email and password login, separate from student login. Admin accounts, school structures, departments, HOD codes and semester dates stay on scripts. Admins can toggle product settings, including carryover courses and fee activation/deadline, through the route below. Admin credentials are created by `scripts/create-admin.js`; no initial admin or password is seeded. Admin tokens last 30 days. Five wrong passwords lock the account for 15 minutes; the IP limit is 20 attempts per 15 minutes.

### POST /admin/login (Public, Built)
```
Send: { email, password }
Returns 200: { token, admin: { id, name, email, isPrivacyOfficer } }
```

### Endpoints (Bearer admin token)

| Method and path | Purpose |
|---|---|
| GET /admin/students?query=&schoolId= (Built) | Search by matricule or name. Returns `{ id, matricule, name, hasPhoto, classId, isCoordinator }`; photo via `GET /users/{userId}/photo`. |
| POST /admin/appointments (Built for primary/second) | Send `{ userId, classId, kind: "primary" \| "second" \| "backup", validFrom?, validUntil? }`. Primary and second use active database slots 1 and 2. Backup returns `PHASE_NOT_READY` until Phase 6 session records support one-session validity. |
| POST /admin/appointments/{appointmentId}/revoke (Built) | Revoke and retain history. Session authorization checks appointment time. |
| GET /admin/coordinators?schoolId=&classId= (Built) | Appointment history by class with dates and revocation status. |
| POST /admin/users/{userId}/reset-pin (Built) | Returns `{ temporaryPin, expiresAt }`. Expires 30 minutes after issue, invalidates tokens, releases the bound device, and requires a replacement PIN. The PIN is shown once and never logged. |
| GET /admin/reports/not-me?status= (Built) | Review “This is not me” reports. |
| POST /admin/reports/not-me/{reportId}/resolve (Built) | Send `{ action: "reset_account" \| "dismiss", note }`. Reset issues the same one-time temporary PIN. Report PII is scrubbed after resolution. |
| GET /admin/account-deletion-requests?status= (Built) | Review in-app and web deletion requests, due within 30 days. |
| POST /admin/account-deletion-requests/{requestId}/complete (Built, guarded) | Send `{ identityVerified: true, userNotified: bool, notificationProhibitedByLaw: bool }`. Exactly one notification field is true. Returns `DELETION_BLOCKED` while attendance retention storage is unavailable, or while wallet/payment records cannot be retained safely. Coordinator handover and all-data legal-hold blockers also apply. |
| POST /admin/legal-holds (Built, privacy officer only) | Send `{ userId, reason, authority, coveredData: [...], reviewAt? }`. Review is due within 90 days. |
| GET /admin/legal-holds?userId=&status= (Built, privacy officer only) | List active, overdue-review, or released holds. |
| POST /admin/legal-holds/{holdId}/release (Built, privacy officer only) | Release the hold, erase held snapshots, and make overdue requests eligible for admin retry. The privacy officer must review and retry the pending deletion request. |
| GET /admin/legal-holds/{holdId}/data (Built, privacy officer only) | Read restricted snapshots captured under the hold. |
| GET /admin/audit-log?cursor=&type= (Built) | Cursor-paged audit records including appointments, revocations, PIN resets and admin actions. |
| GET /users/{userId}/photo (Built, admin) | Return a student's private photo to an authenticated admin. |

**Deletion policy status: Draft - pending approval, review required before launch.** The proposed retention rules and blockers are not approved requirements. Account deletion completion is disabled and returns `DELETION_BLOCKED` while policy approval is pending, and remains blocked while attendance or payment/wallet retention stores are unavailable. The retention expiry command also refuses to run unless `RETENTION_POLICY_APPROVED=true`; do not set it or schedule the job against real data while the policy remains draft. Backup expiry/replay needs separate infrastructure support.
| PATCH /admin/schools/{schoolId}/settings (Target) | Toggle `carryoverCourses`; enable/disable fee and set `payWithinDays` only after school approval. All changes audited. |
| GET /admin/notehub/reports | Reported notes |
| POST /admin/notehub/notes/{noteId}/remove | Removes a note |
| POST /admin/wallet/locks/{lockId}/release | Early release after the student visits the EZY office. Audited |
| GET /admin/semesters?schoolId= and POST /admin/semesters/{id}/extend | Optional if semester dates are ever moved off scripts. Reserved |

## 15. Multiple schools and feature switches

- Every school has its own departments, matricule pattern (`matriculeHint`, enforced on the server), semester record and `SchoolSettings`.
- The app reads `SchoolSettings` from login, refresh and registration options and stores them. A switched-off feature is hidden in the app and refused by the server with `FEATURE_OFF`.
- NAHPI defaults (Default): coordinator creates courses, backup coordinators on, second coordinator on, carryovers off, lecturer accounts off, fee off until the school agrees (500 XAF; grace duration set at activation), wallet off until ready, Note Hub off until ready, risk alert 50% after 3 sessions, sync window 14 days.
- Adding a second school needs no code change: scripts add the school, its departments, HOD codes and settings.
- Fee, wallet and Note Hub screens are built behind these switches and shown only when on.

## 16. Reserved, not at launch

| Area | Shape kept |
|---|---|
| Lecturer accounts | `lecturerAccounts` setting, `whoCreatesCourses: "lecturer"`, sessions record `startedBy` as any authorised user, courses record `createdBy`, permissions in a role-to-actions table, lecturers use the same approval path as appointments. No lecturer routes yet |
| Hall beacons (phase 10) | `anchorType: "hall_beacon"` on sessions, `hallBeacons` setting. Pairing happens over Bluetooth on the phone. A school's list of hall names may later come from `GET /schools/{schoolId}/halls` |
| Server push | Local notifications only at first. A device token route is added when push starts |
| Notes from other schools in Note Hub | Roadmap only |

## 17. Ideas not decided (do not build)

- Rewarded ads in Note Hub (watch an ad to download or unlock a premium feature). No ads in the wallet, on check-in or on payment screens. If it is built, a school-level or app-level `rewardedAds` setting will be added here.
- The wallet as a standalone app. If it happens it will use these same wallet routes with its own login and branding.

## 18. Locked implementation parameters

| Item | Owner | Where it bites |
|---|---|---|
| Version 02 signal algorithm, 120-second slots, secret encoding | Frozen in `BLE-SIGNAL-SPEC-v2.md` | Sections 2, 7 |
| Ed25519 grant, 14-day grace, 30-day rotating access token | Frozen in `DECISIONS.md` | Sections 1, 2, 4 |
| Inclusive 14-day boundary, early-end slot handling | Frozen in `DECISIONS.md` | Section 7 |
| HOD 32-byte code, rate limit, login audit fields | Frozen in `DECISIONS.md` | Section 13 |
| Wallet duration, release and fees | Frozen in `DECISIONS.md` | Section 11 |
| Marks rounding, full fee lockout and retained offline queue | Frozen in `DECISIONS.md` | Sections 9, 10 |
| Note Hub immediate publish/private file storage/15-minute links | Frozen in `DECISIONS.md` | Section 12 |
| Operational values (semester dates, school fee switch, vendors) | Configure outside contract; see `OPEN-DECISIONS.md` | Sections 10-15 |

## 19. Change log

- v0.4 (Dec 10 2026): add carryover-course enrollment, year progression, live attendance feed, account deletion, PIN change and configurable full-service fee lockout.
- v0.3 (Dec 10 2026): freeze BLE algorithm and expiry boundary; add installation ID, token, grant-signing and idempotency rules; define offline session/manual-mark replay; settle wallet durations and report rounding.
- v0.1 (Dec 7 2026): auth, registration, refresh, photo, report, app-version sketch.
- v0.2 (Dec 7 2026): full app: courses, class, appointments, sessions, sync, manual add, reports and marks, fee, wallet, Note Hub, HOD, admin, multiple schools and feature switches. `fee` in `SchoolSettings` changed from a bool to an object. Photo made optional with initials fallback.
