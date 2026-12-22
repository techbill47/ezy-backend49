# EZY Backend changelog

Keep newest entries first. Record backend project and documentation changes, why they were made, validation actually performed, and unresolved inputs. Review `API-CONTRACT.md` on every task and update it whenever API behavior changes. Do not claim checks that were not run.

## 2026-12-22 - Authorize task-scoped Git operations

- Updated `AGENTS.md` and `AGENTS-backend.md` to allow Codex to commit, push task branches, create/update pull requests, and merge pull requests when requested or needed to complete a task, while forbidding force-pushes and protection/check bypasses. Direct pushes to `main` still require an explicit request.
- Reviewed the current branch and remote state. The bootstrap branch exists on origin, but no bootstrap pull request was found. No application files or API behavior changed; no application tests were run.
- Open input: GitHub authentication and pull-request creation/merge capability must be available to carry out the requested bootstrap merge.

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
