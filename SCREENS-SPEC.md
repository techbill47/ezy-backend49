# EZY Screens Spec

Updated Dec 11 2026. 66 screens: app 50, HOD website 10, admin website 6. Tontu's decisions in chat outrank this file. Matches `PRODUCT-SPEC.md` and `DECISIONS.md`.

## Rules for every screen

- Design loading, error and empty states. Show the offline banner when there is no connection.
- Say which actions work offline. Registration, PIN changes, course creation, carryover enrollment, appointments, payments and server reports need internet. Confirmed attendance posts immediately when online and queues on the student phone otherwise.
- Use shared components: course card, session card, student row, status chip, countdown chip, empty state, error state.
- Launch screens ship first. Fee, wallet and Note Hub screens are designed now and switched on per school.
- Tabs: student sees Home, My attendance, (Wallet, Notes when on), Settings. A coordinator also sees a Switch icon in the bottom nav (after Refresh in Settings) that toggles Student view and Coordinator view of the same account. Switching works offline after the first load and lasts the semester.
- Registration entry is A3 Sign in → Create account, then A7 consent, A4 school/department/level, A5 account details, account creation, and A6 optional photo. Photo failure or skip uses initials. A6 is post-registration even though its visual reference is titled "Registration 3 of 3."
- The mobile references in `screens/` define the current visual direction for A1-A10 and startup: near-black surfaces, neon-green actions, rounded cards and the supplied EZY/Tekcon marks. The startup/switch HTML is a visual reference only; its sample dashboard and local role switch are not part of the app flow. HOD desktop references in the same folder belong to the website, not the Flutter app.
- All coordinator devices keep EZY foregrounded with screen awake at launch. Screen-off operation is unsupported unless that exact Android device/OS has passed the recorded matrix.

## A. App: entry and account (11)

| ID | Screen | Content and actions | Offline / notes |
|---|---|---|---|
| A1 | App opening | Tekcon wordmark, animated Z loader, then secure token lookup. No token routes to A3; a saved token routes directly to B1. Use the supplied Z mark as the launcher icon. | Token lookup is local and works offline |
| A2 | Onboarding | Feature carousel reference; not shown in the automatic startup path | Always works |
| A3 | Login | Matricule + 4-digit PIN, with a clear Create account action. Locked account message after 5 wrong PINs; clear DEVICE_NOT_ALLOWED message with reset instructions | Needs internet |
| A4 | Registration 1 | School, department, level (lists from the server) | Needs internet |
| A5 | Registration 2 | Matricule (pattern checked), name, phone, PIN, confirm PIN. "Enter details exactly as on your record" | Needs internet. Matricule already claimed leads to A8 |
| A6 | Registration 3: optional photo | Live camera, retake, face only. Skip or camera failure uses initials | Optional; upload after account creation |
| A7 | Consent and privacy | What is collected, why, privacy policy link, Agree | Shown before collecting registration details and before account creation |
| A8 | "This is not me" | Report that a matricule was taken by someone else; goes to admin | Needs internet |
| A9 | Account locked / Set new PIN | Lock countdown; set new PIN after a coordinator reset (one-time temporary PIN) | Needs internet |
| A10 | Update banner | Gentle banner below recommended version; message below minimum. Never blocks offline check-in | Works offline |
| A11 | Confirm academic year | At school rollover, confirm next level/class; retain the same matricule, PIN and profile | Needs internet; only the configured next level in the same department is allowed |

## B. App: student (9)

| ID | Screen | Content and actions | Offline / notes |
|---|---|---|---|
| B1 | Home | Student dashboard. Empty state until cached account/course/attendance data is connected; when available, show Mark attendance, sync status and recent marks | Session routing works offline; data actions follow their feature contracts |
| B2 | Listening | Searching for the class signal, Bluetooth and permission help, cancel. Readable failure messages | Offline |
| B3 | Confirm | Fingerprint or Face ID, then phone passcode. This confirms user intent and prevents accidents; it does not prove identity. Shows local check-in PIN entry if the phone has no lock | Offline |
| B4 | Check-in result | Online: marked or waiting for server verification; offline: queued with "expires in 14 days" countdown. Also already marked, wrong course, not heard | Offline or online; results labeled by state |
| B5 | Waiting to sync | List of queued check-ins with days left and an "expired, not marked" section | Offline; Sync now needs internet |
| B6 | My attendance | Per-course percentage, At risk badge, history by course, expired notes | Cached offline |
| B7 | Proof of attendance | Generate and share a PDF | Offline |
| B8 | Set check-in PIN | First-time setup for phones without a screen lock; change PIN. Stored only on the phone | Offline |
| B9 | Add carryover course | Browse department courses from lower levels; add/remove a course when the school flag is on | Needs internet; selected filters cache for offline attendance |

## C. App: coordinator (16, plus all student screens)

| ID | Screen | Content and actions | Offline / notes |
|---|---|---|---|
| C1 | Class home | Today's sessions, Start session, quick links, active session card | Offline except lists |
| C2 | Course list | Courses of the class, per-course sessions count | Cached offline |
| C3 | Create course | Name, official Form B code, credits, lecturer name(s). The API trims and stores the code uppercase; server assigns the semester from the coordinator appointment | Needs internet; show duplicate code and unavailable/ambiguous semester errors |
| C4 | Start session | Course, lecturer (when more than one), duration, optional Connect hall beacon. Expired grant shows Refresh action | Fully offline with valid role grant; online registers session immediately |
| C5 | Connect hall beacon | Pick beacon by hall name, pairing, hands over slot payloads | Offline, Bluetooth |
| C6 | Live session | TikTok-style accepted check-in feed, accepted/pending/offline counts, slot indicator, Beacon live chip, End early, Manual add, Hand over by QR, keep-awake notice | Feed needs internet; broadcasting and local counts work offline. Never present offline-unsynced marks as visible to the coordinator |
| C7 | Hand over by QR | Short-lived QR for a second or backup coordinator | Offline; flag-controlled |
| C8 | Join as backup | Scan the starter's QR, broadcast the same session | Offline; flag-controlled |
| C9 | Manual add | Searchable class list, tap to mark present, optional note. Add-only | Queues offline |
| C10 | Past sessions | Session list by course and date | Cached |
| C11 | Session detail | Present and absent (including carryovers), manual marks shown differently, upload status; clear rejected-session state and reason with retry/support action | Cached; rejected upload blocks marks for that session |
| C12 | Course summary | Per student across the semester | Needs internet |
| C13 | Marks conversion | Choose maximum (5, 10, 15, 20, 30, custom), current semester only. Note: sessions under 14 days old can still change | Needs internet |
| C14 | PDF preview | Matricule beside name, alphabetical. Share or export PDF and Excel or CSV | PDF offline from cache |
| C15 | Appoint second coordinator | Search class member, confirm name and photo, appoint. Backup appointment where flag is on | Needs internet |
| C16 | Reset PIN | Pick student of own class, shows one-time temporary PIN. Also used to release a phone (one phone per account) | Needs internet |

## D. App: shared (2)

| ID | Screen | Content and actions |
|---|---|---|
| D1 | Settings | Notifications, language note, privacy policy, change PIN, request account deletion, local check-in PIN link, Refresh account icon. Warn before logout when marks are queued; warn and require explicit acknowledgement if deletion would discard unsynced marks | Refresh/PIN change/deletion need internet; logout preserves queue locally |
| D2 | Bluetooth check | Hidden support screen: scan, broadcast test, fixed test payload, readable status |

## E. App: fee and wallet (7), per-school switches

| ID | Screen | Content and actions |
|---|---|---|
| E1 | Pay Now | 500 FCFA, Mobile Money through Fapshi, days left |
| E2 | Locked / payment result | Full-service lock after school-configured grace period, or payment confirmation with how long the account is active. Lock period is not hard-coded. |
| E3 | Wallet home | Balance (available and locked), Deposit, Withdraw, short history. Simplest layout |
| E4 | Deposit | Amount, optional 30/90/180-day lock, pays from registered number; re-enter account PIN to confirm |
| E5 | Withdraw | Amount, pays out only to registered number; re-enter account PIN to confirm |
| E6 | Locked savings detail | Locked amount, release date; early release requires audited admin action after office visit |
| E7 | History | Full transaction list |

## F. App: Note Hub (5), per-school switch

| ID | Screen | Content and actions |
|---|---|---|
| F1 | Browse | Department and course list, search |
| F2 | Notes list | Notes of a course, filters |
| F3 | Note detail | Preview, save for offline, Report |
| F4 | Upload | Choose PDF or image, course, title |
| F5 | My uploads | Own notes with status, delete |

## G. HOD website (10)

Responsive, read-only. Exports to PDF and Excel or CSV from list screens.

| ID | Screen | Content |
|---|---|---|
| G1 | Login | Department code + name |
| G2 | Overview | Department attendance rate, classes, at-risk count |
| G3 | Classes | All classes in the department |
| G4 | Class detail | Courses, attendance rate, students |
| G5 | Courses | All courses with rates |
| G6 | Course detail | Sessions, per-student attendance |
| G7 | Students | Searchable list |
| G8 | Student profile | Per-course attendance. Phone number hidden |
| G9 | Top students | Highest attendance |
| G10 | At-risk students | Below the school's risk line |

## H. Admin website (6)

| ID | Screen | Content |
|---|---|---|
| H1 | Login | Email + password |
| H2 | Student search | Search by matricule or name, see photo and class |
| H3 | Appoint coordinator | Confirm student, pick class, appoint |
| H4 | Coordinators | List by class, revoke, reset coordinator PIN, resolve "This is not me" reports |
| H5 | Audit log | Appointments, revocations, resets, manual marks |
| H6 | School settings | Toggle carryover courses; enable fee and set payment grace days only after school approval | Needs internet; admin only; every change audited |

## Design order

1. Visual identity and component set (logo: five-node green molecule on near-black; palette start `#0C1B2A`, `#00FF87`, light `#008040`).
2. Student core flow A, B.
3. Coordinator flow C.
4. HOD website G, admin website H.
5. Fee, wallet and Note Hub E, F.

## Screen-to-contract and offline cross-check

### Current frontend implementation status

- A1 shows the Tekcon wordmark and animated Z loader, then reads the access token from secure storage. A missing/blank token routes directly to A3; a saved token routes to the B1 signed-in home shell. B1 shows an empty state and no fabricated account/course data. Login/register APIs do not yet save a token and `GET /me` is not connected, so the returning-session route is ready for persisted sessions but cannot yet be reached through the current login UI. The sample startup/switch screen has been removed from the app flow. Account lock/reset, `DEVICE_NOT_ALLOWED`, and "This is not me" screens are presentation components awaiting API error/callback wiring.
- Registration school, department and level choices are temporary preview values. Replace them with `GET /schools` and `GET /schools/{schoolId}/registration-options`; do not submit preview values to a service.
- A6 has a camera placeholder only. The camera capture/upload flow and approved privacy-policy URL are not connected. Keep account registration blocked in the app until the Flutter API integration and published consent content are available.
- Backend Phase 4 now exposes registration, login/refresh/logout, current-PIN change, academic progression, deletion request/cancel, “This is not me,” and optional self-photo endpoints. The Flutter login/registration/service wiring is still not implemented. Photo upload/read needs a deployment-provided private storage adapter; coordinator/admin photo access remains dependent on Phase 5 authorization.
- Phase 5 backend step 1 exposes admin login, student search, appointment management, admin PIN reset, report review, deletion-request review, legal holds and audit log routes. Admin/HOD web UI is still not implemented. Deletion policy status: Draft - pending approval, review required before launch. Deletion completion stays disabled; attendance and payment/wallet retention stores and backup expiry/restore replay also need support.
- Phase 6 step 1 backend now provides semester-scoped course creation and editing, own-class course listing, coordinator course rosters, and carryover catalog/enrollment APIs. Flutter wiring and session/attendance routes remain unimplemented. Official Form B course codes are client supplied; BLE signal codes remain separate and server generated.
- B1 has a signed-in empty-state home shell for real sessions. In debug builds only, A3 also exposes “Preview as” buttons for Student and Class Coordinator. Each opens an in-memory fake-data route covering student B1-B9 and coordinator C1-C16 plus Settings/Bluetooth diagnostics. Preview actions update only temporary widget state and never write tokens, role grants, check-ins or server data. The preview route has an additional `kDebugMode` guard; the picker and route are not reachable in release builds. HOD and admin remain separate website roles, not mobile app roles. A10, A11 and the HOD/admin websites are not implemented in Flutter by this milestone.

| Screens | Contract/data source | Offline behavior |
|---|---|---|
| A1 | Secure storage `auth.accessToken` | After the startup animation, blank/missing token opens A3; non-empty token opens B1. This local check needs no internet. |
| A3-A6, A8-A9, A11, B9 | `/schools`, `/schools/{id}/registration-options`, `/auth/register` (backend built), `/auth/login` (backend built), `/auth/set-pin` (current-PIN change built; reset waits for Phase 5), `/me/academic-profile` (backend built), `/reports/not-me` (backend built), `/me/photo` (backend built behind storage adapter), `/me/course-catalog`, `/me/course-enrollments` | Account operations and course enrollment need internet. Flutter service wiring is still pending. Login itself is online. |
| A10, D1 | `/app-version`, `/me/refresh` (backend built), `/auth/logout` (backend built), `/auth/set-pin`, `/me/account-deletion` and `DELETE /me/account-deletion/{requestId}` (backend built); local notification preferences | Refresh, PIN change, deletion need internet; logout warns if queue is not empty. Client must check its local queue and send the matching deletion acknowledgement. |
| B1-B9 | `/me/attendance`, `/me/attendance/courses/{id}`, `/attendance/sync`; local secure PIN and PDF generation. Debug preview uses local fake values only and calls no API. | Real attendance posts immediately online; offline remains on phone. `pending` stays queued; expired payload is deleted but local note remains. Fee lockout disables capture after cached payBy. Debug preview mutations disappear when the preview closes. |
| C1-C4 | `/courses`, `POST/PATCH /courses`, `/courses/{id}/members`, `/sessions`, `/sessions/{id}/end`, `/me/refresh`. Debug preview uses local fake values only and calls no API. | Real class/courses are cached. Course create/update and reports need internet. Session create/broadcast works offline with valid grant; online start registers immediately. Preview course creation is temporary and does not authorize a coordinator. |
| C5-C8 | Local BLE transport; feature flag from `schoolSettings`; QR is local. Debug preview is a static placeholder and does not invoke camera/Bluetooth or create a QR secret. | Real beacon/QR use Bluetooth/local data; no route. QR expiry is 5 minutes. |
| C9-C11 | `/courses/{id}/members`, `POST /sessions/{id}/manual-attendance`, `GET /sessions`, `GET /sessions/{id}`, `/sessions/{id}/live-feed`. Debug preview uses local fake values only and calls no API. | Real manual marks queue against client session UUID; retry idempotently. Live feed is online-only; offline marks on student devices are not visible until sync. Preview marks are temporary and are not attendance. |
| C12-C16 | `/courses/{id}/summary`, `/courses/{id}/marks`, `/courses/{id}/export`, `/class/coordinators`, `/class/members`, reset-PIN route. Debug preview uses local fake values only and calls no API. | Real server reports, appointment and reset require internet. PDF can be generated offline from cached data. Preview appointment/PIN reset are labels only and do not change authorization or PINs. |
| E1-E7 | `/me/fee`, `/fee/pay`, `/payments/{id}`, wallet routes, admin lock release | Money movement and status need internet. Feature-off screens are hidden. |
| F1-F5 | `/notehub/*`, `/me/notes` | Browse/upload/report need internet; downloaded files are local offline. |
| G1-G10 | `/hod/login`, `/hod/*` read/export routes | Website requires internet; response never includes phone/photo. |
| H1-H6 | `/admin/login` (backend built), `/admin/students`, `/admin/appointments`, `/admin/users/{id}/reset-pin`, `/admin/reports/not-me`, `/admin/account-deletion-requests`, `/admin/audit-log`, `/users/{id}/photo` (backend built); settings remains target | Website requires internet; admin mutations are audited. Full account deletion awaits retention-store integration and policy-based completion. |

Local-only screens/actions are intentionally not API routes: startup animation and secure-token routing, onboarding, BLE diagnostic screen, phone-lock confirmation, local check-in PIN, QR display/scan, notification preferences, local PDFs, cached queue/countdowns, and offline screen state. The client data layer must keep network calls behind the contract and must not invent server fields.
