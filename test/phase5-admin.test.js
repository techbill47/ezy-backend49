import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { hashSecret, verifySecret } from '../src/services/accounts.js';
import { createAdminService } from '../src/services/admin.js';

const adminId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const userId='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const schoolId='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const classId='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const departmentId='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const semesterId='ffffffff-ffff-4fff-8fff-ffffffffffff';

test('Phase 5 migration adds admin auth, database coordinator slots, PIN reset, and legal hold storage', async () => {
  const migration=await readFile(new URL('../migrations/003_admin_operations.sql',import.meta.url),'utf8');
  for(const table of ['admin_accounts','admin_sessions','account_legal_holds','account_legal_hold_records']) assert.match(migration,new RegExp(`CREATE TABLE ${table}\\b`));
  assert.match(migration,/CREATE UNIQUE INDEX coordinator_permanent_slot_active_unique/);
  assert.match(migration,/temporary_pin_expires_at/);
  assert.match(migration,/retention_expires_at/);
  assert.doesNotMatch(migration,/INSERT INTO (schools|departments|school_levels|classes|semesters|admin_accounts)\b/i);
});

test('admin login verifies a password hash and stores only a token hash', async () => {
  const passwordHash=await hashSecret('a sufficiently long admin password');
  const statements=[];
  const admin={id:adminId,name:'Admin User',email:'admin@example.test',password_hash:passwordHash,failed_password_attempts:0,locked_until:null,token_version:1,is_active:true,is_privacy_officer:true};
  const client={async query(sql,params=[]){statements.push({sql,params});if(sql.includes('FROM admin_accounts'))return{rows:[admin]};return{rows:[]};},release(){}};
  const service=createAdminService({db:{connect:async()=>client},now:()=>new Date('2026-12-23T10:00:00Z')});
  const result=await service.login({email:'ADMIN@example.test',password:'a sufficiently long admin password'});
  assert.equal(result.admin.isPrivacyOfficer,true);
  assert.equal(result.admin.email,'admin@example.test');
  assert.ok(result.token.length>30);
  const saved=statements.find(({sql})=>sql.includes('INSERT INTO admin_sessions'));
  assert.notEqual(saved.params[0].toString('base64url'),result.token);
  assert.equal(await verifySecret('a sufficiently long admin password',passwordHash),true);
});

test('admin temporary PIN reset is 30 minutes, hashed, and releases the bound device', async () => {
  const statements=[];
  const client={async query(sql,params=[]){statements.push({sql,params});if(sql.startsWith('SELECT school_id'))return{rows:[{school_id:schoolId}]};return{rows:[]};},release(){}};
  const now=()=>new Date('2026-12-23T10:00:00Z');
  const service=createAdminService({db:{connect:async()=>client},now});
  const result=await service.resetPin({id:adminId},userId);
  assert.match(result.temporaryPin,/^\d{4}$/);
  assert.equal(result.expiresAt,'2026-12-23T10:30:00.000Z');
  const update=statements.find(({sql})=>sql.includes('temporary_pin_hash=$2'));
  assert.match(update.params[1],/^scrypt\$/);
  assert.notEqual(update.params[1],result.temporaryPin);
  assert.ok(statements.some(({sql})=>sql==='DELETE FROM auth_devices WHERE user_id=$1'));
  const audit=statements.find(({sql,params})=>sql.includes('INSERT INTO audit_log')&&params[1]==='account.pin_reset');
  assert.equal(JSON.stringify(audit.params).includes(result.temporaryPin),false);
});

test('admin primary appointment assigns a locked slot and is audited', async () => {
  const statements=[];
  const client={async query(sql,params=[]){
    statements.push({sql,params});
    if(sql.includes('FROM classes WHERE'))return{rows:[{school_id:schoolId,department_id:departmentId,level:'L100'}]};
    if(sql.includes('FROM users WHERE id=$1'))return{rows:[{id:userId,school_id:schoolId,department_id:departmentId,level:'L100',class_id:null}]};
    if(sql.includes('FROM semesters WHERE'))return{rows:[{id:semesterId,end_date:'2027-05-31'}]};
    if(sql.includes("kind='permanent' AND revoked_at IS NULL ORDER BY"))return{rows:[]};
    if(sql.includes('INSERT INTO coordinator_appointments'))return{rows:[{id:'99999999-9999-4999-8999-999999999999',kind:'permanent',valid_from:new Date('2026-12-23T10:00:00Z'),valid_until:null}]};
    return{rows:[]};
  },release(){}};
  const service=createAdminService({db:{connect:async()=>client},now:()=>new Date('2026-12-23T10:00:00Z')});
  const result=await service.appoint({id:adminId},{userId,classId,kind:'primary'});
  assert.equal(result.kind,'primary');
  const insert=statements.find(({sql})=>sql.includes('INSERT INTO coordinator_appointments'));
  assert.equal(insert.params[7],1);
  assert.ok(statements.some(({sql,params})=>sql.includes('INSERT INTO audit_log')&&params[1]==='coordinator.appoint'));
});
