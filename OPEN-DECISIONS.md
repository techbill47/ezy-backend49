# Open decisions and validation register

Updated Dec 10 2026. Product and implementation choices formerly listed here are locked in `DECISIONS.md`, `BLE-SIGNAL-SPEC-v2.md`, and `API-CONTRACT.md`. Do not reopen them during implementation without an explicit change decision.

## Empirical validation (does not block mockups or API implementation)

| Validation | Required evidence | Gate |
|---|---|---|
| BLE platform matrix | Android-Android, Android-iPhone, iPhone-Android, iPhone-iPhone; record device/OS, detection time, distance, wall, screen state, battery use | No pairing marked supported until measured; keep app foreground and screen awake for baseline |
| BLE payload vectors | Kotlin, Swift and Flutter produce/parse all three frozen vectors in `BLE-SIGNAL-SPEC-v2.md` | Must pass before device pairing claims |
| Beacon range | Back-row reception and corridor non-reception at each deployed hall; record power and placement | Provision per hall; do not promise a general range |
| Matricule formats | At least five real NAHPI matricules, including leading-zero cases | Registration release gate |
| iOS build path | Confirm cloud build and TestFlight access | Needed before iPhone release |

## Operational inputs (entered by authorized admins; do not hard-code)

| Input | Handling |
|---|---|
| Semester and pilot dates | Admin creates semester records; server derives expiry and reporting windows from them |
| Other school matricule patterns and settings | Configure per school; defaults do not change NAHPI behavior |
| Whether NAHPI turns on the semester fee | Fee stays disabled until school explicitly configures it |
| Fee grace duration | School decides the number of days before full lockout. Do not enable the fee setting without an explicit duration and approval. |
| Wallet step-up factor | Current draft uses account-PIN re-entry for deposits, withdrawals and lock selections. Tontu must confirm or change this before Phase 8 implementation. |
| Annual progression dates and level mapping | School configures rollover date and ordered level/class mapping. Students self-report their next class/level; no roster validation is required at launch. |
| Account-deletion policy implementation | Draft - pending approval, review required before launch. Policy v0.1's 30-day deadline, blockers, field-specific retention periods, 35-day backup expiry/reapply requirement, privacy-officer legal holds, and 90-day review are proposals only. Do not treat them as approved requirements or enable deletion completion until approval and required data-store support exist. |
| Cameroon privacy review | Law No. 2024/017 of 23 Dec 2024 is the official personal-data protection law. Obtain local legal review of consent, student/photo data, HOD access, retention, deletion and any cross-border hosting before pilot. [Official PRC law page](https://www.prc.cm/fr/actualites/actes/lois/7588). |
| Photo/file storage vendor | Before production launch, choose and document provider in operational runbook; use private storage and least-privilege access. Retention defaults are locked in `DECISIONS.md`. |
| Repository visibility and organization | Team operational setup; does not alter product/API behavior |
| Beacon hardware and battery provisioning | Phase 10 engineering deployment decision under the locked BLE acceptance test |

## Scope rule

The above are measurements, operational configuration, legal review, or procurement inputs. They are not API-shape decisions. Fee amount is 500 XAF, but the grace duration is unset until the school decides. Carryover courses and fees remain off until an admin enables them. Wallet lock durations are fixed at 30, 90, or 180 days. No wallet, fee, or Note Hub feature is required to declare core attendance complete.

## Claude review recommendations not adopted as decisions

Claude recommended cutting admin/HOD sites, QR backup, beacons and wallet from a small pilot. This is a useful schedule-risk option, but Tontu did not accept that scope change in the pasted conversation. Keep the existing scope and phase order until Tontu explicitly chooses to cut or defer a feature. The requested go/no-go BLE spike is already retained as Phase 1 and remains the first technical release gate.
