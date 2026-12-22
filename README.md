# EZY backend

Node.js 20+ / Express API in plain JavaScript, PostgreSQL persistence, Zod validation, and Node's built-in test runner.

## Local setup

1. Install Node.js 20 or newer and PostgreSQL.
2. Run `npm install`.
3. Copy `.env.example` to `.env` and set `DATABASE_URL` for a local database.
4. Run `npm run dev` to start the API shell.
5. Create numbered SQL migrations with `npm run migration:create -- descriptive_name`, then apply them with `npm run migration:up`.
6. Add automated tests under `test/`; run them with `npm test`.

## School foundation setup

Migration `001_school_foundation.sql` creates the schema and role/action definitions without adding a real school, department, class, or semester. Provision a school from an operational JSON file with:

```powershell
node scripts/configure-school.js .\path\to\school-config.json
```

The config supplies the school's name, short name and matricule pattern; departments and optional codes; ordered levels; classes referencing those department and level names; semester dates; and required per-school `settings` using the `SchoolSettings` fields from `API-CONTRACT.md`. Fees cannot be enabled without `fee.payWithinDays`. Store the operational file outside source control and provide its path during deployment; the script inserts one school atomically and fails on uniqueness conflicts rather than silently changing existing configuration.

The API shell does not add routes outside `API-CONTRACT.md`. Use numbered migrations; do not edit deployed migrations. Add a matching `.down.sql` file when a migration must be reversible.

Read `AGENTS.md`, `AGENTS-backend.md`, and the specs before implementation work.
