# BLE Signal Spec v2

Updated Dec 10 2026. Replaces `BLE-SIGNAL-SPEC-v1.md` (delete that file). Tontu's decisions in chat outrank this file.

Protocol choices are frozen by the Dec 10 2026 decision log. Phone pairing, range, battery and advertising behavior are empirical release checks; measured results do not change the v02 byte meaning.

## Why version 02

The demo-v0 signal (version 01: a short session code plus a class tag, sent by the Flutter BLE plugins) did not work on real phones and cannot work on iPhone. An iPhone can advertise only a name and service IDs, not custom data. So version 02 puts all the information inside one 128-bit service ID. Android advertises the same ID, so there is one format for both. Version 01 is retired and is not read by new apps.

Rule that stays: never change what a published version means. A future change adds version 03 and scanners keep reading every supported version.

## Layout (Decided)

16 bytes, sent as one 128-bit service ID.

| Bytes | Field | Meaning |
|---:|---|---|
| 2 | Marker | `EA 5E`. Scanners ignore every other service ID. |
| 1 | Version | `02` |
| 4 | Session number | Random uint32, big-endian, made by the broadcaster phone offline at session start. Unique per course, not globally. |
| 2 | Slot | uint16 big-endian. `0000` at session start, +1 at every slot boundary. |
| 3 | Course filter | Lets a student phone skip other courses without any secret. Not secret, can collide. |
| 4 | Check value | First 4 bytes of HMAC-SHA256 over version + session + slot + filter; server recomputes it. |

Text form: 32 hex characters, or a UUID string split 8-4-4-4-12.

## Frozen protocol details (Decided Dec 10 2026)

| Item | Decision |
|---|---|
| Slot length | 120 seconds, fixed for version 02. |
| Course filter | First 3 bytes of the server-generated random 7-byte BLE signal code, separate from the official Form B course code. Refuse course creation if any course in the school has that filter. |
| Check value | First 4 bytes of HMAC-SHA256 over `version (1 byte) + session (4 bytes, big-endian) + slot (2 bytes, big-endian) + filter (3 bytes)`, keyed by the session secret. |
| Secret | 32 cryptographically random bytes, lowercase hex in API JSON, kept in Keystore/Keychain, uploaded once with the session. Students never receive it. |
| Session number | Random uint32. The phone checks local history before use; server rejects conflicting reuse for the same course. Reuse in another course is allowed. |
| 14-day boundary | Accept through exactly `sessionEnd + 14 * 24 hours`; reject after that instant. Early end uses `endedAt`, otherwise planned end. |
| Early end slot | Slot is valid only when its attendance time is at or before `endedAt` (or planned end when not ended early). |

### Test vectors (frozen algorithm)

Secret (hex): `000102030405060708090A0B0C0D0E0F101112131415161718191A1B1C1D1E1F`
Session number `00000001`, filter `A1B2C3`.

| Slot | Check value | Full signal (hex) | As UUID |
|---:|---|---|---|
| 0 | `CC2CAE90` | `EA5E02000000010000A1B2C3CC2CAE90` | `EA5E0200-0000-0100-00A1-B2C3CC2CAE90` |
| 1 | `1F9826B2` | `EA5E02000000010001A1B2C31F9826B2` | `EA5E0200-0000-0100-01A1-B2C31F9826B2` |
| 2 | `8FAFDBA5` | `EA5E02000000010002A1B2C38FAFDBA5` | `EA5E0200-0000-0100-02A1-B2C38FAFDBA5` |

Fixed transport test payload (secret bytes 00..1F; proves phones can exchange the v02 payload): `EA5E02000000010000A1B2C3CC2CAE90`.

## Behaviour

1. **Start (offline).** The broadcaster phone makes the session number and the secret, records its UTC start time, and starts slot 0.
2. **Broadcast.** The phone puts the current slot's 16 bytes on air and replaces the payload at each slot boundary. Android: advertiser with the service ID only, no name, not connectable. iPhone: only while EZY is open on screen, so the coordinator keeps the app open and the screen awake.
3. **Listen (student).** The student phone stores the course filters of its own class's courses at login. It ignores every signal whose marker, version or filter does not match.
4. **Confirm.** After a matching signal, the student confirms with fingerprint or Face ID, then the phone's passcode. If the phone has no screen lock, the student uses the local check-in PIN. The account PIN is never used. Nothing is saved before confirmation.
5. **Queue.** The phone queues session number, slot, filter and check value. It cannot verify the check value because it never holds the secret.
6. **Upload.** When the broadcaster gets internet it uploads the session and secret. The server recomputes the check value; a mismatch is `rejected`.
7. **Sync.** The student phone syncs its queue when online. A check-in that reaches the server before its session upload returns `pending` and stays queued.
8. **Time.** Attendance time = session start + slot x slot length. Only the broadcaster's clock supplies session start. The student phone's clock is not used for attendance time.

Sync outcomes: `ok`, `duplicate`, `rejected`, `pending`.

## Sync window (Decided: 14 days)

- Every unsynced check-in shows "expires in N days" on the student's phone, and the student is told it will not be marked if the phone stays offline.
- If the phone syncs within the window, the check-in reaches the attendance sheet.
- After 14 days the phone deletes it and the student stays absent. A coordinator can still add the student by hand.
- The 14 days count from session end. The exact boundary is inclusive: valid through session end + 14 x 24 hours.
- After expiry, delete the queued signal payload and retain a local "expired, not marked" history note.
- A local reminder a few days before the window closes works offline.

## Backup broadcaster and hall beacons

- **Handover (Decided).** A second or backup coordinator receives the session by scanning a QR code on the starter's phone at session start. QR is canonical JSON encoded base64url, contains the session payload and secret, a random nonce and expiry; expires after 5 minutes, is displayed only, and the receiving phone stores the secret only in secure storage. It is never included in logs, backups or analytics. If no backup was linked before the starter phone dies, the session ends and manual add covers it.
- **Hall beacon (Phase 10).** A beacon is a repeater, not a second source of truth. Pair during physical provisioning with a 32-byte per-beacon key. The phone authenticates over encrypted GATT using a fresh challenge and HMAC-SHA256 response; never send the key. The phone transfers the session's 16-byte payload table (maximum 60 slots / 2 hours) and the beacon replays one payload per slot. Target battery life is one 8-hour school day; deploy with spare/recharge plan. Without a beacon the phone broadcasts alone. Provision under a configured hall name and record key rotation in the device register.
- Later option, not in scope: a rotating hall ID to prove location.

## Screen off and background (release constraints)

| | Android | iPhone |
|---|---|---|
| Broadcast with screen off | Not supported for v02 launch. Keep EZY open and screen awake on all Android coordinators until each device/OS combination passes the release matrix; then support foreground-service mode only on tested combinations | Not supported. Keep EZY open and screen awake |
| Scan with screen off | Not supported. Scan with app open | Not supported. Scan with app open |

Consequence: students scan with app open and screen on. All coordinators keep the app open and screen awake for the launch baseline. A tested Android foreground-service capability may be enabled per verified device/OS matrix. iPhone scanning allows duplicate discoveries because the UUID changes each slot.

## Hall beacon range (measure before each deployment)

- There is no trustworthy average range for our halls. Manufacturer figures are best case: outdoors, maximum power, no interference. Indoors the range is much shorter. It depends on transmit power (beacons usually offer about -30 to +4 dBm, some chips more), antenna, mounting height, walls and bodies.
- Why a beacon helps: students only listen, so only the beacon's transmit side matters. A beacon can use higher power and a better antenna and be mounted high in the middle of the hall. A coordinator phone is held low, near a body, and some phones cannot advertise at all.
- Trade-off: too much power lets students in the corridor or the next class hear the signal. A university study of BLE classroom attendance appears to have chosen about 0 dBm rather than the +4 dBm maximum for this reason. Treat that as a hint, not a rule. Transmit power is therefore set per hall when Tekcon provisions the beacon.
- Use standard (legacy) advertising so every phone, old ones included, can hear it. Do not depend on long-range modes, which only some phones support.
- Test plan, per NAHPI hall: farthest and back-row detection with the coordinator phone alone, then with the beacon at two or three power levels, with a full class present, plus a check in the corridor outside. Provision the lowest power that reaches the back row and does not work in the corridor. Record measurements; no universal range is promised.

## Known limits

- A helper inside the class can relay a live signal to a friend outside during the same slot. A copied signal is only good for its own slot.
- The signal does not prove distance. Store signal strength with the check-in to spot odd cases in the pilot.
- Session start comes from the broadcaster's phone clock. The server rejects a future start and rejects upload after session end + 14 x 24 hours.
- The course filter is not secret and may collide.
- An iPhone coordinator must keep the app open and the screen awake.

## Implementation status

Native Kotlin and Swift modules exist behind the Flutter transport and the Flutter BLE plugins are removed. The native layer is payload-agnostic: it returns service IDs. Flutter checks marker, version and filter.

Real-phone results so far (Nov 2026): every phone tested can scan (including a 2016 Android). Android broadcasting and all iPhone behaviour are untested. Do not mark a pairing as passed until measured.

| Phone | OS version | Can broadcast | Can scan | Date / notes |
|---|---|---|---|---|
| | | | | |

Test all four pairings (Android-Android, Android-iPhone, iPhone-Android, iPhone-iPhone) at 3, 8 and 15 metres and through a wall, recording detection time and battery cost of a 2-hour session. Pitch target: about 6 seconds typical, 20 seconds at most. If iPhone-to-iPhone fails, fall back to an Android coordinator phone or a beacon.

Android scanner experiment: `BLUETOOTH_SCAN` currently uses `neverForLocation`. If the signal is missed in two-phone tests, remove only that flag, rebuild, retest and record both results. Ask Tontu before changing the shipped permission.
