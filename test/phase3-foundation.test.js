import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

process.env.DATABASE_URL ??= 'postgres://unused:unused@localhost:5432/unused';
const { provisionSchool, validateSchoolConfig } = await import('../scripts/configure-school.js');
const sample = {
  school: { name: 'Example University', shortName: 'EXU', matriculePattern: '^[A-Z0-9]+$' },
  departments: [{ name: 'Example Department', code: 'EXD' }],
  levels: [{ level: 'L100', sortOrder: 1 }],
  classes: [{ department: 'Example Department', level: 'L100', name: 'Group A' }],
  semesters: [{ name: 'Term A', startDate: '2026-01-01', endDate: '2026-06-30' }],
  settings: {
    backupCoordinators: false,
    carryoverCourses: false,
    secondCoordinator: true,
    lecturerAccounts: false,
    whoCreatesCourses: 'coordinator',
    fee: { enabled: false, amount: 500, currency: 'XAF', payWithinDays: null },
    wallet: false,
    noteHub: false,
    hallBeacons: false,
    riskAlert: { percent: 50, minSessions: 3 },
    syncWindowDays: 14,
  },
};

test('school provisioning configuration accepts linked structure and valid semester dates', () => {
  const parsed = validateSchoolConfig(sample);
  assert.deepEqual(parsed.school, sample.school);
  assert.deepEqual(parsed.semesters, sample.semesters);
  assert.deepEqual(parsed.settings, sample.settings);
});

test('provisioning supports a second school structure without school-specific code', async () => {
  const calls = [];
  let departmentSequence = 0;
  const client = {
    async query(sql, parameters = []) {
      calls.push({ sql, parameters });
      if (sql.includes('INSERT INTO schools')) return { rows: [{ id: 'school-fixture-id' }] };
      if (sql.includes('INSERT INTO departments')) {
        departmentSequence += 1;
        return { rows: [{ id: `department-fixture-${departmentSequence}` }] };
      }
      return { rows: [] };
    },
  };
  const otherSchool = {
    ...sample,
    school: { name: 'Another Example Institute', shortName: 'AEI', matriculePattern: '^AEI[0-9]+$' },
    departments: [{ name: 'Applied Studies' }],
    levels: [{ level: 'Stage A', sortOrder: 1 }],
    classes: [{ department: 'Applied Studies', level: 'Stage A', name: 'Cohort A' }],
    semesters: [],
  };

  assert.equal(await provisionSchool(client, otherSchool), 'school-fixture-id');
  assert.equal(calls[0].sql, 'BEGIN');
  assert.equal(calls.at(-1).sql, 'COMMIT');
  assert.ok(calls.some(({ sql, parameters }) => sql.includes('INSERT INTO schools') && parameters[1] === 'AEI'));
  assert.ok(calls.some(({ sql, parameters }) => sql.includes('INSERT INTO classes') && parameters[3] === 'Cohort A'));
});

test('school provisioning configuration rejects unknown department references', () => {
  assert.throws(() => validateSchoolConfig({
    ...sample,
    classes: [{ department: 'Missing Department', level: 'L100', name: 'Group A' }],
  }), /Department does not exist/);
});

test('school provisioning configuration rejects invalid or reversed semester dates', () => {
  assert.throws(() => validateSchoolConfig({
    ...sample,
    semesters: [{ name: 'Term A', startDate: '2026-06-30', endDate: '2026-01-01' }],
  }), /endDate must not precede startDate/);
  assert.throws(() => validateSchoolConfig({
    ...sample,
    semesters: [{ name: 'Term A', startDate: '2026-02-30', endDate: '2026-06-30' }],
  }), /valid calendar date/);
});

test('school provisioning requires a grace period before enabling fees', () => {
  const settings = {
    backupCoordinators: false,
    carryoverCourses: false,
    secondCoordinator: true,
    lecturerAccounts: false,
    whoCreatesCourses: 'coordinator',
    fee: { enabled: true, amount: 500, currency: 'XAF', payWithinDays: null },
    wallet: false,
    noteHub: false,
    hallBeacons: false,
    riskAlert: { percent: 50, minSessions: 3 },
    syncWindowDays: 14,
  };
  assert.throws(() => validateSchoolConfig({ ...sample, settings }), /payWithinDays is required/);
});

test('school progression rollover remains an optional validated operational setting', () => {
  assert.equal(validateSchoolConfig({ ...sample, settings: { ...sample.settings, academicYearRolloverDate: '2027-09-01' } }).settings.academicYearRolloverDate, '2027-09-01');
  assert.throws(() => validateSchoolConfig({ ...sample, settings: { ...sample.settings, academicYearRolloverDate: '2027-02-30' } }), /valid calendar date/);
});

test('migration creates operational structure without inserting a real school or semester', async () => {
  const migration = await readFile(new URL('../migrations/001_school_foundation.sql', import.meta.url), 'utf8');
  assert.match(migration, /CREATE TABLE schools/);
  assert.match(migration, /CREATE TABLE departments/);
  assert.match(migration, /CREATE TABLE school_levels/);
  assert.match(migration, /CREATE TABLE classes/);
  assert.match(migration, /CREATE TABLE semesters/);
  assert.match(migration, /CREATE TABLE school_settings/);
  assert.match(migration, /CREATE TABLE role_actions/);
  assert.match(migration, /CREATE TABLE audit_log/);
  assert.doesNotMatch(migration, /INSERT INTO (schools|departments|school_levels|classes|semesters|school_settings)\b/i);
});
