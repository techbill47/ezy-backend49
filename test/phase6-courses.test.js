import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('Phase 6 migration creates semester-scoped courses and carryover enrollments without operational seeds',async()=>{
  const migration=await readFile(new URL('../migrations/004_courses_enrollments.sql',import.meta.url),'utf8');
  assert.match(migration,/CREATE TABLE courses\b/);
  assert.match(migration,/CREATE TABLE course_enrollments\b/);
  assert.match(migration,/courses_official_code_scope_unique UNIQUE \(school_id,department_id,level,semester_id,code\)/);
  assert.match(migration,/courses_school_filter_unique UNIQUE \(school_id,filter\)/);
  assert.match(migration,/courses_semester_fk/);
  assert.doesNotMatch(migration,/INSERT INTO (schools|departments|classes|semesters|courses|course_enrollments)\b/i);
});
