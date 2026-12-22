# EZY project instructions

Updated Dec 11 2026. This is the shared entry point for every Codex task in this folder.

## Before changing anything

1. Read this file and `CHANGELOG.md`.
2. Read the relevant specs: `PRODUCT-SPEC.md`, `SCREENS-SPEC.md`, `API-CONTRACT.md`, `DECISIONS.md`, `OPEN-DECISIONS.md`, `REBUILD-PLAN.md`, and `BLE-SIGNAL-SPEC-v2.md` for BLE work.
3. Read `AGENTS-frontend.md` for Flutter work or `AGENTS-backend.md` for API work.
4. Check the current user request and recent chat decisions. The user's latest explicit instruction overrides older notes.

## Decision and implementation rules

- `DECISIONS.md` is the decision record; `OPEN-DECISIONS.md` holds empirical validation, school configuration and operational inputs. Do not turn a proposal or operational unknown into a requirement without a user decision.
- Keep the API contract and screen crosswalk current whenever routes, request/response fields or offline behavior change. Update all affected docs together.
- Preserve offline attendance: confirmed marks are queued locally when offline; online marks post immediately. Fee lockout is the explicit exception after the configured deadline. Never discard queued marks on logout, update, or account deletion without showing the user the consequence and following the approved retention/deletion policy.
- Never log PINs, tokens, role-grant secrets, session secrets, wallet secrets or QR handover payloads.
- BLE v02 byte meaning is frozen. Add a new version for protocol changes; do not silently reinterpret v02.
- Keep coordinator authorization server-side and validate appointment history at session start. A role flag from local plain storage is not authorization.
- No student roster gate at launch. Carryover enrollment is student self-service only when the school-admin feature flag is enabled.
- The wallet API draft uses account-PIN step-up confirmation. Confirm this factor with Tontu before Phase 8 implementation. Do not store or log the PIN.
- Git operations are authorized when the user requests them or they are necessary to complete the task: Codex may commit, push task branches, create or update pull requests, and merge pull requests after checking their target, diff, and required status. Do not force-push or bypass repository protections or required checks. Push directly to `main` only when the user explicitly requests it. If the required Git hosting tool or credentials are unavailable, finish the local work and report the blocker.
- Do not claim a test was run unless it was. For documentation-only changes, inspect the resulting docs and report that no application tests were run.

## End-of-task checklist

- Before finishing any task that changes project files, review the full set of changed files and update every required companion file. Do not stop after editing the file the user named.
- For UI work, update `SCREENS-SPEC.md` and its screen-to-API crosswalk when screen behavior, states, fields, navigation, or API use changes. For API work, update `API-CONTRACT.md` and all affected screen/spec references. For product or protocol decisions, update the relevant source spec and `DECISIONS.md` or `OPEN-DECISIONS.md`; never silently convert an open item into a decision.
- For every task that changes project files, add a concise dated entry at the top of `CHANGELOG.md` describing the files/areas changed, the reason, validation actually performed, and remaining open inputs. Keep entries newest first; do not append them to the bottom. Documentation-only or code-only changes still get an entry when they alter project state.
- If a required companion file does not apply, check that explicitly rather than inventing a change. If work is read-only and changes no project files, do not add a changelog entry.
- After edits, inspect the final diff or, when this is not a Git repository, inspect the changed files and relevant references. Check for stale claims, mismatched cross references, generated-file issues, and accidental unrelated edits.
- Do not claim a test, build, device run, or review was performed unless it was. State what was and was not checked and list remaining validation inputs.
- Refresh `EZY-spec-pack.zip` after documentation changes when the user asks for a downloadable handoff.
- In the final report, summarize the work, point to changed files, list unresolved validation/operational inputs, and state what was or was not tested.
