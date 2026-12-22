import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { z } from 'zod';
import { env } from '../src/config/env.js';

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}, 'Expected a valid calendar date in YYYY-MM-DD format');

const configSchema = z.object({
  school: z.object({
    name: z.string().trim().min(1),
    shortName: z.string().trim().min(1),
    matriculePattern: z.string().trim().min(1),
    matriculeHint: z.string().optional(),
    matriculeExample: z.string().optional(),
  }).strict(),
  departments: z.array(z.object({
    name: z.string().trim().min(1),
    code: z.string().trim().min(1).optional(),
  }).strict()).min(1),
  levels: z.array(z.object({
    level: z.string().trim().min(1),
    sortOrder: z.number().int().positive(),
  }).strict()).min(1),
  classes: z.array(z.object({
    department: z.string().trim().min(1),
    level: z.string().trim().min(1),
    name: z.string().trim().min(1),
  }).strict()).min(1),
  semesters: z.array(z.object({
    name: z.string().trim().min(1),
    startDate: dateSchema,
    endDate: dateSchema,
  }).strict()).default([]),
  settings: z.object({
    backupCoordinators: z.boolean(),
    carryoverCourses: z.boolean(),
    secondCoordinator: z.boolean(),
    lecturerAccounts: z.boolean(),
    whoCreatesCourses: z.enum(['coordinator', 'lecturer']),
    fee: z.object({
      enabled: z.boolean(),
      amount: z.literal(500),
      currency: z.literal('XAF'),
      payWithinDays: z.number().int().positive().nullable(),
    }).strict(),
    wallet: z.boolean(),
    noteHub: z.boolean(),
    hallBeacons: z.boolean(),
    riskAlert: z.object({ percent: z.number().min(0).max(100), minSessions: z.number().int().positive() }).strict(),
    syncWindowDays: z.literal(14),
    academicYearRolloverDate: dateSchema.nullable().optional(),
  }).strict().refine((settings) => !settings.fee.enabled || settings.fee.payWithinDays !== null, {
    message: 'fee.payWithinDays is required when fees are enabled',
    path: ['fee', 'payWithinDays'],
  }),
}).strict().superRefine((config, context) => {
  const departmentNames = new Set(config.departments.map(({ name }) => name));
  const levels = new Set(config.levels.map(({ level }) => level));
  for (const [index, item] of config.classes.entries()) {
    if (!departmentNames.has(item.department)) {
      context.addIssue({ code: 'custom', path: ['classes', index, 'department'], message: 'Department does not exist in departments' });
    }
    if (!levels.has(item.level)) {
      context.addIssue({ code: 'custom', path: ['classes', index, 'level'], message: 'Level does not exist in levels' });
    }
  }
  for (const [index, semester] of config.semesters.entries()) {
    if (semester.endDate < semester.startDate) {
      context.addIssue({ code: 'custom', path: ['semesters', index, 'endDate'], message: 'endDate must not precede startDate' });
    }
  }
});

export function validateSchoolConfig(input) {
  return configSchema.parse(input);
}

export async function provisionSchool(client, input) {
  const config = validateSchoolConfig(input);
  await client.query('BEGIN');
  try {
    const schoolResult = await client.query(
      `INSERT INTO schools (name, short_name, matricule_pattern, matricule_hint, matricule_example)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [config.school.name, config.school.shortName, config.school.matriculePattern,
        config.school.matriculeHint ?? null, config.school.matriculeExample ?? null],
    );
    const schoolId = schoolResult.rows[0].id;
    const departments = new Map();
    for (const department of config.departments) {
      const result = await client.query(
        'INSERT INTO departments (school_id, name, code) VALUES ($1, $2, $3) RETURNING id',
        [schoolId, department.name, department.code ?? null],
      );
      departments.set(department.name, result.rows[0].id);
    }
    for (const level of config.levels) {
      await client.query(
        'INSERT INTO school_levels (school_id, level, sort_order) VALUES ($1, $2, $3)',
        [schoolId, level.level, level.sortOrder],
      );
    }
    for (const item of config.classes) {
      await client.query(
        'INSERT INTO classes (school_id, department_id, level, name) VALUES ($1, $2, $3, $4)',
        [schoolId, departments.get(item.department), item.level, item.name],
      );
    }
    for (const semester of config.semesters) {
      await client.query(
        'INSERT INTO semesters (school_id, name, start_date, end_date) VALUES ($1, $2, $3, $4)',
        [schoolId, semester.name, semester.startDate, semester.endDate],
      );
    }
    await client.query(
      'INSERT INTO school_settings (school_id, settings) VALUES ($1, $2::jsonb)',
      [schoolId, JSON.stringify(config.settings)],
    );
    await client.query('COMMIT');
    return schoolId;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

const configPath = process.argv[2];
if (configPath) {
  const { Pool } = pg;
  const pool = new Pool({ connectionString: env.DATABASE_URL });
  try {
    const config = JSON.parse(await readFile(configPath, 'utf8'));
    const client = await pool.connect();
    try {
      const schoolId = await provisionSchool(client, config);
      console.log(`Provisioned school ${schoolId}`);
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('School configuration failed:', error.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
} else if (process.argv[1]?.endsWith('configure-school.js')) {
  console.error('Usage: node scripts/configure-school.js <path-to-school-config.json>');
  process.exitCode = 1;
}
