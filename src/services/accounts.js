import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual, sign } from 'node:crypto';
import { promisify } from 'node:util';
import { z } from 'zod';
import { createCourseService } from './courses.js';

const scrypt = promisify(scryptCallback);
const idSchema = z.string().uuid();
const deviceSchema = z.string().regex(/^[a-fA-F0-9]{32}$/);
const pinSchema = z.string().regex(/^\d{4}$/);
const accountSchema = z.object({
  schoolId: idSchema, departmentId: idSchema, level: z.string().trim().min(1).max(80),
  matricule: z.string().trim().min(1).max(100), name: z.string().trim().min(1).max(200),
  phone: z.string().trim().min(5).max(40), pin: pinSchema, consentAccepted: z.literal(true), deviceId: deviceSchema,
}).strict();

export class AccountError extends Error {
  constructor(status, code, message, details = {}) { super(message); this.status = status; this.code = code; this.details = details; }
}

export async function hashSecret(secret) {
  const salt = randomBytes(16);
  const derived = await scrypt(secret, salt, 64);
  return `scrypt$${salt.toString('base64url')}$${derived.toString('base64url')}`;
}

export async function verifySecret(secret, encoded) {
  const [scheme, saltText, hashText] = encoded.split('$');
  if (scheme !== 'scrypt' || !saltText || !hashText) return false;
  const expected = Buffer.from(hashText, 'base64url');
  const actual = await scrypt(secret, Buffer.from(saltText, 'base64url'), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export const hashPin = hashSecret;
export const verifyPin = verifySecret;

const tokenHash = (token) => createHash('sha256').update(token).digest();
const safeUser = (row) => ({
  id: row.id, matricule: row.matricule, name: row.name, phone: row.phone,
  schoolId: row.school_id, departmentId: row.department_id, level: row.level,
  classId: row.class_id, hasPhoto: Boolean(row.photo_key), isCoordinator: Boolean(row.is_coordinator),
  mustChangePin: Boolean(row.must_change_pin),
  locale: 'en', enrolledCourseIds: [],
});

export function createAccountService({ db, privateKey, keyId = 'primary', photoStorage = null, now = () => new Date() }) {
  let storage = photoStorage;
  const courses = createCourseService({ db, now });
  async function settingsFor(schoolId, client = db) {
    const result = await client.query('SELECT settings FROM school_settings WHERE school_id = $1', [schoolId]);
    return result.rows[0]?.settings ?? {};
  }

  async function listSchools() {
    const result = await db.query('SELECT id,name,short_name,matricule_hint,matricule_example FROM schools WHERE is_active=true ORDER BY name');
    return result.rows.map((row) => ({ id: row.id, name: row.name, shortName: row.short_name, matriculeHint: row.matricule_hint, matriculeExample: row.matricule_example }));
  }

  async function registrationOptions(schoolId) {
    const parsed = idSchema.safeParse(schoolId);
    if (!parsed.success) throw new AccountError(400,'VALIDATION_FAILED','School id is invalid.',{fields:['schoolId']});
    const school = await db.query('SELECT id FROM schools WHERE id=$1 AND is_active=true',[schoolId]);
    if (!school.rows.length) throw new AccountError(404,'NOT_FOUND','School was not found.');
    const [departments, levels, schoolSettings] = await Promise.all([
      db.query('SELECT id,name FROM departments WHERE school_id=$1 ORDER BY name',[schoolId]),
      db.query('SELECT level FROM school_levels WHERE school_id=$1 ORDER BY sort_order',[schoolId]),
      settingsFor(schoolId),
    ]);
    return { departments:departments.rows, levels:levels.rows.map((row)=>row.level), settings:schoolSettings };
  }

  async function roleGrant(userId, schoolId, classId, client = db) {
    if (!classId) return null;
    const result = await client.query(`
      SELECT a.valid_from, a.valid_until, s.end_date
      FROM coordinator_appointments a JOIN semesters s ON s.id = a.semester_id AND s.school_id = a.school_id
      WHERE a.user_id = $1 AND a.school_id = $2 AND a.class_id = $3
        AND a.valid_from <= $4 AND COALESCE(a.valid_until, (s.end_date + 14)::timestamp AT TIME ZONE 'UTC') >= $4
        AND (s.end_date + 14)::timestamp AT TIME ZONE 'UTC' >= $4
        AND a.revoked_at IS NULL
      ORDER BY a.valid_from DESC LIMIT 1`, [userId, schoolId, classId, now()]);
    if (!result.rows.length) return null;
    if (!privateKey) throw new AccountError(503, 'INTERNAL', 'Coordinator grant signing is not configured.');
    const validUntil = new Date(new Date(`${result.rows[0].end_date}T00:00:00.000Z`).getTime() + 14 * 86400000);
    const payload = { userId, schoolId, classId, role: 'coordinator', issuedAt: now().toISOString(), validUntil: validUntil.toISOString(), keyId };
    const canonical = JSON.stringify(Object.fromEntries(Object.entries(payload).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)));
    const signature = sign(null, Buffer.from(canonical, 'utf8'), privateKey).toString('base64url');
    return { payload, signature };
  }

  async function issueToken(userId, version, client = db) {
    const token = randomBytes(32).toString('base64url');
    const expires = new Date(now().getTime() + 30 * 86400000);
    await client.query('INSERT INTO auth_sessions(token_hash,user_id,token_version,expires_at) VALUES($1,$2,$3,$4)', [tokenHash(token), userId, version, expires]);
    return token;
  }

  async function bundle(user, client = db) {
    const [schoolSettings, grant] = await Promise.all([settingsFor(user.school_id, client), roleGrant(user.id, user.school_id, user.class_id, client)]);
    const courseBundle=await courses.bundle(user,client);
    return { user: { ...safeUser({ ...user, is_coordinator: Boolean(grant) }), enrolledCourseIds:courseBundle.enrolledCourseIds }, roleGrant: grant, schoolSettings, class: user.class_id ? { id: user.class_id, schoolId: user.school_id, departmentId: user.department_id, level: user.level } : null, courses: courseBundle.courses, filters: courseBundle.filters };
  }

  async function register(input) {
    const parsed = accountSchema.safeParse(input);
    if (!parsed.success) throw new AccountError(400, 'VALIDATION_FAILED', 'Registration details are invalid.', { fields: parsed.error.issues.map((i) => i.path.join('.')) });
    const data = parsed.data;
    const school = await db.query('SELECT matricule_pattern FROM schools WHERE id=$1 AND is_active=true', [data.schoolId]);
    if (!school.rows.length) throw new AccountError(400, 'VALIDATION_FAILED', 'Registration details are invalid.', { fields: ['schoolId'] });
    let matriculeValid = false;
    try { matriculeValid = new RegExp(school.rows[0].matricule_pattern, 'i').test(data.matricule); } catch { /* invalid configured pattern is an operational error */ }
    if (!matriculeValid) throw new AccountError(400, 'VALIDATION_FAILED', 'Registration details are invalid.', { fields: ['matricule'] });
    const place = await db.query(`SELECT 1 FROM departments d JOIN school_levels l ON l.school_id=d.school_id WHERE d.school_id=$1 AND d.id=$2 AND l.level=$3`, [data.schoolId, data.departmentId, data.level]);
    if (!place.rows.length) throw new AccountError(400, 'VALIDATION_FAILED', 'Registration details are invalid.', { fields: ['departmentId', 'level'] });
    const pinHash = await hashPin(data.pin);
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const created = await client.query(`INSERT INTO users(school_id,department_id,level,matricule,name,phone,pin_hash,consent_accepted_at)
        VALUES($1,$2,$3,upper($4),$5,$6,$7,$8) RETURNING *`, [data.schoolId, data.departmentId, data.level, data.matricule, data.name, data.phone, pinHash, now()]);
      const user = created.rows[0];
      await client.query('INSERT INTO auth_devices(user_id,device_id) VALUES($1,$2)', [user.id, data.deviceId]);
      const token = await issueToken(user.id, user.token_version, client);
      await client.query('INSERT INTO audit_log(actor_user_id,actor_role,action,target_type,target_id,school_id,metadata) VALUES($1,\'student\',\'account.register\',\'user\',$1,$2,\'{}\')', [user.id, user.school_id]);
      await client.query('COMMIT');
      return { token, ...await bundle(user) };
    } catch (error) {
      await client.query('ROLLBACK');
      if (error.code === '23505') throw new AccountError(409, 'MATRICULE_TAKEN', 'This matricule is already registered.');
      throw error;
    } finally { client.release(); }
  }

  async function authenticate(token) {
    if (!token) throw new AccountError(401, 'UNAUTHORIZED', 'A valid bearer token is required.');
    const result = await db.query(`SELECT u.*, d.device_id, s.token_version AS session_version FROM auth_sessions s JOIN users u ON u.id=s.user_id JOIN auth_devices d ON d.user_id=u.id
      WHERE s.token_hash=$1 AND s.expires_at>$2 AND u.deleted_at IS NULL`, [tokenHash(token), now()]);
    const user = result.rows[0];
    if (!user || user.session_version !== user.token_version) throw new AccountError(401, 'UNAUTHORIZED', 'A valid bearer token is required.');
    return user;
  }

  async function login(input) {
    const parsed = z.object({ matricule: z.string().trim().min(1).max(100), pin: pinSchema, deviceId: deviceSchema, schoolId: idSchema.optional() }).strict().safeParse(input);
    if (!parsed.success) throw new AccountError(400, 'VALIDATION_FAILED', 'Login details are invalid.', { fields: parsed.error.issues.map((i) => i.path.join('.')) });
    const data = parsed.data;
    const client = await db.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const result = await client.query(`SELECT u.*, d.device_id FROM users u LEFT JOIN auth_devices d ON d.user_id=u.id WHERE upper(u.matricule)=upper($1) AND u.deleted_at IS NULL AND ($2::uuid IS NULL OR u.school_id=$2) FOR UPDATE OF u`, [data.matricule, data.schoolId ?? null]);
      if (result.rows.length !== 1) throw new AccountError(401, 'UNAUTHORIZED', 'Matricule or PIN is incorrect.');
      const user = result.rows[0];
      if (user.locked_until && new Date(user.locked_until) > now()) throw new AccountError(423, 'ACCOUNT_LOCKED', 'Account is temporarily locked.', { retryAfterSeconds: Math.ceil((new Date(user.locked_until) - now()) / 1000) });
      const permanentPinValid = Boolean(!user.must_change_pin && await verifyPin(data.pin, user.pin_hash));
      const temporaryPinValid = Boolean(user.must_change_pin && !user.temporary_pin_used_at && user.temporary_pin_hash && user.temporary_pin_expires_at && new Date(user.temporary_pin_expires_at) > now() && await verifyPin(data.pin, user.temporary_pin_hash));
      if (!permanentPinValid && !temporaryPinValid) {
        const attempts = user.failed_pin_attempts + 1;
        let lockedUntil = null; let locks = user.lockout_count;
        if (attempts >= 5) { locks += 1; lockedUntil = new Date(now().getTime() + 15 * 60000 * 2 ** (locks - 1)); }
        await client.query('UPDATE users SET failed_pin_attempts=$2,lockout_count=$3,locked_until=$4,token_version=token_version+$5,updated_at=$6 WHERE id=$1', [user.id, attempts >= 5 ? 0 : attempts, locks, lockedUntil, attempts >= 5 ? 1 : 0, now()]);
        await client.query('COMMIT'); committed = true;
        if (attempts >= 5) throw new AccountError(423, 'ACCOUNT_LOCKED', 'Account is temporarily locked.', { retryAfterSeconds: Math.ceil((lockedUntil - now()) / 1000) });
        throw new AccountError(401, 'UNAUTHORIZED', 'Matricule or PIN is incorrect.');
      }
      if (user.device_id && user.device_id !== data.deviceId) throw new AccountError(409, 'DEVICE_NOT_ALLOWED', 'This account is bound to another phone. A PIN reset is required.');
      await client.query('UPDATE users SET failed_pin_attempts=0,locked_until=NULL WHERE id=$1', [user.id]);
      if (!user.device_id) await client.query('INSERT INTO auth_devices(user_id,device_id) VALUES($1,$2)', [user.id, data.deviceId]);
      if (temporaryPinValid) await client.query('UPDATE users SET temporary_pin_used_at=$2 WHERE id=$1', [user.id,now()]);
      const token = await issueToken(user.id, user.token_version, client);
      await client.query('COMMIT');
      committed = true;
      const accountBundle = await bundle(user);
      if (temporaryPinValid) {
        accountBundle.roleGrant = null;
        accountBundle.user.mustChangePin = true;
      }
      return { token, ...accountBundle };
    } catch (error) { if (!committed) await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  }

  async function refresh(user) {
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      await client.query('UPDATE auth_sessions SET expires_at=$2 WHERE user_id=$1', [user.id, now()]);
      const token = await issueToken(user.id, user.token_version, client);
      await client.query('COMMIT');
      return { token, ...await bundle(user) };
    } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  }

  async function logout(user) {
    await db.query('UPDATE users SET token_version=token_version+1,updated_at=$2 WHERE id=$1', [user.id, now()]);
    await db.query('DELETE FROM auth_sessions WHERE user_id=$1', [user.id]);
  }

  async function setPin(user, input) {
    const parsed = z.union([
      z.object({ currentPin: pinSchema, newPin: pinSchema }).strict(),
      z.object({ temporaryPin: pinSchema, newPin: pinSchema }).strict(),
    ]).safeParse(input);
    if (!parsed.success) throw new AccountError(400, 'VALIDATION_FAILED', 'PIN details are invalid.', { fields: parsed.error.issues.map((i) => i.path.join('.')) });
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const current = await client.query('SELECT pin_hash,temporary_pin_hash,temporary_pin_expires_at,must_change_pin FROM users WHERE id=$1 AND deleted_at IS NULL FOR UPDATE', [user.id]);
      const account=current.rows[0];
      if (!account) throw new AccountError(401, 'UNAUTHORIZED', 'Current PIN is incorrect.');
      if ('temporaryPin' in parsed.data) {
        if (!account.must_change_pin || !account.temporary_pin_hash || !account.temporary_pin_expires_at || new Date(account.temporary_pin_expires_at) <= now() || !(await verifyPin(parsed.data.temporaryPin,account.temporary_pin_hash))) {
          throw new AccountError(401,'UNAUTHORIZED','Temporary PIN is invalid or expired.');
        }
      } else if (account.must_change_pin || !(await verifyPin(parsed.data.currentPin, account.pin_hash))) {
        throw new AccountError(401, 'UNAUTHORIZED', 'Current PIN is incorrect.');
      }
      await client.query(`UPDATE users SET pin_hash=$2,temporary_pin_hash=NULL,temporary_pin_expires_at=NULL,temporary_pin_used_at=NULL,must_change_pin=false,
        token_version=token_version+1,updated_at=$3 WHERE id=$1`, [user.id, await hashPin(parsed.data.newPin), now()]);
      await client.query('DELETE FROM auth_sessions WHERE user_id=$1', [user.id]);
      await client.query("INSERT INTO audit_log(actor_user_id,actor_role,action,target_type,target_id,school_id) VALUES($1,'student','account.pin_change','user',$1,$2)", [user.id, user.school_id]);
      await client.query('COMMIT');
      return { ok: true };
    } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  }

  async function progress(user, input) {
    const parsed = z.object({ level: z.string().trim().min(1).max(80), classId: idSchema }).strict().safeParse(input);
    if (!parsed.success) throw new AccountError(400, 'VALIDATION_FAILED', 'Academic profile details are invalid.', { fields: parsed.error.issues.map((i) => i.path.join('.')) });
    const { level, classId } = parsed.data;
    const schoolSettings = await settingsFor(user.school_id);
    const rollover = schoolSettings.academicYearRolloverDate;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rollover ?? '') || now() < new Date(`${rollover}T00:00:00.000Z`)) {
      throw new AccountError(403, 'FORBIDDEN', 'Academic progression is unavailable before the school rollover date.');
    }
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const allowed = await client.query(`SELECT next.level FROM school_levels current JOIN school_levels next ON next.school_id=current.school_id AND next.sort_order=current.sort_order+1
        JOIN classes c ON c.school_id=next.school_id AND c.department_id=$2 AND c.level=next.level
        WHERE current.school_id=$1 AND current.level=$3 AND next.level=$4 AND c.id=$5`, [user.school_id,user.department_id,user.level,level,classId]);
      if (!allowed.rows.length) throw new AccountError(400, 'VALIDATION_FAILED', 'Only a configured next level in the same department is allowed.', { fields: ['level', 'classId'] });
      const changed = await client.query('UPDATE users SET level=$2,class_id=$3,updated_at=$4 WHERE id=$1 RETURNING *', [user.id,level,classId,now()]);
      await client.query('UPDATE coordinator_appointments SET revoked_at=$2 WHERE user_id=$1 AND revoked_at IS NULL AND class_id<>$3', [user.id,now(),classId]);
      await client.query('INSERT INTO audit_log(actor_user_id,actor_role,action,target_type,target_id,school_id) VALUES($1,\'student\',\'account.academic_progress\',\'user\',$1,$2)', [user.id,user.school_id]);
      await client.query('COMMIT');
      return { user: safeUser(changed.rows[0]), schoolSettings, roleGrant: null };
    } catch(error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  }

  async function requestDeletion(user, input) {
    const parsed = z.object({ acknowledgeQueuedCheckinsLoss: z.boolean() }).strict().safeParse(input);
    if (!parsed.success) throw new AccountError(400,'VALIDATION_FAILED','Deletion request is invalid.',{ fields: parsed.error.issues.map((i)=>i.path.join('.')) });
    const result = await db.query("INSERT INTO account_deletion_requests(user_id,school_id,source,acknowledge_queued_checkins_loss,scheduled_for) VALUES($1,$2,'app',$3,now()+interval '30 days') RETURNING id,scheduled_for", [user.id,user.school_id,parsed.data.acknowledgeQueuedCheckinsLoss]);
    return { requestId:result.rows[0].id,status:'pending',scheduledFor:result.rows[0].scheduled_for };
  }

  async function cancelDeletion(user, requestId) {
    const parsed = idSchema.safeParse(requestId); if (!parsed.success) throw new AccountError(400,'VALIDATION_FAILED','Request id is invalid.',{fields:['requestId']});
    const result = await db.query("UPDATE account_deletion_requests SET status='cancelled' WHERE id=$1 AND user_id=$2 AND status='pending' RETURNING id", [requestId,user.id]);
    if (!result.rows.length) throw new AccountError(404,'NOT_FOUND','Pending deletion request was not found.');
    return { requestId,status:'cancelled' };
  }

  async function publicDeletion(input) {
    const parsed = z.object({ matricule:z.string().trim().min(1).max(100),registeredPhone:z.string().trim().min(5).max(40),message:z.string().trim().max(1000).optional() }).strict().safeParse(input);
    if (!parsed.success) throw new AccountError(400,'VALIDATION_FAILED','Deletion request is invalid.',{fields:parsed.error.issues.map((i)=>i.path.join('.'))});
    const data=parsed.data;
    const user=await db.query('SELECT id,school_id FROM users WHERE upper(matricule)=upper($1) AND phone=$2 AND deleted_at IS NULL LIMIT 1',[data.matricule,data.registeredPhone]);
    const row=user.rows[0];
    const request=await db.query("INSERT INTO account_deletion_requests(user_id,school_id,matricule,registered_phone,message,source) VALUES($1,$2,$3,$4,$5,'web') RETURNING id",[row?.id??null,row?.school_id??null,data.matricule,data.registeredPhone,data.message??null]);
    return {requestId:request.rows[0].id,status:'received'};
  }

  async function reportNotMe(input) {
    const parsed=z.object({schoolId:idSchema,matricule:z.string().trim().min(1).max(100),name:z.string().trim().min(1).max(200),phone:z.string().trim().min(5).max(40),message:z.string().trim().min(1).max(1000)}).strict().safeParse(input);
    if(!parsed.success) throw new AccountError(400,'VALIDATION_FAILED','Report details are invalid.',{fields:parsed.error.issues.map((i)=>i.path.join('.'))});
    const data=parsed.data;
    const result=await db.query('INSERT INTO not_me_reports(school_id,matricule,name,phone,message) SELECT id,$2,$3,$4,$5 FROM schools WHERE id=$1 AND is_active=true RETURNING id',[data.schoolId,data.matricule,data.name,data.phone,data.message]);
    if(!result.rows.length) throw new AccountError(400,'VALIDATION_FAILED','Report details are invalid.',{fields:['schoolId']});
    return {reportId:result.rows[0].id};
  }

  async function savePhoto(user, buffer) {
    if (!storage?.put) throw new AccountError(503,'INTERNAL','Photo storage is not configured.');
    if (!Buffer.isBuffer(buffer) || buffer.length > 100 * 1024 || buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) throw new AccountError(400,'VALIDATION_FAILED','Photo must be a small JPEG.',{fields:['photo']});
    const key = await storage.put(`${user.id}/${randomBytes(16).toString('hex')}.jpg`,buffer,'image/jpeg');
    await db.query('UPDATE users SET photo_key=$2,updated_at=$3 WHERE id=$1',[user.id,key,now()]);
    return {hasPhoto:true};
  }

  async function getPhoto(user) {
    if (!storage?.get || !user.photo_key) throw new AccountError(404,'NOT_FOUND','Photo was not found.');
    return storage.get(user.photo_key);
  }

  async function getUserPhoto(userId) {
    if (!storage?.get) throw new AccountError(503,'INTERNAL','Photo storage is not configured.');
    const result=await db.query('SELECT photo_key FROM users WHERE id=$1 AND deleted_at IS NULL',[userId]);
    if(!result.rows[0]?.photo_key) throw new AccountError(404,'NOT_FOUND','Photo was not found.');
    return storage.get(result.rows[0].photo_key);
  }

  async function deleteUserPhotoKey(photoKey) {
    if (!storage?.delete) throw new AccountError(503,'INTERNAL','Photo storage deletion is not configured.');
    return storage.delete(photoKey);
  }

  return { listSchools, registrationOptions, register, login, authenticate, refresh, logout, setPin, progress, requestDeletion, cancelDeletion, publicDeletion, reportNotMe, savePhoto, getPhoto, getUserPhoto, deleteUserPhotoKey, bundle, courses, setPhotoStorage: (adapter) => { storage = adapter; } };
}
