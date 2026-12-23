import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { AccountError } from './accounts.js';

const uuid = z.string().uuid();
const courseName = z.string().trim().min(1).max(200);
const officialCode = z.string().trim().min(1).max(100).transform((value) => value.toUpperCase());
const credits = z.number().finite().positive();
const lecturers = z.array(z.string().trim().min(1).max(200)).min(1).max(20);

function publicCourse(row) {
  return {
    id: row.id,
    classId: row.class_id,
    semesterId: row.semester_id,
    name: row.name,
    code: row.code,
    credits: Number(row.credits),
    lecturers: row.lecturers,
    filter: row.filter,
    createdBy: row.created_by,
  };
}

export function createCourseService({ db, now = () => new Date(), makeSignalCode = () => randomBytes(7).toString('hex').toUpperCase() }) {
  async function currentSemester(schoolId, client = db) {
    const result = await client.query(`SELECT id,start_date,end_date FROM semesters
      WHERE school_id=$1 AND start_date<=$2::date AND end_date>=$2::date
      ORDER BY start_date DESC LIMIT 2`, [schoolId, now()]);
    if (result.rows.length > 1) throw new AccountError(409,'SEMESTER_AMBIGUOUS','More than one configured semester matches this date.');
    return result.rows[0] ?? null;
  }

  async function currentAppointment(userId, classId, semesterId = null, client = db) {
    if (!classId) return [];
    const result = await client.query(`SELECT a.id,a.school_id,a.class_id,a.semester_id,c.department_id,c.level
      FROM coordinator_appointments a
      JOIN semesters s ON s.id=a.semester_id AND s.school_id=a.school_id
      JOIN classes c ON c.id=a.class_id AND c.school_id=a.school_id
      WHERE a.user_id=$1 AND a.class_id=$2 AND a.kind='permanent' AND a.revoked_at IS NULL
        AND a.valid_from<=$3 AND COALESCE(a.valid_until,(s.end_date+14)::timestamp AT TIME ZONE 'UTC') >= $3
        AND (s.end_date+14)::timestamp AT TIME ZONE 'UTC' >= $3
        AND ($4::uuid IS NULL OR a.semester_id=$4)
      ORDER BY a.valid_from DESC`, [userId,classId,now(),semesterId]);
    return result.rows;
  }

  async function requireCourseCoordinator(user, course, client = db) {
    const appointments = await currentAppointment(user.id,course.class_id,course.semester_id,client);
    if (appointments.length !== 1) throw new AccountError(403,'FORBIDDEN','An active coordinator appointment for this class and semester is required.');
    return appointments[0];
  }

  async function courseContext(courseId, client = db) {
    const parsed = uuid.safeParse(courseId);
    if (!parsed.success) throw new AccountError(400,'VALIDATION_FAILED','Course id is invalid.',{fields:['courseId']});
    const result = await client.query('SELECT * FROM courses WHERE id=$1',[courseId]);
    if (!result.rows.length) throw new AccountError(404,'NOT_FOUND','Course was not found.');
    return result.rows[0];
  }

  async function bundle(user, client = db) {
    if (!user.class_id && !user.department_id) return { courses:[],filters:[],enrolledCourseIds:[] };
    const semester = await currentSemester(user.school_id,client);
    if (!semester) return { courses:[],filters:[],enrolledCourseIds:[] };
    const settingsResult = await client.query('SELECT settings FROM school_settings WHERE school_id=$1',[user.school_id]);
    const carryoversEnabled = settingsResult.rows[0]?.settings?.carryoverCourses === true;
    const result = await client.query(`SELECT c.* FROM courses c
      LEFT JOIN course_enrollments e ON e.course_id=c.id AND e.user_id=$4
      LEFT JOIN school_levels course_level ON course_level.school_id=c.school_id AND course_level.level=c.level
      LEFT JOIN school_levels user_level ON user_level.school_id=$1 AND user_level.level=$5
      WHERE c.school_id=$1 AND c.semester_id=$2 AND (c.class_id=$3 OR c.department_id=$7) AND (
        c.class_id=$3 OR ($6::boolean=true AND course_level.sort_order<user_level.sort_order AND e.user_id IS NOT NULL)
      ) ORDER BY course_level.sort_order,c.name,c.code`,
    [user.school_id,semester.id,user.class_id,user.id,user.level,carryoversEnabled,user.department_id]);
    const courses = result.rows.map(publicCourse);
    return { courses,filters:courses.map((course)=>course.filter),enrolledCourseIds:courses.map((course)=>course.id) };
  }

  async function listCourses(user) {
    if (!user.class_id) return [];
    const semester = await currentSemester(user.school_id);
    if (!semester) return [];
    const result = await db.query('SELECT * FROM courses WHERE class_id=$1 AND semester_id=$2 ORDER BY name,code',[user.class_id,semester.id]);
    return result.rows.map(publicCourse);
  }

  async function courseCatalog(user) {
    const settings = await db.query('SELECT settings FROM school_settings WHERE school_id=$1',[user.school_id]);
    if (settings.rows[0]?.settings?.carryoverCourses !== true) throw new AccountError(403,'FEATURE_OFF','Carryover courses are disabled for this school.');
    const semester = await currentSemester(user.school_id);
    if (!semester) return { courses:[] };
    const result = await db.query(`SELECT c.*,cl.name AS class_name,
        (c.class_id=$3) AS own_class,
        (c.class_id=$3 OR e.user_id IS NOT NULL) AS enrolled
      FROM courses c JOIN classes cl ON cl.id=c.class_id
      JOIN school_levels course_level ON course_level.school_id=c.school_id AND course_level.level=c.level
      JOIN school_levels user_level ON user_level.school_id=$1 AND user_level.level=$4
      LEFT JOIN course_enrollments e ON e.course_id=c.id AND e.user_id=$5
      WHERE c.school_id=$1 AND c.department_id=$2 AND c.semester_id=$6
        AND (c.class_id=$3 OR course_level.sort_order<user_level.sort_order)
      ORDER BY course_level.sort_order,c.name,c.code`,
    [user.school_id,user.department_id,user.class_id,user.level,user.id,semester.id]);
    return { courses:result.rows.map((row)=>({
      courseId:row.id,classId:row.class_id,semesterId:row.semester_id,className:row.class_name,
      level:row.level,name:row.name,code:row.code,credits:Number(row.credits),lecturers:row.lecturers,
      filter:row.filter,ownClass:row.own_class,enrolled:row.enrolled,
    })) };
  }

  async function enroll(user,input) {
    const parsed=z.object({courseId:uuid}).strict().safeParse(input);
    if(!parsed.success) throw new AccountError(400,'VALIDATION_FAILED','Course enrollment details are invalid.',{fields:parsed.error.issues.map((issue)=>issue.path.join('.'))});
    const settings=await db.query('SELECT settings FROM school_settings WHERE school_id=$1',[user.school_id]);
    if(settings.rows[0]?.settings?.carryoverCourses!==true) throw new AccountError(403,'FEATURE_OFF','Carryover courses are disabled for this school.');
    const semester=await currentSemester(user.school_id);
    if(!semester) throw new AccountError(409,'SEMESTER_UNAVAILABLE','No configured semester matches the current date.');
    const courseResult=await db.query(`SELECT c.id,c.class_id,c.department_id,c.semester_id,course_level.sort_order AS course_order,user_level.sort_order AS user_order
      FROM courses c JOIN school_levels course_level ON course_level.school_id=c.school_id AND course_level.level=c.level
      JOIN school_levels user_level ON user_level.school_id=$2 AND user_level.level=$3
      WHERE c.id=$1 AND c.school_id=$2`,[parsed.data.courseId,user.school_id,user.level]);
    const course=courseResult.rows[0];
    if(!course||course.department_id!==user.department_id) throw new AccountError(404,'NOT_FOUND','Carryover course was not found.');
    if(course.semester_id!==semester.id||course.class_id===user.class_id||course.course_order>=course.user_order) {
      throw new AccountError(403,'FORBIDDEN','Only a lower-level course in the current semester and department can be enrolled as a carryover.');
    }
    await db.query('INSERT INTO course_enrollments(user_id,course_id) VALUES($1,$2) ON CONFLICT(user_id,course_id) DO NOTHING',[user.id,course.id]);
    return { courseId:course.id,enrolled:true };
  }

  async function unenroll(user,courseId) {
    const parsed=uuid.safeParse(courseId);
    if(!parsed.success) throw new AccountError(400,'VALIDATION_FAILED','Course id is invalid.',{fields:['courseId']});
    const settings=await db.query('SELECT settings FROM school_settings WHERE school_id=$1',[user.school_id]);
    if(settings.rows[0]?.settings?.carryoverCourses!==true) throw new AccountError(403,'FEATURE_OFF','Carryover courses are disabled for this school.');
    const courseResult=await db.query(`SELECT c.id,c.class_id,c.department_id,course_level.sort_order AS course_order,user_level.sort_order AS user_order
      FROM courses c JOIN school_levels course_level ON course_level.school_id=c.school_id AND course_level.level=c.level
      JOIN school_levels user_level ON user_level.school_id=$2 AND user_level.level=$3
      WHERE c.id=$1 AND c.school_id=$2`,[courseId,user.school_id,user.level]);
    const course=courseResult.rows[0];
    if(!course||course.department_id!==user.department_id) throw new AccountError(404,'NOT_FOUND','Carryover course was not found.');
    if(course.class_id===user.class_id||course.course_order>=course.user_order) throw new AccountError(403,'FORBIDDEN','Courses in the current class cannot be removed as carryovers.');
    await db.query('DELETE FROM course_enrollments WHERE user_id=$1 AND course_id=$2',[user.id,course.id]);
    return { courseId:course.id,enrolled:false };
  }

  async function create(adminUser,input) {
    const parsed=z.object({name:courseName,code:officialCode,credits,lecturers}).strict().safeParse(input);
    if(!parsed.success) throw new AccountError(400,'VALIDATION_FAILED','Course details are invalid.',{fields:parsed.error.issues.map((issue)=>issue.path.join('.'))});
    if(!adminUser.class_id) throw new AccountError(403,'FORBIDDEN','An active coordinator appointment for a class and semester is required.');
    const client=await db.connect();
    try {
      await client.query('BEGIN');
      const appointments=await currentAppointment(adminUser.id,adminUser.class_id,null,client);
      if(appointments.length===0) throw new AccountError(403,'FORBIDDEN','An active coordinator appointment for this class and semester is required.');
      if(appointments.length>1) throw new AccountError(409,'SEMESTER_AMBIGUOUS','More than one active coordinator appointment matches this class and semester.');
      const appointment=appointments[0];
      const signalCode=makeSignalCode();
      if(!/^[0-9A-F]{14}$/.test(signalCode)) throw new AccountError(500,'INTERNAL','Could not generate a valid private course signal code.');
      const filter=signalCode.slice(0,6);
      const inserted=await client.query(`INSERT INTO courses(school_id,class_id,department_id,level,semester_id,name,code,signal_code,filter,credits,lecturers,created_by)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
      [appointment.school_id,appointment.class_id,appointment.department_id,appointment.level,appointment.semester_id,parsed.data.name,parsed.data.code,signalCode,filter,parsed.data.credits,parsed.data.lecturers,adminUser.id]);
      const course=inserted.rows[0];
      await client.query(`INSERT INTO audit_log(actor_user_id,actor_role,action,target_type,target_id,school_id,metadata)
        VALUES($1,'coordinator','course.create','course',$2,$3,$4::jsonb)`,[adminUser.id,course.id,course.school_id,JSON.stringify({classId:course.class_id,semesterId:course.semester_id})]);
      await client.query('COMMIT');
      return publicCourse(course);
    } catch(error) {
      await client.query('ROLLBACK');
      if(error.code==='23505'&&error.constraint==='courses_official_code_scope_unique') throw new AccountError(409,'COURSE_EXISTS','This official course code already exists for this school, department, level, and semester.');
      if(error.code==='23505'&&error.constraint==='courses_school_filter_unique') throw new AccountError(409,'COURSE_FILTER_COLLISION','The private course signal filter collides with another course in this school. Retry course creation.');
      throw error;
    } finally { client.release(); }
  }

  async function update(user,courseId,input) {
    const parsedId=uuid.safeParse(courseId);
    const parsed=z.object({name:courseName.optional(),credits:credits.optional(),lecturers:lecturers.optional()}).strict().refine((data)=>Object.keys(data).length>0).safeParse(input);
    if(!parsedId.success||!parsed.success) throw new AccountError(400,'VALIDATION_FAILED','Course update details are invalid.',{fields:!parsedId.success?['courseId']:parsed.error.issues.map((issue)=>issue.path.join('.'))});
    const client=await db.connect();
    try {
      await client.query('BEGIN');
      const course=await courseContext(courseId,client);
      await requireCourseCoordinator(user,course,client);
      const updated=await client.query(`UPDATE courses SET
        name=COALESCE($2,name),credits=COALESCE($3,credits),lecturers=COALESCE($4,lecturers),updated_at=$5
        WHERE id=$1 RETURNING *`,[courseId,parsed.data.name??null,parsed.data.credits??null,parsed.data.lecturers??null,now()]);
      await client.query(`INSERT INTO audit_log(actor_user_id,actor_role,action,target_type,target_id,school_id,metadata)
        VALUES($1,'coordinator','course.update','course',$2,$3,$4::jsonb)`,[user.id,courseId,course.school_id,JSON.stringify({fields:Object.keys(parsed.data)})]);
      await client.query('COMMIT');
      return publicCourse(updated.rows[0]);
    } catch(error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  }

  async function members(user,courseId) {
    const course=await courseContext(courseId);
    await requireCourseCoordinator(user,course);
    const settings=await db.query('SELECT settings FROM school_settings WHERE school_id=$1',[course.school_id]);
    const carryoversEnabled=settings.rows[0]?.settings?.carryoverCourses===true;
    const result=await db.query(`SELECT DISTINCT u.id,u.matricule,u.name,u.photo_key IS NOT NULL AS has_photo,lower(u.name) AS sort_name,
        EXISTS(SELECT 1 FROM coordinator_appointments a JOIN semesters s ON s.id=a.semester_id
          WHERE a.user_id=u.id AND a.kind='permanent' AND a.revoked_at IS NULL AND a.valid_from<=$3
            AND COALESCE(a.valid_until,(s.end_date+14)::timestamp AT TIME ZONE 'UTC') >= $3
            AND (s.end_date+14)::timestamp AT TIME ZONE 'UTC' >= $3) AS is_coordinator
      FROM users u
      JOIN school_levels student_level ON student_level.school_id=u.school_id AND student_level.level=u.level
      JOIN school_levels course_level ON course_level.school_id=$5 AND course_level.level=$6
      LEFT JOIN course_enrollments e ON e.user_id=u.id AND e.course_id=$1
      WHERE u.deleted_at IS NULL AND (u.class_id=$2 OR ($4::boolean=true AND e.course_id IS NOT NULL AND u.department_id=$7 AND student_level.sort_order>course_level.sort_order))
      ORDER BY sort_name,u.matricule`,[courseId,course.class_id,now(),carryoversEnabled,course.school_id,course.level,course.department_id]);
    return result.rows.map((row)=>({id:row.id,matricule:row.matricule,name:row.name,hasPhoto:row.has_photo,isCoordinator:row.is_coordinator}));
  }

  return { bundle,listCourses,courseCatalog,enroll,unenroll,create,update,members };
}
