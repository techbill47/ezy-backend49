# EZY Backend changelog

Keep newest entries first. Record backend project and documentation changes, why they were made, validation actually performed, and unresolved inputs. Review `API-CONTRACT.md` on every task and update it whenever API behavior changes. Do not claim checks that were not run.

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