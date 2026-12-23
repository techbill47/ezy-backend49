import express from 'express';
import multer from 'multer';
import { createHash, createPrivateKey } from 'node:crypto';
import { pool } from './db/pool.js';
import { env } from './config/env.js';
import { AccountError, createAccountService } from './services/accounts.js';
import { createAdminService } from './services/admin.js';

export const app = express();

app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

const rolePrivateKey = env.ROLE_GRANT_PRIVATE_KEY
  ? createPrivateKey(env.ROLE_GRANT_PRIVATE_KEY.replaceAll('\\n', '\n'))
  : null;
const accounts = createAccountService({ db: pool, privateKey: rolePrivateKey, keyId: env.ROLE_GRANT_KEY_ID });
const admins = createAdminService({ db: pool, getUserPhoto: accounts.getUserPhoto, deleteUserPhotoKey: accounts.deleteUserPhotoKey, temporaryPinTtlMinutes: 30, deletionPolicyApproved: false, attendanceRetentionAvailable: false });
export const configurePhotoStorage = (adapter) => accounts.setPhotoStorage(adapter);
const photoUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024, files: 1 } });
function rateLimit(action, limit) {
  return async (request, response, next) => {
    try {
      const ipHash = createHash('sha256').update(request.ip).digest();
      const result = await pool.query(`WITH expired AS (
        DELETE FROM auth_rate_limits WHERE window_started_at <= now() - interval '15 minutes' RETURNING 1
      ) INSERT INTO auth_rate_limits(ip_hash,action,window_started_at,hit_count)
        VALUES($1,$2,now(),1)
        ON CONFLICT(ip_hash,action) DO UPDATE SET
          window_started_at=CASE WHEN auth_rate_limits.window_started_at <= now() - interval '15 minutes' THEN now() ELSE auth_rate_limits.window_started_at END,
          hit_count=CASE WHEN auth_rate_limits.window_started_at <= now() - interval '15 minutes' THEN 1 ELSE auth_rate_limits.hit_count + 1 END
        RETURNING hit_count`, [ipHash, action]);
      if (result.rows[0].hit_count > limit) return response.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Too many requests. Try again later.', details: {} } });
      return next();
    } catch (error) { return next(error); }
  };
}
const rateLimitLogin = rateLimit('student_login', 100);
const rateLimitAdminLogin = rateLimit('admin_login', 20);
const rateLimitPublicAction = rateLimit('public_account_request', 10);
function sendError(response, error) {
  if (error instanceof AccountError) return response.status(error.status).json({ error: { code: error.code, message: error.message, details: error.details } });
  if (error instanceof multer.MulterError) return response.status(400).json({ error: { code: 'VALIDATION_FAILED', message: 'Photo upload is invalid.', details: { fields: ['photo'] } } });
  console.error('Account request failed:', error.message);
  return response.status(500).json({ error: { code: 'INTERNAL', message: 'An unexpected error occurred.', details: {} } });
}
const endpoint = (handler) => async (request, response) => {
  try { const result = await handler(request); response.status(result.status ?? 200).json(result.body ?? result); }
  catch (error) { sendError(response, error); }
};
const authenticated = (handler) => endpoint(async (request) => {
  const token = request.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
  const user = await accounts.authenticate(token);
  const deviceId = request.get('x-device-id');
  if (!deviceId || deviceId !== user.device_id) throw new AccountError(401, 'UNAUTHORIZED', 'A valid device session is required.');
  if (user.must_change_pin && !['/api/v1/auth/set-pin','/api/v1/auth/logout'].includes(request.path)) {
    throw new AccountError(403, 'PIN_CHANGE_REQUIRED', 'Set a new account PIN before using this account.');
  }
  return handler(request, user);
});
const adminAuthenticated = (handler) => endpoint(async (request) => {
  const token = request.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
  const admin = await admins.authenticate(token);
  return handler(request, admin);
});

app.get('/api/v1/schools', endpoint(async () => accounts.listSchools()));
app.get('/api/v1/schools/:schoolId/registration-options', endpoint(async (request) => accounts.registrationOptions(request.params.schoolId)));
app.post('/api/v1/auth/register', endpoint(async (request) => ({ status: 201, body: await accounts.register(request.body) })));
app.post('/api/v1/auth/login', rateLimitLogin, endpoint(async (request) => accounts.login(request.body)));
app.post('/api/v1/auth/logout', authenticated(async (request, user) => { await accounts.logout(user); return { ok: true }; }));
app.get('/api/v1/me', authenticated(async (request, user) => ({ user: accountsUser(user), schoolSettings: (await accounts.bundle(user)).schoolSettings })));
app.post('/api/v1/me/refresh', authenticated(async (request, user) => accounts.refresh(user)));
app.post('/api/v1/auth/set-pin', authenticated(async (request, user) => accounts.setPin(user, request.body)));
app.post('/api/v1/me/academic-profile', authenticated(async (request, user) => accounts.progress(user, request.body)));
app.post('/api/v1/me/account-deletion', authenticated(async (request, user) => accounts.requestDeletion(user, request.body)));
app.delete('/api/v1/me/account-deletion/:requestId', authenticated(async (request, user) => accounts.cancelDeletion(user, request.params.requestId)));
app.post('/api/v1/account-deletion-requests', rateLimitPublicAction, endpoint(async (request) => ({ status: 202, body: await accounts.publicDeletion(request.body) })));
app.post('/api/v1/reports/not-me', rateLimitPublicAction, endpoint(async (request) => ({ status: 201, body: await accounts.reportNotMe(request.body) })));
app.post('/api/v1/me/photo', authenticated(async (request, user) => new Promise((resolve, reject) => {
  photoUpload.single('photo')(request, {}, async (error) => {
    if (error) return reject(error);
    try { resolve(await accounts.savePhoto(user, request.file?.buffer)); } catch (cause) { reject(cause); }
  });
})));
app.get('/api/v1/me/photo', async (request, response) => {
  try {
    const token = request.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
    const user = await accounts.authenticate(token);
    if (request.get('x-device-id') !== user.device_id) throw new AccountError(401, 'UNAUTHORIZED', 'A valid device session is required.');
    const photo = await accounts.getPhoto(user);
    response.type('image/jpeg').send(photo);
  } catch (error) { sendError(response, error); }
});

app.post('/api/v1/admin/login', rateLimitAdminLogin, endpoint(async (request) => admins.login(request.body)));
app.get('/api/v1/admin/students', adminAuthenticated(async (request, admin) => admins.searchStudents(admin, request.query)));
app.post('/api/v1/admin/appointments', adminAuthenticated(async (request, admin) => ({ status: 201, body: await admins.appoint(admin, request.body) })));
app.post('/api/v1/admin/appointments/:appointmentId/revoke', adminAuthenticated(async (request, admin) => admins.revokeAppointment(admin, request.params.appointmentId)));
app.get('/api/v1/admin/coordinators', adminAuthenticated(async (request, admin) => admins.listCoordinators(admin, request.query)));
app.post('/api/v1/admin/users/:userId/reset-pin', adminAuthenticated(async (request, admin) => admins.resetPin(admin, request.params.userId)));
app.get('/api/v1/admin/reports/not-me', adminAuthenticated(async (request, admin) => admins.listNotMeReports(admin, request.query.status)));
app.post('/api/v1/admin/reports/not-me/:reportId/resolve', adminAuthenticated(async (request, admin) => admins.resolveNotMeReport(admin, request.params.reportId, request.body)));
app.get('/api/v1/admin/account-deletion-requests', adminAuthenticated(async (request, admin) => admins.listDeletionRequests(admin, request.query.status)));
app.post('/api/v1/admin/account-deletion-requests/:requestId/complete', adminAuthenticated(async (request, admin) => admins.completeDeletionRequest(admin, request.params.requestId, request.body)));
app.post('/api/v1/admin/legal-holds', adminAuthenticated(async (request, admin) => ({status:201,body:await admins.createLegalHold(admin,request.body)})));
app.get('/api/v1/admin/legal-holds', adminAuthenticated(async (request, admin) => admins.listLegalHolds(admin, request.query)));
app.post('/api/v1/admin/legal-holds/:holdId/release', adminAuthenticated(async (request, admin) => admins.releaseLegalHold(admin, request.params.holdId)));
app.get('/api/v1/admin/legal-holds/:holdId/data', adminAuthenticated(async (request, admin) => admins.legalHoldData(admin, request.params.holdId)));
app.get('/api/v1/admin/audit-log', adminAuthenticated(async (request, admin) => admins.auditLog(admin, request.query)));
app.get('/api/v1/users/:userId/photo', async (request, response) => {
  try {
    const token = request.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
    const admin = await admins.authenticate(token);
    const photo = await admins.getPhoto(admin, request.params.userId);
    response.type('image/jpeg').send(photo);
  } catch (error) { sendError(response, error); }
});

app.get('/api/v1/courses', authenticated(async (request,user)=>accounts.courses.listCourses(user)));
app.get('/api/v1/me/course-catalog', authenticated(async (request,user)=>accounts.courses.courseCatalog(user)));
app.post('/api/v1/me/course-enrollments', authenticated(async (request,user)=>accounts.courses.enroll(user,request.body)));
app.delete('/api/v1/me/course-enrollments/:courseId', authenticated(async (request,user)=>accounts.courses.unenroll(user,request.params.courseId)));
app.post('/api/v1/courses', authenticated(async (request,user)=>({status:201,body:await accounts.courses.create(user,request.body)})));
app.patch('/api/v1/courses/:courseId', authenticated(async (request,user)=>accounts.courses.update(user,request.params.courseId,request.body)));
app.get('/api/v1/courses/:courseId/members', authenticated(async (request,user)=>accounts.courses.members(user,request.params.courseId)));

app.use((request, response) => {
  response.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: 'The requested resource was not found.',
      details: {},
    },
  });
});

// Small projection used by GET /me; avoid returning credential and lockout fields.
function accountsUser(row) {
  return { id: row.id, matricule: row.matricule, name: row.name, phone: row.phone, schoolId: row.school_id,
    departmentId: row.department_id, level: row.level, classId: row.class_id, hasPhoto: Boolean(row.photo_key),
    isCoordinator: false, mustChangePin: Boolean(row.must_change_pin), locale: 'en', enrolledCourseIds: [] };
}

app.use((error, request, response, next) => {
  if (response.headersSent) return next(error);

  if (error instanceof SyntaxError && 'body' in error) {
    return response.status(400).json({
      error: {
        code: 'VALIDATION_FAILED',
        message: 'Request body must contain valid JSON.',
        details: { fields: [] },
      },
    });
  }

  console.error('Unhandled request error:', error.message);
  return response.status(500).json({
    error: {
      code: 'INTERNAL',
      message: 'An unexpected error occurred.',
      details: {},
    },
  });
});
