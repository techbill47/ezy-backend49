import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import pg from 'pg';
import { hashSecret, verifySecret } from '../src/services/accounts.js';
import { createAdminService } from '../src/services/admin.js';
import { createCourseService } from '../src/services/courses.js';
import { createAccountService } from '../src/services/accounts.js';
import { expireRetainedData } from '../src/services/retention.js';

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

const testDatabaseUrl=process.env.EZY_TEST_DATABASE_URL;
const disposableTest=testDatabaseUrl?test:test.skip;
const {Pool}=pg;
const testPool=testDatabaseUrl?new Pool({connectionString:testDatabaseUrl}):null;
let apiServer;
let apiBase;
if(testDatabaseUrl){
  const {app}=await import('../src/app.js');
  apiServer=app.listen(0,'127.0.0.1');
  await new Promise((resolve,reject)=>{apiServer.once('listening',resolve);apiServer.once('error',reject);});
  apiBase=`http://127.0.0.1:${apiServer.address().port}`;
}
test.after(async()=>{
  if(apiServer) await new Promise((resolve,reject)=>apiServer.close((error)=>error?reject(error):resolve()));
  if(testPool) await testPool.end();
});

async function makeAdmin({privacyOfficer=false,email=`admin-${randomUUID()}@test.invalid`}={}){
  const password='test-only admin password';
  const result=await testPool.query(`INSERT INTO admin_accounts(email,name,password_hash,is_privacy_officer)
    VALUES($1,'Disposable Admin',$2,$3) RETURNING id,email`,[email,await hashSecret(password),privacyOfficer]);
  return {id:result.rows[0].id,email,password};
}

async function makeStudent({settings={}}={}){
  const tag=randomUUID().replaceAll('-','').slice(0,12);
  const school=(await testPool.query(`INSERT INTO schools(name,short_name,matricule_pattern)
    VALUES($1,$2,'^[A-Z0-9]+$') RETURNING id`,[`Disposable ${tag}`,`T${tag}`])).rows[0];
  const department=(await testPool.query(`INSERT INTO departments(school_id,name) VALUES($1,'Test Department') RETURNING id`,[school.id])).rows[0];
  await testPool.query(`INSERT INTO school_levels(school_id,level,sort_order) VALUES($1,'L100',1)`,[school.id]);
  const classRow=(await testPool.query(`INSERT INTO classes(school_id,department_id,level,name) VALUES($1,$2,'L100','Test Class') RETURNING id`,[school.id,department.id])).rows[0];
  const semester=(await testPool.query(`INSERT INTO semesters(school_id,name,start_date,end_date) VALUES($1,'Test Semester',current_date-1,current_date+30) RETURNING id`,[school.id])).rows[0];
  await testPool.query('INSERT INTO school_settings(school_id,settings) VALUES($1,$2::jsonb)',[school.id,JSON.stringify(settings)]);
  const user=(await testPool.query(`INSERT INTO users(school_id,department_id,level,class_id,matricule,name,phone,pin_hash,consent_accepted_at)
    VALUES($1,$2,'L100',$3,$4,'Test Student','+237600000000',$5,now()) RETURNING id`,[school.id,department.id,classRow.id,`M${tag}`,await hashSecret('1234')])).rows[0];
  return {schoolId:school.id,departmentId:department.id,classId:classRow.id,semesterId:semester.id,userId:user.id,matricule:`M${tag}`};
}

disposableTest('admin lockout starts after five failures and expires after fifteen minutes',async()=>{
  const account=await makeAdmin();
  let instant=new Date('2026-12-23T10:00:00.000Z');
  const service=createAdminService({db:testPool,now:()=>instant});
  for(let attempt=1;attempt<=4;attempt++) await assert.rejects(service.login({email:account.email,password:'wrong password'}),(error)=>error.status===401);
  await assert.rejects(service.login({email:account.email,password:'wrong password'}),(error)=>error.status===423&&error.details.retryAfterSeconds===900);
  await assert.rejects(service.login({email:account.email,password:account.password}),(error)=>error.status===423);
  instant=new Date(instant.getTime()+15*60_000+1);
  assert.equal((await service.login({email:account.email,password:account.password})).admin.id,account.id);
});

disposableTest('admin sessions expire and token-version changes invalidate bearer tokens',async()=>{
  const account=await makeAdmin();
  let instant=new Date('2026-12-23T10:00:00.000Z');
  const service=createAdminService({db:testPool,now:()=>instant});
  const first=await service.login({email:account.email,password:account.password});
  assert.equal((await service.authenticate(first.token)).id,account.id);
  await testPool.query('UPDATE admin_sessions SET expires_at=$2 WHERE admin_id=$1',[account.id,new Date(instant.getTime()-1)]);
  await assert.rejects(service.authenticate(first.token),(error)=>error.status===401);
  const second=await service.login({email:account.email,password:account.password});
  await testPool.query('UPDATE admin_accounts SET token_version=token_version+1 WHERE id=$1',[account.id]);
  await assert.rejects(service.authenticate(second.token),(error)=>error.status===401);
});

disposableTest('admin HTTP endpoints reject requests without a bearer token',async()=>{
  const endpoints=[
    ['GET','/api/v1/admin/students'],['POST','/api/v1/admin/appointments'],['POST',`/api/v1/admin/appointments/${randomUUID()}/revoke`],
    ['GET','/api/v1/admin/coordinators'],['POST',`/api/v1/admin/users/${randomUUID()}/reset-pin`],
    ['GET','/api/v1/admin/reports/not-me'],['POST',`/api/v1/admin/reports/not-me/${randomUUID()}/resolve`],
    ['GET','/api/v1/admin/account-deletion-requests'],['POST',`/api/v1/admin/account-deletion-requests/${randomUUID()}/complete`],
    ['GET','/api/v1/courses'],['GET','/api/v1/me/course-catalog'],['POST','/api/v1/me/course-enrollments'],
    ['DELETE',`/api/v1/me/course-enrollments/${randomUUID()}`],['POST','/api/v1/courses'],['PATCH',`/api/v1/courses/${randomUUID()}`],['GET',`/api/v1/courses/${randomUUID()}/members`],
    ['POST','/api/v1/admin/legal-holds'],['GET','/api/v1/admin/legal-holds'],
    ['POST',`/api/v1/admin/legal-holds/${randomUUID()}/release`],['GET',`/api/v1/admin/legal-holds/${randomUUID()}/data`],
    ['GET','/api/v1/admin/audit-log'],['GET',`/api/v1/users/${randomUUID()}/photo`],
  ];
  for(const [method,path] of endpoints){
    const response=await fetch(`${apiBase}${path}`,{method,headers:{'content-type':'application/json'},body:method==='GET'?undefined:'{}'});
    assert.equal(response.status,401,`${method} ${path}`);
    assert.equal((await response.json()).error.code,'UNAUTHORIZED');
  }
});

disposableTest('admin login HTTP rate limit rejects request 21 in a fifteen-minute window',async()=>{
  await testPool.query("DELETE FROM auth_rate_limits WHERE action='admin_login'");
  for(let attempt=0;attempt<20;attempt++){
    const response=await fetch(`${apiBase}/api/v1/admin/login`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:'missing@test.invalid',password:'not a valid password'})});
    assert.equal(response.status,401);
  }
  const limited=await fetch(`${apiBase}/api/v1/admin/login`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:'missing@test.invalid',password:'not a valid password'})});
  assert.equal(limited.status,429);
  assert.equal((await limited.json()).error.code,'RATE_LIMITED');
});

disposableTest('deletion remains blocked while policy is draft and leaves personal data untouched',async()=>{
  const admin=await makeAdmin();
  const fixture=await makeStudent();
  const request=(await testPool.query(`INSERT INTO account_deletion_requests(user_id,school_id,source,matricule,registered_phone,message)
    VALUES($1,$2,'app',$3,'+237600000000','erase my account') RETURNING id`,[fixture.userId,fixture.schoolId,fixture.matricule])).rows[0];
  await testPool.query('INSERT INTO auth_devices(user_id,device_id) VALUES($1,$2)',[fixture.userId,'a'.repeat(32)]);
  await testPool.query(`INSERT INTO auth_sessions(token_hash,user_id,token_version,expires_at) VALUES(digest('test session','sha256'),$1,1,now()+interval '1 day')`,[fixture.userId]);
  const service=createAdminService({db:testPool});
  await assert.rejects(service.completeDeletionRequest({id:admin.id},request.id,{identityVerified:true,userNotified:true,notificationProhibitedByLaw:false}),(error)=>error.code==='DELETION_BLOCKED'&&error.details.blockers.includes('deletion_policy_pending_approval'));
  const untouched=await testPool.query(`SELECT name,phone,matricule,deleted_at FROM users WHERE id=$1`,[fixture.userId]);
  assert.deepEqual(untouched.rows[0],{name:'Test Student',phone:'+237600000000',matricule:fixture.matricule,deleted_at:null});
  assert.equal((await testPool.query('SELECT status FROM account_deletion_requests WHERE id=$1',[request.id])).rows[0].status,'pending');
  assert.equal((await testPool.query('SELECT count(*)::int AS n FROM auth_sessions WHERE user_id=$1',[fixture.userId])).rows[0].n,1);
});

disposableTest('deletion reports wallet, unhanded coordinator and all-data legal-hold blockers',async()=>{
  const admin=await makeAdmin({privacyOfficer:true});
  const fixture=await makeStudent({settings:{wallet:true}});
  const request=(await testPool.query(`INSERT INTO account_deletion_requests(user_id,school_id,source)
    VALUES($1,$2,'app') RETURNING id`,[fixture.userId,fixture.schoolId])).rows[0];
  await testPool.query(`INSERT INTO coordinator_appointments(user_id,school_id,class_id,semester_id,kind,valid_from,appointed_by,coordinator_slot)
    VALUES($1,$2,$3,$4,'permanent',now(),$5,1)`,[fixture.userId,fixture.schoolId,fixture.classId,fixture.semesterId,admin.id]);
  const service=createAdminService({db:testPool,deletionPolicyApproved:true,attendanceRetentionAvailable:true});
  await service.createLegalHold({id:admin.id,is_privacy_officer:true},{userId:fixture.userId,reason:'Full hold test',authority:'Test authority',coveredData:['all']});
  await assert.rejects(service.completeDeletionRequest({id:admin.id},request.id,{identityVerified:true,userNotified:true,notificationProhibitedByLaw:false}),(error)=>{
    assert.equal(error.code,'DELETION_BLOCKED');
    assert.ok(error.details.blockers.includes('payment_or_wallet_records_cannot_be_checked_before_their_phase'));
    assert.ok(error.details.blockers.includes('coordinator_handover_required'));
    assert.ok(error.details.blockers.includes('active_legal_hold_covers_all_data'));
    return true;
  });
  assert.equal((await testPool.query('SELECT status FROM account_deletion_requests WHERE id=$1',[request.id])).rows[0].status,'pending');
});

disposableTest('guarded deletion scrub removes profile, session, device, report and request PII in the disposable DB',async()=>{
  const admin=await makeAdmin();
  const fixture=await makeStudent();
  const request=(await testPool.query(`INSERT INTO account_deletion_requests(user_id,school_id,source,matricule,registered_phone,message)
    VALUES($1,$2,'app',$3,'+237600000000','erase my account') RETURNING id`,[fixture.userId,fixture.schoolId,fixture.matricule])).rows[0];
  const report=(await testPool.query(`INSERT INTO not_me_reports(school_id,matricule,name,phone,message)
    VALUES($1,$2,'Test Student','+237600000000','not me') RETURNING id`,[fixture.schoolId,fixture.matricule])).rows[0];
  await testPool.query("UPDATE users SET photo_key='private/test-photo.jpg',temporary_pin_hash=$2,temporary_pin_expires_at=now()+interval '30 minutes',must_change_pin=true WHERE id=$1",[fixture.userId,await hashSecret('temporary test PIN')]);
  await testPool.query('INSERT INTO auth_devices(user_id,device_id) VALUES($1,$2)',[fixture.userId,'b'.repeat(32)]);
  await testPool.query(`INSERT INTO auth_sessions(token_hash,user_id,token_version,expires_at) VALUES(digest('test session deletion','sha256'),$1,1,now()+interval '1 day')`,[fixture.userId]);
  const deletedPhotoKeys=[];
  const service=createAdminService({db:testPool,deletionPolicyApproved:true,attendanceRetentionAvailable:true,deleteUserPhotoKey:async(key)=>deletedPhotoKeys.push(key)});
  const result=await service.completeDeletionRequest({id:admin.id},request.id,{identityVerified:true,userNotified:true,notificationProhibitedByLaw:false});
  assert.equal(result.status,'completed');
  const user=(await testPool.query('SELECT name,phone,matricule,department_id,level,class_id,pin_hash,temporary_pin_hash,photo_key,token_version,deleted_at FROM users WHERE id=$1',[fixture.userId])).rows[0];
  assert.equal(user.name,null);assert.equal(user.phone,null);assert.equal(user.matricule,null);assert.equal(user.department_id,null);assert.equal(user.level,null);assert.equal(user.class_id,null);
  assert.equal(user.pin_hash,null);assert.equal(user.temporary_pin_hash,null);assert.equal(user.photo_key,null);assert.equal(user.token_version,2);assert.ok(user.deleted_at);
  assert.deepEqual(deletedPhotoKeys,['private/test-photo.jpg']);
  assert.equal((await testPool.query('SELECT count(*)::int AS n FROM auth_sessions WHERE user_id=$1',[fixture.userId])).rows[0].n,0);
  assert.equal((await testPool.query('SELECT count(*)::int AS n FROM auth_devices WHERE user_id=$1',[fixture.userId])).rows[0].n,0);
  const scrubbedReport=(await testPool.query('SELECT matricule,name,phone,message FROM not_me_reports WHERE id=$1',[report.id])).rows[0];
  assert.deepEqual(scrubbedReport,{matricule:null,name:null,phone:null,message:null});
  const scrubbedRequest=(await testPool.query('SELECT user_id,school_id,matricule,registered_phone,message,status FROM account_deletion_requests WHERE id=$1',[request.id])).rows[0];
  assert.deepEqual(scrubbedRequest,{user_id:null,school_id:null,matricule:null,registered_phone:null,message:null,status:'completed'});
});

disposableTest('only privacy officers can create, inspect or release legal holds',async()=>{
  const fixture=await makeStudent();
  const regular=await makeAdmin();
  const officer=await makeAdmin({privacyOfficer:true});
  const service=createAdminService({db:testPool});
  const data={userId:fixture.userId,reason:'Disposable test hold',authority:'Test authority',coveredData:['profile']};
  await assert.rejects(service.createLegalHold({id:regular.id,is_privacy_officer:false},data),(error)=>error.status===403);
  const hold=await service.createLegalHold({id:officer.id,is_privacy_officer:true},data);
  assert.equal(hold.status,'active');
  await testPool.query(`INSERT INTO account_legal_hold_records(hold_id,category,payload) VALUES($1,'profile','{"test":"restricted"}'::jsonb)`,[hold.holdId]);
  await assert.rejects(service.legalHoldData({id:regular.id,is_privacy_officer:false},hold.holdId),(error)=>error.status===403);
  assert.equal((await service.legalHoldData({id:officer.id,is_privacy_officer:true},hold.holdId))[0].payload.test,'restricted');
  await assert.rejects(service.releaseLegalHold({id:regular.id,is_privacy_officer:false},hold.holdId),(error)=>error.status===403);
  await service.releaseLegalHold({id:officer.id,is_privacy_officer:true},hold.holdId);
  assert.equal((await service.listLegalHolds({id:officer.id,is_privacy_officer:true},{userId:fixture.userId,status:'released'}))[0].status,'released');
  assert.equal((await testPool.query('SELECT count(*)::int AS n FROM account_legal_hold_records WHERE hold_id=$1',[hold.holdId])).rows[0].n,0);
});

disposableTest('retention expiry preserves legal-hold and unexpired rows and removes expired unheld rows',async()=>{
  const admin=await makeAdmin();
  const fixture=await makeStudent();
  const hold=(await testPool.query(`INSERT INTO account_legal_holds(user_id,reason,authority,covered_data,review_at,created_by)
    VALUES($1,'Audit retention test','Test authority','["security_audit"]'::jsonb,now()+interval '30 days',$2) RETURNING id`,[fixture.userId,admin.id])).rows[0];
  const requestHold=(await testPool.query(`INSERT INTO account_legal_holds(user_id,reason,authority,covered_data,review_at,created_by)
    VALUES($1,'Deletion request retention test','Test authority','["deletion_request"]'::jsonb,now()+interval '30 days',$2) RETURNING id`,[fixture.userId,admin.id])).rows[0];
  const expiredHeld=(await testPool.query(`INSERT INTO audit_log(actor_role,action,target_type,target_id,school_id,occurred_at,retention_expires_at)
    VALUES('admin','test.held','user',$1,$2,now()-interval '2 years',now()-interval '1 year') RETURNING id`,[fixture.userId,fixture.schoolId])).rows[0];
  const expiredFree=(await testPool.query(`INSERT INTO audit_log(actor_role,action,target_type,target_id,school_id,occurred_at,retention_expires_at)
    VALUES('admin','test.expired','user',gen_random_uuid(),$1,now()-interval '2 years',now()-interval '1 year') RETURNING id`,[fixture.schoolId])).rows[0];
  const futureFree=(await testPool.query(`INSERT INTO audit_log(actor_role,action,target_type,target_id,school_id,retention_expires_at)
    VALUES('admin','test.future','user',gen_random_uuid(),$1,now()+interval '1 year') RETURNING id`,[fixture.schoolId])).rows[0];
  const heldRequest=(await testPool.query(`INSERT INTO account_deletion_requests(user_id,school_id,source,status,retention_expires_at)
    VALUES($1,$2,'app','completed',now()-interval '1 year') RETURNING id`,[fixture.userId,fixture.schoolId])).rows[0];
  const freeRequest=(await testPool.query(`INSERT INTO account_deletion_requests(user_id,school_id,source,status,retention_expires_at)
    VALUES($1,$2,'app','completed',now()-interval '1 year') RETURNING id`,[fixture.userId,fixture.schoolId])).rows[0];
  const futureRequest=(await testPool.query(`INSERT INTO account_deletion_requests(user_id,school_id,source,status,retention_expires_at)
    VALUES($1,$2,'app','completed',now()+interval '1 year') RETURNING id`,[fixture.userId,fixture.schoolId])).rows[0];
  const heldReport=(await testPool.query(`INSERT INTO not_me_reports(school_id,matricule,name,phone,message,status,retention_expires_at)
    VALUES($1,$2,'Held Test Student','+237600000000','held report','resolved',now()-interval '1 year') RETURNING id`,[fixture.schoolId,fixture.matricule])).rows[0];
  const freeReport=(await testPool.query(`INSERT INTO not_me_reports(school_id,matricule,name,phone,message,status,retention_expires_at)
    VALUES($1,'UNHELD','Unheld Test Student','+237600000001','expired report','resolved',now()-interval '1 year') RETURNING id`,[fixture.schoolId])).rows[0];
  const futureReport=(await testPool.query(`INSERT INTO not_me_reports(school_id,matricule,name,phone,message,status,retention_expires_at)
    VALUES($1,'FUTURE','Future Test Student','+237600000002','future report','resolved',now()+interval '1 year') RETURNING id`,[fixture.schoolId])).rows[0];
  await testPool.query(`INSERT INTO account_legal_hold_records(hold_id,category,payload) VALUES($1,'deletion_request',$2::jsonb)`,[requestHold.id,JSON.stringify({requestId:heldRequest.id})]);
  const expiryEnv={...process.env,DATABASE_URL:testDatabaseUrl};delete expiryEnv.RETENTION_POLICY_APPROVED;
  const disabledJob=spawnSync(process.execPath,['scripts/expire-retained-data.js'],{encoding:'utf8',env:expiryEnv});
  assert.equal(disabledJob.status,1);assert.match(disabledJob.stderr,/disabled until the deletion and retention policy is approved/);
  const counts=await expireRetainedData(testPool,new Date());
  assert.ok(counts.audit>=1);assert.ok(counts.requests>=1);
  const ids=[expiredHeld.id,expiredFree.id,futureFree.id];
  const auditRows=(await testPool.query('SELECT id FROM audit_log WHERE id=ANY($1::uuid[])',[ids])).rows.map((row)=>row.id);
  assert.ok(auditRows.includes(expiredHeld.id));assert.ok(auditRows.includes(futureFree.id));assert.ok(!auditRows.includes(expiredFree.id));
  const requests=(await testPool.query('SELECT id FROM account_deletion_requests WHERE id=ANY($1::uuid[])',[[heldRequest.id,freeRequest.id,futureRequest.id]])).rows.map((row)=>row.id);
  assert.ok(requests.includes(heldRequest.id));assert.ok(requests.includes(futureRequest.id));assert.ok(!requests.includes(freeRequest.id));
  const reports=(await testPool.query('SELECT id FROM not_me_reports WHERE id=ANY($1::uuid[])',[[heldReport.id,freeReport.id,futureReport.id]])).rows.map((row)=>row.id);
  assert.ok(reports.includes(heldReport.id));assert.ok(reports.includes(futureReport.id));assert.ok(!reports.includes(freeReport.id));
});

disposableTest('course creation saves official Form B code uppercase and keeps BLE signal code separate',async()=>{
  const fixture=await makeStudent();
  const appointment=(await testPool.query(`INSERT INTO coordinator_appointments(user_id,school_id,class_id,semester_id,kind,valid_from,appointed_by,coordinator_slot)
    VALUES($1,$2,$3,$4,'permanent',now()-interval '1 hour',$1,1) RETURNING id`,[fixture.userId,fixture.schoolId,fixture.classId,fixture.semesterId])).rows[0];
  const service=createCourseService({db:testPool,makeSignalCode:()=> 'A1B2C3D4E5F607'});
  const created=await service.create({id:fixture.userId,class_id:fixture.classId,school_id:fixture.schoolId},{name:' Calculus ',code:' math 101 ',credits:3,lecturers:[' Lecturer A ']});
  assert.equal(created.name,'Calculus');
  assert.equal(created.code,'MATH 101');
  assert.equal(created.semesterId,fixture.semesterId);
  assert.equal(created.filter,'A1B2C3');
  assert.notEqual(created.code,created.filter);
  assert.equal((await testPool.query('SELECT count(*)::int AS n FROM audit_log WHERE action=$1 AND target_id=$2',['course.create',created.id])).rows[0].n,1);
  await assert.rejects(service.create({id:fixture.userId,class_id:fixture.classId,school_id:fixture.schoolId},{name:'Other copy',code:'MATH 101',credits:3,lecturers:['Lecturer A']}),(error)=>error.code==='COURSE_EXISTS');
  assert.ok(appointment.id);
  const accountService=createAccountService({db:testPool});
  const bundle=await accountService.courses.bundle({id:fixture.userId,school_id:fixture.schoolId,department_id:fixture.departmentId,level:'L100',class_id:fixture.classId});
  assert.equal(bundle.courses[0].id,created.id);
  assert.deepEqual(bundle.filters,['A1B2C3']);
});

disposableTest('course creation requires an active appointment and uses its semester despite another overlapping semester',async()=>{
  const fixture=await makeStudent();
  const service=createCourseService({db:testPool,makeSignalCode:()=> 'A1B2C3D4E5F607'});
  const coordinator={id:fixture.userId,class_id:fixture.classId,school_id:fixture.schoolId};
  await assert.rejects(service.create(coordinator,{name:'Course',code:'C1',credits:1,lecturers:['Teacher']}),(error)=>error.status===403);
  await testPool.query(`INSERT INTO coordinator_appointments(user_id,school_id,class_id,semester_id,kind,valid_from,appointed_by,coordinator_slot)
    VALUES($1,$2,$3,$4,'permanent',now()-interval '1 hour',$1,1)`,[fixture.userId,fixture.schoolId,fixture.classId,fixture.semesterId]);
  await testPool.query(`INSERT INTO semesters(school_id,name,start_date,end_date) VALUES($1,'Overlapping Semester',current_date-1,current_date+20)`,[fixture.schoolId]);
  const course=await service.create(coordinator,{name:'Course',code:'C1',credits:1,lecturers:['Teacher']});
  assert.equal(course.semesterId,fixture.semesterId);
});

disposableTest('courses reject school-wide BLE filter collisions separately from official course codes',async()=>{
  const fixture=await makeStudent();
  await testPool.query(`INSERT INTO coordinator_appointments(user_id,school_id,class_id,semester_id,kind,valid_from,appointed_by,coordinator_slot)
    VALUES($1,$2,$3,$4,'permanent',now()-interval '1 hour',$1,1)`,[fixture.userId,fixture.schoolId,fixture.classId,fixture.semesterId]);
  const first=await createCourseService({db:testPool,makeSignalCode:()=> 'ABCDEF00000001'}).create({id:fixture.userId,class_id:fixture.classId,school_id:fixture.schoolId},{name:'First',code:'FORM A',credits:1,lecturers:['Teacher']});
  assert.equal(first.filter,'ABCDEF');
  await assert.rejects(createCourseService({db:testPool,makeSignalCode:()=> 'ABCDEF00000002'}).create({id:fixture.userId,class_id:fixture.classId,school_id:fixture.schoolId},{name:'Second',code:'FORM B',credits:1,lecturers:['Teacher']}),(error)=>error.code==='COURSE_FILTER_COLLISION');
});

disposableTest('course update and roster require the active coordinator for that course semester',async()=>{
  const fixture=await makeStudent();
  await testPool.query(`INSERT INTO coordinator_appointments(user_id,school_id,class_id,semester_id,kind,valid_from,appointed_by,coordinator_slot)
    VALUES($1,$2,$3,$4,'permanent',now()-interval '1 hour',$1,1)`,[fixture.userId,fixture.schoolId,fixture.classId,fixture.semesterId]);
  await testPool.query('UPDATE users SET class_id=$2 WHERE id=$1',[fixture.userId,fixture.classId]);
  const coordinator={id:fixture.userId,class_id:fixture.classId,school_id:fixture.schoolId};
  const service=createCourseService({db:testPool,makeSignalCode:()=> 'ABCDEF00000001'});
  const matchingAppointment=await testPool.query(`SELECT a.id,a.school_id,a.class_id,a.semester_id,c.department_id,c.level
    FROM coordinator_appointments a JOIN semesters s ON s.id=a.semester_id AND s.school_id=a.school_id
    JOIN classes c ON c.id=a.class_id AND c.school_id=a.school_id
    WHERE a.user_id=$1 AND a.class_id=$2 AND a.kind='permanent' AND a.revoked_at IS NULL
      AND a.valid_from<=$3 AND COALESCE(a.valid_until,(s.end_date+14)::timestamp AT TIME ZONE 'UTC') >= $3
      AND (s.end_date+14)::timestamp AT TIME ZONE 'UTC' >= $3
      AND ($4::uuid IS NULL OR a.semester_id=$4)`,[fixture.userId,fixture.classId,new Date(),null]);
  assert.equal(matchingAppointment.rows.length,1);
  const course=await service.create(coordinator,{name:'Course',code:'FORM A',credits:1,lecturers:['Teacher']});
  assert.equal((await service.update(coordinator,course.id,{name:'Updated'})).name,'Updated');
  assert.deepEqual(await service.members(coordinator,course.id),[{id:fixture.userId,matricule:fixture.matricule,name:'Test Student',hasPhoto:false,isCoordinator:true}]);
  await testPool.query('UPDATE coordinator_appointments SET revoked_at=now() WHERE user_id=$1',[fixture.userId]);
  await assert.rejects(service.update(coordinator,course.id,{name:'Denied'}),(error)=>error.status===403);
  await assert.rejects(service.members(coordinator,course.id),(error)=>error.status===403);
});

disposableTest('carryover catalog and enrollment are limited to lower levels in own department and current semester',async()=>{
  const fixture=await makeStudent({settings:{carryoverCourses:true}});
  await testPool.query(`INSERT INTO school_levels(school_id,level,sort_order) VALUES($1,'L200',2)`,[fixture.schoolId]);
  const advancedClass=(await testPool.query(`INSERT INTO classes(school_id,department_id,level,name) VALUES($1,$2,'L200','Advanced Class') RETURNING id`,[fixture.schoolId,fixture.departmentId])).rows[0];
  await testPool.query('UPDATE users SET level=$2,class_id=$3 WHERE id=$1',[fixture.userId,'L200',advancedClass.id]);
  const coordinator={id:fixture.userId,class_id:advancedClass.id,school_id:fixture.schoolId};
  await testPool.query(`INSERT INTO coordinator_appointments(user_id,school_id,class_id,semester_id,kind,valid_from,appointed_by,coordinator_slot)
    VALUES($1,$2,$3,$4,'permanent',now()-interval '1 hour',$1,1)`,[fixture.userId,fixture.schoolId,advancedClass.id,fixture.semesterId]);
  const service=createCourseService({db:testPool,makeSignalCode:()=> 'AAA11100000001'});
  const lower=(await testPool.query(`INSERT INTO courses(school_id,class_id,department_id,level,semester_id,name,code,signal_code,filter,credits,lecturers,created_by)
    VALUES($1,$2,$3,'L100',$4,'Lower Course','C1','AAA11100000001','AAA111',2,ARRAY['Teacher'],$5) RETURNING *`,[fixture.schoolId,fixture.classId,fixture.departmentId,fixture.semesterId,fixture.userId])).rows[0];
  await testPool.query(`INSERT INTO course_enrollments(user_id,course_id) VALUES($1,$2)`,[fixture.userId,lower.id]);
  const higher=(await testPool.query(`INSERT INTO courses(school_id,class_id,department_id,level,semester_id,name,code,signal_code,filter,credits,lecturers,created_by)
    VALUES($1,$2,$3,'L200',$4,'Current','C2','BBB22200000002','BBB222',2,ARRAY['Teacher'],$5) RETURNING id`,[fixture.schoolId,advancedClass.id,fixture.departmentId,fixture.semesterId,fixture.userId])).rows[0];
  const student={id:fixture.userId,school_id:fixture.schoolId,department_id:fixture.departmentId,level:'L200',class_id:advancedClass.id};
  const catalog=await service.courseCatalog(student);
  assert.equal(catalog.courses.length,2);
  const enrolled=await service.enroll(student,{courseId:lower.id});
  assert.deepEqual(enrolled,{courseId:lower.id,enrolled:true});
  assert.deepEqual(await service.bundle(student),{
    courses:catalog.courses.map(({courseId,classId,semesterId,name,code,credits,lecturers,filter})=>({id:courseId,classId,semesterId,name,code,credits,lecturers,filter,createdBy:fixture.userId})),
    filters:['AAA111','BBB222'],
    enrolledCourseIds:[lower.id,higher.id],
  });
  await assert.rejects(service.unenroll(student,higher.id),(error)=>error.status===403);
  await service.unenroll(student,lower.id);
  assert.equal((await service.courseCatalog(student)).courses.find((course)=>course.courseId===lower.id).enrolled,false);
});
