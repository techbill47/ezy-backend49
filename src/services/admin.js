import { createHash, randomBytes, randomInt } from 'node:crypto';
import { z } from 'zod';
import { AccountError, hashSecret, verifySecret } from './accounts.js';

const uuid = z.string().uuid();
const tokenHash = (token) => createHash('sha256').update(token).digest();
const dateTime = z.string().datetime({ offset: true });

export function createAdminService({ db, getUserPhoto, deleteUserPhotoKey, now = () => new Date(), temporaryPinTtlMinutes = 30, deletionPolicyApproved = false, attendanceRetentionAvailable = false }) {
  async function writeAudit(client, admin, action, targetType, targetId, schoolId, metadata = {}) {
    await client.query(`INSERT INTO audit_log(actor_user_id,actor_role,action,target_type,target_id,school_id,metadata)
      VALUES($1,'admin',$2,$3,$4,$5,$6::jsonb)`, [admin.id, action, targetType, targetId, schoolId ?? null, JSON.stringify(metadata)]);
  }

  async function login(input) {
    const parsed = z.object({ email: z.string().trim().email().max(254), password: z.string().min(1).max(1024) }).strict().safeParse(input);
    if (!parsed.success) throw new AccountError(400, 'VALIDATION_FAILED', 'Login details are invalid.', { fields: parsed.error.issues.map((i) => i.path.join('.')) });
    const data = parsed.data;
    const client = await db.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const result = await client.query('SELECT * FROM admin_accounts WHERE lower(email)=lower($1) FOR UPDATE', [data.email]);
      const admin = result.rows[0];
      if (!admin || !admin.is_active) throw new AccountError(401, 'UNAUTHORIZED', 'Email or password is incorrect.');
      if (admin.locked_until && new Date(admin.locked_until) > now()) throw new AccountError(423, 'ACCOUNT_LOCKED', 'Admin account is temporarily locked.', { retryAfterSeconds: Math.ceil((new Date(admin.locked_until) - now()) / 1000) });
      if (!(await verifySecret(data.password, admin.password_hash))) {
        const attempts = admin.failed_password_attempts + 1;
        const lockedUntil = attempts >= 5 ? new Date(now().getTime() + 15 * 60_000) : null;
        await client.query(`UPDATE admin_accounts SET failed_password_attempts=$2,locked_until=$3,
          token_version=token_version+$4,updated_at=$5 WHERE id=$1`, [admin.id, attempts >= 5 ? 0 : attempts, lockedUntil, attempts >= 5 ? 1 : 0, now()]);
        await client.query('COMMIT'); committed = true;
        if (attempts >= 5) throw new AccountError(423, 'ACCOUNT_LOCKED', 'Admin account is temporarily locked.', { retryAfterSeconds: 900 });
        throw new AccountError(401, 'UNAUTHORIZED', 'Email or password is incorrect.');
      }
      const token = randomBytes(32).toString('base64url');
      const expiresAt = new Date(now().getTime() + 30 * 86400_000);
      await client.query('UPDATE admin_accounts SET failed_password_attempts=0,locked_until=NULL,updated_at=$2 WHERE id=$1', [admin.id, now()]);
      await client.query('INSERT INTO admin_sessions(token_hash,admin_id,token_version,expires_at) VALUES($1,$2,$3,$4)', [tokenHash(token), admin.id, admin.token_version, expiresAt]);
      await writeAudit(client, admin, 'admin.login', 'admin_account', admin.id, null, { outcome: 'success' });
      await client.query('COMMIT'); committed = true;
      return { token, admin: { id: admin.id, name: admin.name, email: admin.email, isPrivacyOfficer: admin.is_privacy_officer } };
    } catch (error) { if (!committed) await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  }

  async function authenticate(token) {
    if (!token) throw new AccountError(401, 'UNAUTHORIZED', 'A valid admin bearer token is required.');
    const result = await db.query(`SELECT a.id,a.name,a.email,a.is_privacy_officer,a.token_version,s.token_version AS session_version
      FROM admin_sessions s JOIN admin_accounts a ON a.id=s.admin_id
      WHERE s.token_hash=$1 AND s.expires_at>$2 AND a.is_active=true`, [tokenHash(token), now()]);
    const admin = result.rows[0];
    if (!admin || admin.session_version !== admin.token_version) throw new AccountError(401, 'UNAUTHORIZED', 'A valid admin bearer token is required.');
    return admin;
  }

  async function searchStudents(admin, input) {
    const parsed = z.object({ query: z.string().trim().max(200).optional(), schoolId: uuid.optional() }).strict().safeParse(input);
    if (!parsed.success) throw new AccountError(400, 'VALIDATION_FAILED', 'Search details are invalid.', { fields: parsed.error.issues.map((i) => i.path.join('.')) });
    const search = parsed.data.query || null;
    const result = await db.query(`SELECT u.id,u.school_id,u.matricule,u.name,u.photo_key IS NOT NULL AS has_photo,u.class_id,
        EXISTS(SELECT 1 FROM coordinator_appointments a JOIN semesters sem ON sem.id=a.semester_id
          WHERE a.user_id=u.id AND a.revoked_at IS NULL AND a.valid_from<=$3
          AND COALESCE(a.valid_until,(sem.end_date+14)::timestamp AT TIME ZONE 'UTC') >= $3
          AND (sem.end_date+14)::timestamp AT TIME ZONE 'UTC' >= $3) AS is_coordinator
      FROM users u WHERE u.deleted_at IS NULL AND ($1::uuid IS NULL OR u.school_id=$1)
        AND ($2::text IS NULL OR u.name ILIKE '%'||$2||'%' OR u.matricule ILIKE '%'||$2||'%')
      ORDER BY lower(u.name),u.matricule`, [parsed.data.schoolId ?? null, search, now()]);
    return result.rows.map((row) => ({ id: row.id, matricule: row.matricule, name: row.name, hasPhoto: row.has_photo, classId: row.class_id, isCoordinator: row.is_coordinator }));
  }

  async function appoint(admin, input) {
    const parsed = z.object({ userId: uuid, classId: uuid, kind: z.enum(['primary', 'second', 'backup']), validFrom: dateTime.optional(), validUntil: dateTime.optional() }).strict().safeParse(input);
    if (!parsed.success) throw new AccountError(400, 'VALIDATION_FAILED', 'Appointment details are invalid.', { fields: parsed.error.issues.map((i) => i.path.join('.')) });
    const data = parsed.data;
    const validFrom = data.validFrom ? new Date(data.validFrom) : now();
    const validUntil = data.validUntil ? new Date(data.validUntil) : null;
    if (validUntil && validUntil < validFrom) throw new AccountError(400, 'VALIDATION_FAILED', 'validUntil must not precede validFrom.', { fields: ['validUntil'] });
    if (data.kind === 'backup') throw new AccountError(409, 'PHASE_NOT_READY', 'One-session backup appointments require session records, which are planned for Phase 6.');
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const classResult = await client.query('SELECT school_id,department_id,level FROM classes WHERE id=$1 FOR UPDATE', [data.classId]);
      const classRow = classResult.rows[0];
      if (!classRow) throw new AccountError(404, 'NOT_FOUND', 'Class was not found.');
      const studentResult = await client.query('SELECT id,school_id,department_id,level,class_id FROM users WHERE id=$1 AND deleted_at IS NULL FOR UPDATE', [data.userId]);
      const student = studentResult.rows[0];
      if (!student) throw new AccountError(404, 'NOT_FOUND', 'Student was not found.');
      if (student.school_id !== classRow.school_id || student.department_id !== classRow.department_id || student.level !== classRow.level || (student.class_id && student.class_id !== data.classId)) {
        throw new AccountError(403, 'FORBIDDEN', 'Student and class must belong to the same school, department, and level.');
      }
      const semesterResult = await client.query(`SELECT id,end_date FROM semesters WHERE school_id=$1 AND start_date<=$2::date AND end_date>=$2::date
        ORDER BY start_date DESC LIMIT 1`, [classRow.school_id, validFrom]);
      const semester = semesterResult.rows[0];
      if (!semester) throw new AccountError(400, 'VALIDATION_FAILED', 'No configured semester contains the appointment start date.', { fields: ['validFrom'] });
      const active = await client.query(`SELECT id,user_id,coordinator_slot FROM coordinator_appointments
        WHERE school_id=$1 AND class_id=$2 AND kind='permanent' AND revoked_at IS NULL ORDER BY coordinator_slot`, [classRow.school_id, data.classId]);
      let slot;
      if (data.kind === 'primary') {
        if (active.rows.length) throw new AccountError(409, 'ALREADY_APPOINTED', 'This class already has a primary coordinator.');
        slot = 1;
      } else {
        const settings = await client.query('SELECT settings FROM school_settings WHERE school_id=$1', [classRow.school_id]);
        if (settings.rows[0]?.settings?.secondCoordinator !== true) throw new AccountError(403, 'FEATURE_OFF', 'Second coordinators are disabled or not configured for this school.');
        if (active.rows.length !== 1 || active.rows.some((row) => row.user_id === data.userId)) throw new AccountError(409, 'COORDINATOR_LIMIT', 'A second coordinator requires one different active primary coordinator.');
        slot = 2;
      }
      const insert = await client.query(`INSERT INTO coordinator_appointments(user_id,school_id,class_id,semester_id,kind,valid_from,valid_until,appointed_by,coordinator_slot)
        VALUES($1,$2,$3,$4,'permanent',$5,$6,$7,$8) RETURNING id,kind,valid_from,valid_until`,
      [student.id,classRow.school_id,data.classId,semester.id,validFrom,validUntil,admin.id,slot]);
      await client.query('UPDATE users SET class_id=$2,updated_at=$3 WHERE id=$1', [student.id,data.classId,now()]);
      const appointment = insert.rows[0];
      await writeAudit(client,admin,'coordinator.appoint','coordinator_appointment',appointment.id,classRow.school_id,{userId:student.id,classId:data.classId,kind:data.kind,coordinatorSlot:slot,semesterId:semester.id});
      await client.query('COMMIT');
      return { appointmentId:appointment.id,kind:data.kind,validFrom:appointment.valid_from,validUntil:appointment.valid_until };
    } catch (error) { await client.query('ROLLBACK'); if (error.code === '23505') throw new AccountError(409,'COORDINATOR_LIMIT','Class coordinator limit was reached.'); throw error; }
    finally { client.release(); }
  }

  async function revokeAppointment(admin, appointmentId) {
    const parsed = uuid.safeParse(appointmentId);
    if (!parsed.success) throw new AccountError(400,'VALIDATION_FAILED','Appointment id is invalid.',{fields:['appointmentId']});
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query(`UPDATE coordinator_appointments SET revoked_at=$2
        WHERE id=$1 AND revoked_at IS NULL RETURNING id,user_id,school_id,class_id,kind,coordinator_slot`, [appointmentId,now()]);
      if (!result.rows.length) throw new AccountError(404,'NOT_FOUND','Active appointment was not found.');
      const row = result.rows[0];
      await writeAudit(client,admin,'coordinator.revoke','coordinator_appointment',row.id,row.school_id,{userId:row.user_id,classId:row.class_id,kind:row.kind,coordinatorSlot:row.coordinator_slot});
      await client.query('COMMIT');
      return { appointmentId:row.id,revokedAt:now().toISOString() };
    } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  }

  async function listCoordinators(admin, input) {
    const parsed = z.object({ schoolId:uuid.optional(),classId:uuid.optional() }).strict().safeParse(input);
    if (!parsed.success) throw new AccountError(400,'VALIDATION_FAILED','Coordinator filters are invalid.',{fields:parsed.error.issues.map((i)=>i.path.join('.'))});
    const result = await db.query(`SELECT a.id AS appointment_id,a.kind,a.coordinator_slot,a.valid_from,a.valid_until,a.revoked_at,a.class_id,
        u.id,u.matricule,u.name,u.photo_key IS NOT NULL AS has_photo
      FROM coordinator_appointments a JOIN users u ON u.id=a.user_id
      WHERE ($1::uuid IS NULL OR a.school_id=$1) AND ($2::uuid IS NULL OR a.class_id=$2)
      ORDER BY a.created_at DESC`, [parsed.data.schoolId ?? null,parsed.data.classId ?? null]);
    return result.rows.map((row)=>({appointmentId:row.appointment_id,user:{id:row.id,matricule:row.matricule,name:row.name,hasPhoto:row.has_photo},classId:row.class_id,kind:row.kind==='permanent'?(row.coordinator_slot===1?'primary':'second'):'backup',validFrom:row.valid_from,validUntil:row.valid_until,revokedAt:row.revoked_at}));
  }

  async function getPhoto(admin, userId) {
    const parsed = uuid.safeParse(userId);
    if (!parsed.success) throw new AccountError(400,'VALIDATION_FAILED','User id is invalid.',{fields:['userId']});
    if (!getUserPhoto) throw new AccountError(503,'INTERNAL','Photo storage is not configured.');
    return getUserPhoto(userId);
  }

  async function issueTemporaryPin(client,admin,userId,schoolId) {
    const temporaryPin=randomInt(0,10_000).toString().padStart(4,'0');
    const expiresAt=new Date(now().getTime()+temporaryPinTtlMinutes*60_000);
    await client.query(`UPDATE users SET temporary_pin_hash=$2,temporary_pin_expires_at=$3,temporary_pin_used_at=NULL,must_change_pin=true,
      token_version=token_version+1,failed_pin_attempts=0,locked_until=NULL,updated_at=$4 WHERE id=$1`,[userId,await hashSecret(temporaryPin),expiresAt,now()]);
    await client.query('DELETE FROM auth_sessions WHERE user_id=$1',[userId]);
    await client.query('DELETE FROM auth_devices WHERE user_id=$1',[userId]);
    await writeAudit(client,admin,'account.pin_reset','user',userId,schoolId,{expiresAt:expiresAt.toISOString(),deviceReleased:true});
    return {temporaryPin,expiresAt:expiresAt.toISOString()};
  }

  async function resetPin(admin,userId) {
    const parsed=uuid.safeParse(userId);
    if(!parsed.success) throw new AccountError(400,'VALIDATION_FAILED','User id is invalid.',{fields:['userId']});
    const client=await db.connect();
    try{
      await client.query('BEGIN');
      const result=await client.query('SELECT school_id FROM users WHERE id=$1 AND deleted_at IS NULL FOR UPDATE',[userId]);
      if(!result.rows.length) throw new AccountError(404,'NOT_FOUND','Student was not found.');
      const issued=await issueTemporaryPin(client,admin,userId,result.rows[0].school_id);
      await client.query('COMMIT');
      return issued;
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }

  async function listNotMeReports(admin, status) {
    const parsed = z.enum(['pending','resolved','dismissed']).optional().safeParse(status || undefined);
    if (!parsed.success) throw new AccountError(400,'VALIDATION_FAILED','Report status is invalid.',{fields:['status']});
    const result=await db.query(`SELECT id,school_id,matricule,name,phone,message,status,created_at,resolved_at,resolved_by,resolution_note
      FROM not_me_reports WHERE ($1::text IS NULL OR status=$1) ORDER BY created_at DESC`,[parsed.data??null]);
    return result.rows.map((row)=>({reportId:row.id,schoolId:row.school_id,matricule:row.matricule,name:row.name,phone:row.phone,message:row.message,status:row.status,createdAt:row.created_at,resolvedAt:row.resolved_at,resolvedBy:row.resolved_by,note:row.resolution_note}));
  }

  async function resolveNotMeReport(admin, reportId, input) {
    const parsedId=uuid.safeParse(reportId);
    const parsed=z.object({action:z.enum(['reset_account','dismiss']),note:z.string().trim().min(1).max(1000)}).strict().safeParse(input);
    if(!parsedId.success||!parsed.success) throw new AccountError(400,'VALIDATION_FAILED','Report resolution is invalid.',{fields:!parsedId.success?['reportId']:parsed.error.issues.map((i)=>i.path.join('.'))});
    const client=await db.connect();
    try {
      await client.query('BEGIN');
      const reportResult=await client.query('SELECT id,school_id,matricule FROM not_me_reports WHERE id=$1 AND status=$2 FOR UPDATE',[reportId,'pending']);
      const reportRow=reportResult.rows[0];
      if(!reportRow) throw new AccountError(404,'NOT_FOUND','Pending report was not found.');
      let reset=null;
      if(parsed.data.action==='reset_account'){
        const target=await client.query('SELECT id FROM users WHERE school_id=$1 AND upper(matricule)=upper($2) AND deleted_at IS NULL FOR UPDATE',[reportRow.school_id,reportRow.matricule]);
        if(!target.rows.length) throw new AccountError(404,'NOT_FOUND','Account for this report was not found.');
        reset=await issueTemporaryPin(client,admin,target.rows[0].id,reportRow.school_id);
      }
      const status=parsed.data.action==='dismiss'?'dismissed':'resolved';
      const report=await client.query(`UPDATE not_me_reports SET status=$2,resolved_by=$3,resolved_at=$4,resolution_note=$5,
        matricule=NULL,name=NULL,phone=NULL,message=NULL
        WHERE id=$1 RETURNING id,school_id`,[reportId,status,admin.id,now(),parsed.data.action]);
      if(!report.rows.length) throw new AccountError(404,'NOT_FOUND','Pending report was not found.');
      await writeAudit(client,admin,`report.not_me.${parsed.data.action}`,'not_me_report',reportId,report.rows[0].school_id);
      await client.query('COMMIT');
      return {reportId,status,...(reset??{})};
    } catch(error){await client.query('ROLLBACK');throw error;} finally{client.release();}
  }

  async function listDeletionRequests(admin, status) {
    const parsed=z.enum(['pending','cancelled','completed']).optional().safeParse(status||undefined);
    if(!parsed.success) throw new AccountError(400,'VALIDATION_FAILED','Deletion status is invalid.',{fields:['status']});
    const result=await db.query(`SELECT id,user_id,school_id,matricule,registered_phone,message,source,status,
      acknowledge_queued_checkins_loss,created_at,scheduled_for,due_at,identity_verified_at,verified_by,user_notified,notification_prohibited_by_law,completed_at,handled_by,resolution_note
      FROM account_deletion_requests WHERE ($1::text IS NULL OR status=$1) ORDER BY created_at DESC`,[parsed.data??null]);
    return result.rows.map((row)=>({requestId:row.id,userId:row.user_id,schoolId:row.school_id,matricule:row.matricule,registeredPhone:row.registered_phone,message:row.message,source:row.source,status:row.status,acknowledgeQueuedCheckinsLoss:row.acknowledge_queued_checkins_loss,createdAt:row.created_at,scheduledFor:row.scheduled_for,dueAt:row.due_at,identityVerifiedAt:row.identity_verified_at,verifiedBy:row.verified_by,userNotified:row.user_notified,notificationProhibitedByLaw:row.notification_prohibited_by_law,completedAt:row.completed_at,handledBy:row.handled_by,note:row.resolution_note}));
  }

  async function completeDeletionRequest(admin, requestId, input) {
    const parsedId=uuid.safeParse(requestId);
    const parsed=z.object({identityVerified:z.boolean(),userNotified:z.boolean(),notificationProhibitedByLaw:z.boolean()}).strict().safeParse(input);
    if(!parsedId.success||!parsed.success) throw new AccountError(400,'VALIDATION_FAILED','Deletion completion is invalid.',{fields:!parsedId.success?['requestId']:parsed.error.issues.map((i)=>i.path.join('.'))});
    if(!parsed.data.identityVerified) throw new AccountError(403,'FORBIDDEN','The request must be identity-verified before completion.');
    if(parsed.data.userNotified===parsed.data.notificationProhibitedByLaw) throw new AccountError(400,'VALIDATION_FAILED','Record either user notification or that notification is prohibited by law.',{fields:['userNotified','notificationProhibitedByLaw']});
    const client=await db.connect();
    try{
      await client.query('BEGIN');
      const requestResult=await client.query(`SELECT * FROM account_deletion_requests WHERE id=$1 AND status='pending' FOR UPDATE`,[requestId]);
      const deletion=requestResult.rows[0];
      if(!deletion) throw new AccountError(404,'NOT_FOUND','Pending deletion request was not found.');
      const userResult=deletion.user_id
        ? await client.query('SELECT * FROM users WHERE id=$1 AND deleted_at IS NULL FOR UPDATE',[deletion.user_id])
        : await client.query(`SELECT * FROM users WHERE school_id=$1 AND upper(matricule)=upper($2) AND phone=$3 AND deleted_at IS NULL FOR UPDATE`,[deletion.school_id,deletion.matricule,deletion.registered_phone]);
      const user=userResult.rows[0]??null;
      let activeHolds=[];
      let photoHeld=false;
      if(user){
        const settingsResult=await client.query('SELECT settings FROM school_settings WHERE school_id=$1',[user.school_id]);
        const settings=settingsResult.rows[0]?.settings??{};
        const blockers=[];
        if (!deletionPolicyApproved) blockers.push('deletion_policy_pending_approval');
        if (!attendanceRetentionAvailable) blockers.push('attendance_retention_storage_not_available');
        if(settings.wallet===true||settings.fee?.enabled===true) blockers.push('payment_or_wallet_records_cannot_be_checked_before_their_phase');
        const appointments=await client.query(`SELECT a.id,a.class_id FROM coordinator_appointments a JOIN semesters s ON s.id=a.semester_id
          WHERE a.user_id=$1 AND a.kind='permanent' AND a.revoked_at IS NULL AND a.valid_from<=$2
          AND COALESCE(a.valid_until,(s.end_date+14)::timestamp AT TIME ZONE 'UTC') >= $2
          AND (s.end_date+14)::timestamp AT TIME ZONE 'UTC' >= $2 FOR UPDATE OF a`,[user.id,now()]);
        for(const appointment of appointments.rows){
          const replacement=await client.query(`SELECT 1 FROM coordinator_appointments a JOIN semesters s ON s.id=a.semester_id
            WHERE a.class_id=$1 AND a.user_id<>$2 AND a.kind='permanent' AND a.revoked_at IS NULL AND a.valid_from<=$3
            AND COALESCE(a.valid_until,(s.end_date+14)::timestamp AT TIME ZONE 'UTC') >= $3
            AND (s.end_date+14)::timestamp AT TIME ZONE 'UTC' >= $3 LIMIT 1`,[appointment.class_id,user.id,now()]);
          if(!replacement.rows.length) blockers.push('coordinator_handover_required');
        }
        const holdResult=await client.query(`SELECT * FROM account_legal_holds WHERE user_id=$1 AND released_at IS NULL FOR UPDATE`,[user.id]);
        activeHolds=holdResult.rows;
        if(activeHolds.some((hold)=>hold.covered_data.includes('all'))) blockers.push('active_legal_hold_covers_all_data');
        if(blockers.length) throw new AccountError(409,'DELETION_BLOCKED','Deletion is blocked until the listed conditions are resolved.',{blockers:[...new Set(blockers)]});
        for(const hold of activeHolds){
          if(hold.covered_data.includes('profile')) await client.query(`INSERT INTO account_legal_hold_records(hold_id,category,payload)
            VALUES($1,'profile',$2::jsonb) ON CONFLICT(hold_id,category) DO NOTHING`,[hold.id,JSON.stringify({schoolId:user.school_id,departmentId:user.department_id,level:user.level,classId:user.class_id,name:user.name,matricule:user.matricule,phone:user.phone})]);
          if(user.photo_key&&hold.covered_data.includes('photo')){
            photoHeld=true;
            await client.query(`INSERT INTO account_legal_hold_records(hold_id,category,payload)
              VALUES($1,'photo',$2::jsonb) ON CONFLICT(hold_id,category) DO NOTHING`,[hold.id,JSON.stringify({photoKey:user.photo_key})]);
          }
        }
        for(const hold of activeHolds.filter((item)=>item.covered_data.includes('all')||item.covered_data.includes('security_audit'))){
          const reports=await client.query(`SELECT id,school_id,matricule,name,phone,message,status,created_at,resolved_at,resolved_by,resolution_note
            FROM not_me_reports WHERE school_id=$1 AND upper(matricule)=upper($2)`,[user.school_id,user.matricule]);
          if(reports.rows.length) await client.query(`INSERT INTO account_legal_hold_records(hold_id,category,payload)
            VALUES($1,'not_me_reports',$2::jsonb) ON CONFLICT(hold_id,category) DO NOTHING`,[hold.id,JSON.stringify({reports:reports.rows})]);
        }
        const requestHolds=activeHolds.filter((hold)=>hold.covered_data.includes('deletion_request')||hold.covered_data.includes('all'));
        for(const hold of requestHolds) await client.query(`INSERT INTO account_legal_hold_records(hold_id,category,payload)
          VALUES($1,'deletion_request',$2::jsonb) ON CONFLICT(hold_id,category) DO NOTHING`,[hold.id,JSON.stringify({requestId:deletion.id,source:deletion.source,createdAt:deletion.created_at,dueAt:deletion.due_at,status:deletion.status})]);
        await client.query('UPDATE coordinator_appointments SET revoked_at=$2 WHERE user_id=$1 AND revoked_at IS NULL',[user.id,now()]);
        if(user.photo_key&&!photoHeld){
          if(!deleteUserPhotoKey) throw new AccountError(503,'INTERNAL','Private photo deletion is not configured.');
          await deleteUserPhotoKey(user.photo_key);
        }
        await client.query(`UPDATE users SET name=NULL,phone=NULL,matricule=NULL,department_id=NULL,level=NULL,class_id=NULL,
          pin_hash=NULL,temporary_pin_hash=NULL,temporary_pin_expires_at=NULL,temporary_pin_used_at=NULL,must_change_pin=false,photo_key=NULL,
          token_version=token_version+1,deleted_at=$2,updated_at=$2 WHERE id=$1`,[user.id,now()]);
        await client.query('DELETE FROM auth_sessions WHERE user_id=$1',[user.id]);
        await client.query('DELETE FROM auth_devices WHERE user_id=$1',[user.id]);
        await client.query('UPDATE not_me_reports SET matricule=NULL,name=NULL,phone=NULL,message=NULL WHERE school_id=$1 AND upper(matricule)=upper($2)',[user.school_id,user.matricule]);
        await writeAudit(client,admin,'account.deletion.complete','user',user.id,user.school_id,{policyVersion:'pilot-v0.1'});
      }
      await client.query(`UPDATE account_deletion_requests SET user_id=NULL,school_id=NULL,matricule=NULL,registered_phone=NULL,message=NULL,
        status='completed',identity_verified_at=$2,verified_by=$3,user_notified=$4,notification_prohibited_by_law=$5,
        handled_by=$3,completed_at=$2,retention_expires_at=$2::timestamptz+interval '3 years',resolution_note='completed after deletion checks'
        WHERE id=$1`,[requestId,now(),admin.id,parsed.data.userNotified,parsed.data.notificationProhibitedByLaw]);
      await writeAudit(client,admin,'account.deletion.request_complete','account_deletion_request',requestId,null,{userNotified:parsed.data.userNotified,notificationProhibitedByLaw:parsed.data.notificationProhibitedByLaw});
      await client.query('COMMIT');
      return {requestId,status:'completed',completedAt:now().toISOString()};
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }

  function requirePrivacyOfficer(admin) {
    if(!admin.is_privacy_officer) throw new AccountError(403,'FORBIDDEN','Only the designated privacy officer can manage legal holds.');
  }

  async function createLegalHold(admin,input) {
    requirePrivacyOfficer(admin);
    const allowed=['all','profile','photo','attendance','payments','wallet','security_audit','deletion_request','analytics','notehub','backup'];
    const parsed=z.object({userId:uuid,reason:z.string().trim().min(1).max(2000),authority:z.string().trim().min(1).max(1000),coveredData:z.array(z.enum(allowed)).min(1).max(11).refine((items)=>new Set(items).size===items.length),reviewAt:dateTime.optional()}).strict().safeParse(input);
    if(!parsed.success) throw new AccountError(400,'VALIDATION_FAILED','Legal hold details are invalid.',{fields:parsed.error.issues.map((i)=>i.path.join('.'))});
    const reviewAt=parsed.data.reviewAt?new Date(parsed.data.reviewAt):new Date(now().getTime()+90*86400_000);
    if(reviewAt<=now()||reviewAt>new Date(now().getTime()+90*86400_000)) throw new AccountError(400,'VALIDATION_FAILED','Legal holds must be reviewed within 90 days.',{fields:['reviewAt']});
    if(parsed.data.coveredData.includes('all')&&parsed.data.coveredData.length!==1) throw new AccountError(400,'VALIDATION_FAILED','Use all by itself or list specific data categories.',{fields:['coveredData']});
    const client=await db.connect();
    try{
      await client.query('BEGIN');
      const user=await client.query('SELECT id FROM users WHERE id=$1 AND deleted_at IS NULL FOR UPDATE',[parsed.data.userId]);
      if(!user.rows.length) throw new AccountError(404,'NOT_FOUND','Active account was not found.');
      const inserted=await client.query(`INSERT INTO account_legal_holds(user_id,reason,authority,covered_data,review_at,created_by)
        VALUES($1,$2,$3,$4::jsonb,$5,$6) RETURNING id,started_at,review_at`,[parsed.data.userId,parsed.data.reason,parsed.data.authority,JSON.stringify(parsed.data.coveredData),reviewAt,admin.id]);
      const hold=inserted.rows[0];
      await writeAudit(client,admin,'account.legal_hold.create','account_legal_hold',hold.id,null,{userId:parsed.data.userId,coveredData:parsed.data.coveredData,reviewAt:hold.review_at});
      await client.query('COMMIT');
      return {holdId:hold.id,userId:parsed.data.userId,coveredData:parsed.data.coveredData,startedAt:hold.started_at,reviewAt:hold.review_at,status:'active'};
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }

  async function listLegalHolds(admin,input) {
    requirePrivacyOfficer(admin);
    const parsed=z.object({userId:uuid.optional(),status:z.enum(['active','released']).optional()}).strict().safeParse(input);
    if(!parsed.success) throw new AccountError(400,'VALIDATION_FAILED','Legal hold filters are invalid.',{fields:parsed.error.issues.map((i)=>i.path.join('.'))});
    const result=await db.query(`SELECT id,user_id,reason,authority,covered_data,started_at,review_at,created_by,released_at,released_by
      FROM account_legal_holds WHERE ($1::uuid IS NULL OR user_id=$1) AND ($2::text IS NULL OR ($2='active' AND released_at IS NULL) OR ($2='released' AND released_at IS NOT NULL))
      ORDER BY started_at DESC`,[parsed.data.userId??null,parsed.data.status??null]);
    return result.rows.map((row)=>({holdId:row.id,userId:row.user_id,reason:row.reason,authority:row.authority,coveredData:row.covered_data,startedAt:row.started_at,reviewAt:row.review_at,createdBy:row.created_by,releasedAt:row.released_at,releasedBy:row.released_by,status:row.released_at?'released':new Date(row.review_at)<=now()?'review_overdue':'active'}));
  }

  async function releaseLegalHold(admin,holdId) {
    requirePrivacyOfficer(admin);
    const parsed=uuid.safeParse(holdId);
    if(!parsed.success) throw new AccountError(400,'VALIDATION_FAILED','Legal hold id is invalid.',{fields:['holdId']});
    const client=await db.connect();
    try{
      await client.query('BEGIN');
      const result=await client.query(`UPDATE account_legal_holds SET released_at=$2,released_by=$3
        WHERE id=$1 AND released_at IS NULL RETURNING id,user_id`,[holdId,now(),admin.id]);
      if(!result.rows.length) throw new AccountError(404,'NOT_FOUND','Active legal hold was not found.');
      await client.query('DELETE FROM account_legal_hold_records WHERE hold_id=$1',[holdId]);
      await writeAudit(client,admin,'account.legal_hold.release','account_legal_hold',holdId,null,{userId:result.rows[0].user_id});
      await client.query('COMMIT');
      return {holdId,status:'released',releasedAt:now().toISOString()};
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }

  async function legalHoldData(admin,holdId) {
    requirePrivacyOfficer(admin);
    const parsed=uuid.safeParse(holdId);
    if(!parsed.success) throw new AccountError(400,'VALIDATION_FAILED','Legal hold id is invalid.',{fields:['holdId']});
    const result=await db.query('SELECT category,payload,captured_at FROM account_legal_hold_records WHERE hold_id=$1 ORDER BY category',[holdId]);
    return result.rows.map((row)=>({category:row.category,payload:row.payload,capturedAt:row.captured_at}));
  }

  async function auditLog(admin, input) {
    const parsed=z.object({cursor:z.string().max(200).optional(),type:z.string().trim().min(1).max(100).optional()}).strict().safeParse(input);
    if(!parsed.success) throw new AccountError(400,'VALIDATION_FAILED','Audit filters are invalid.',{fields:parsed.error.issues.map((i)=>i.path.join('.'))});
    let beforeTime=null;let beforeId=null;
    if(parsed.data.cursor){
      try{const text=Buffer.from(parsed.data.cursor,'base64url').toString('utf8');const separator=text.lastIndexOf('|');beforeTime=text.slice(0,separator);beforeId=text.slice(separator+1);if(separator<1||Number.isNaN(Date.parse(beforeTime))||!uuid.safeParse(beforeId).success)throw new Error('cursor');}
      catch{throw new AccountError(400,'VALIDATION_FAILED','Audit cursor is invalid.',{fields:['cursor']});}
    }
    const result=await db.query(`SELECT id,actor_user_id,actor_role,action,target_type,target_id,school_id,occurred_at,request_id,metadata
      FROM audit_log WHERE ($1::text IS NULL OR action=$1) AND ($2::timestamptz IS NULL OR (occurred_at,id)<($2::timestamptz,$3::uuid))
      ORDER BY occurred_at DESC,id DESC LIMIT 51`,[parsed.data.type??null,beforeTime,beforeId]);
    const rows=result.rows.slice(0,50);const last=rows.at(-1);const nextCursor=result.rows.length>50&&last?Buffer.from(`${new Date(last.occurred_at).toISOString()}|${last.id}`).toString('base64url'):null;
    return {items:rows.map((row)=>({id:row.id,actorUserId:row.actor_user_id,actorRole:row.actor_role,action:row.action,targetType:row.target_type,targetId:row.target_id,schoolId:row.school_id,occurredAt:row.occurred_at,requestId:row.request_id,metadata:row.metadata})),nextCursor};
  }

  return {login,authenticate,searchStudents,appoint,revokeAppointment,listCoordinators,getPhoto,resetPin,listNotMeReports,resolveNotMeReport,listDeletionRequests,completeDeletionRequest,createLegalHold,listLegalHolds,releaseLegalHold,legalHoldData,auditLog};
}
