import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createAccountService, hashPin, verifyPin } from '../src/services/accounts.js';

test('PIN storage uses salted scrypt and verifies without retaining the submitted PIN', async () => {
  const stored = await hashPin('4826');
  assert.match(stored, /^scrypt\$/);
  assert.notEqual(stored, '4826');
  assert.equal(await verifyPin('4826', stored), true);
  assert.equal(await verifyPin('4827', stored), false);
});

test('Phase 4 migration adds account, device, sessions, appointment history, and request tables without school data', async () => {
  const migration = await readFile(new URL('../migrations/002_accounts.sql', import.meta.url), 'utf8');
  for (const table of ['users', 'auth_devices', 'auth_sessions', 'auth_rate_limits', 'coordinator_appointments', 'account_deletion_requests', 'not_me_reports']) {
    assert.match(migration, new RegExp(`CREATE TABLE ${table}\\b`));
  }
  assert.match(migration, /UNIQUE \(school_id, matricule\)/);
  assert.match(migration, /token_hash bytea PRIMARY KEY/);
  assert.doesNotMatch(migration, /INSERT INTO (schools|departments|school_levels|classes|semesters|school_settings)\b/i);
});

test('registration is student-only and validates matricule format without a roster lookup', async () => {
  const queryLog = [];
  const created = {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', school_id: '11111111-1111-4111-8111-111111111111', department_id: '22222222-2222-4222-8222-222222222222', level: 'L100', class_id: null,
    matricule: 'AB001', name: 'Example Student', phone: '+237600000000', photo_key: null, token_version: 1,
  };
  const client = { async query(sql, parameters = []) {
    queryLog.push({ sql, parameters });
    if (sql.includes('INSERT INTO users')) return { rows: [created] };
    return { rows: [] };
  }, release() {} };
  const db = {
    async query(sql) {
      queryLog.push({ sql, parameters: [] });
      if (sql.includes('SELECT matricule_pattern')) return { rows: [{ matricule_pattern: '^AB[0-9]+$' }] };
      if (sql.includes('SELECT 1 FROM departments')) return { rows: [{ '?column?': 1 }] };
      if (sql.includes('FROM school_settings')) return { rows: [{ settings: { carryoverCourses: false } }] };
      return { rows: [] };
    },
    async connect() { return client; },
  };
  const service = createAccountService({ db });
  const result = await service.register({ schoolId: '11111111-1111-4111-8111-111111111111', departmentId: '22222222-2222-4222-8222-222222222222', level: 'L100', matricule: 'AB001', name: 'Example Student', phone: '+237600000000', pin: '4826', consentAccepted: true, deviceId: '0123456789abcdef0123456789abcdef' });
  assert.equal(result.user.isCoordinator, false);
  assert.equal(result.roleGrant, null);
  assert.equal(result.class, null);
  const userInsert = queryLog.find(({ sql }) => sql.includes('INSERT INTO users'));
  assert.notEqual(userInsert.parameters[6], '4826');
  assert.equal(queryLog.some(({ sql }) => /roster/i.test(sql)), false);
});

test('signed role grants derive expiry from the appointed semester and retain appointment checks', async () => {
  const keys = generateKeyPairSync('ed25519');
  const queries = [];
  const db = { async query(sql) {
    queries.push(sql);
    if (sql.includes('FROM coordinator_appointments')) return { rows: [{ end_date: '2027-05-31' }] };
    if (sql.includes('FROM school_settings')) return { rows: [{ settings: { backupCoordinators: true } }] };
    return { rows: [] };
  } };
  const service = createAccountService({ db, privateKey: keys.privateKey, keyId: 'phase4', now: () => new Date('2027-02-01T10:00:00.000Z') });
  const result = await service.bundle({ id: 'user', school_id: 'school', department_id: 'department', level: 'L100', class_id: 'class', photo_key: null });
  assert.equal(result.roleGrant.payload.validUntil, '2027-06-14T00:00:00.000Z');
  const canonical = JSON.stringify(Object.fromEntries(Object.entries(result.roleGrant.payload).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)));
  assert.equal(verify(null, Buffer.from(canonical), keys.publicKey, Buffer.from(result.roleGrant.signature, 'base64url')), true);
  assert.match(queries.find((sql) => sql.includes('FROM coordinator_appointments')), /revoked_at IS NULL/);
  assert.match(queries.find((sql) => sql.includes('FROM coordinator_appointments')), /valid_from <=/);
});

test('optional photo service refuses uploads until a private storage adapter is configured', async () => {
  const service = createAccountService({ db: { query: async () => ({ rows: [] }) } });
  await assert.rejects(service.savePhoto({ id: 'user' }, Buffer.from([0xff, 0xd8, 0xff, 0xd9])), (error) => error.code === 'INTERNAL');
});
