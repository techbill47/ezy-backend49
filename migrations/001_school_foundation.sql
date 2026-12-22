CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE schools (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  short_name text NOT NULL CHECK (length(btrim(short_name)) > 0),
  matricule_pattern text NOT NULL CHECK (length(btrim(matricule_pattern)) > 0),
  matricule_hint text,
  matricule_example text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (short_name)
);

CREATE TABLE departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  code text CHECK (code IS NULL OR length(btrim(code)) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, name),
  UNIQUE (school_id, code),
  UNIQUE (school_id, id)
);

CREATE TABLE school_levels (
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE RESTRICT,
  level text NOT NULL CHECK (length(btrim(level)) > 0),
  sort_order integer NOT NULL CHECK (sort_order > 0),
  PRIMARY KEY (school_id, level),
  UNIQUE (school_id, sort_order)
);

CREATE TABLE classes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  department_id uuid NOT NULL,
  level text NOT NULL,
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (school_id, department_id) REFERENCES departments(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, level) REFERENCES school_levels(school_id, level) ON DELETE RESTRICT,
  UNIQUE (department_id, level, name),
  UNIQUE (school_id, id)
);

CREATE TABLE semesters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  start_date date NOT NULL,
  end_date date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date),
  UNIQUE (school_id, name),
  UNIQUE (school_id, id)
);

CREATE TABLE school_settings (
  school_id uuid PRIMARY KEY REFERENCES schools(id) ON DELETE RESTRICT,
  settings jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (jsonb_typeof(settings) = 'object')
);

CREATE TABLE roles (
  id text PRIMARY KEY CHECK (length(btrim(id)) > 0),
  description text NOT NULL
);

CREATE TABLE actions (
  id text PRIMARY KEY CHECK (length(btrim(id)) > 0),
  description text NOT NULL
);

CREATE TABLE role_actions (
  role_id text NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  action_id text NOT NULL REFERENCES actions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, action_id)
);

INSERT INTO roles (id, description) VALUES
  ('student', 'A registered student account'),
  ('coordinator', 'A student with a valid class coordinator appointment'),
  ('hod', 'A read-only department viewer'),
  ('admin', 'A Tekcon administrator');

INSERT INTO actions (id, description) VALUES
  ('attendance.check_in', 'Submit or synchronize own attendance'),
  ('courses.create', 'Create courses for an authorized class'),
  ('sessions.start', 'Start an attendance session for an authorized class'),
  ('attendance.manual_add', 'Add a present mark to an authorized session'),
  ('reports.read_department', 'Read department reports'),
  ('schools.configure', 'Configure school structure and settings'),
  ('coordinators.manage', 'Appoint or revoke class coordinators'),
  ('audit.read', 'Read audit events');

INSERT INTO role_actions (role_id, action_id) VALUES
  ('student', 'attendance.check_in'),
  ('coordinator', 'attendance.check_in'),
  ('coordinator', 'courses.create'),
  ('coordinator', 'sessions.start'),
  ('coordinator', 'attendance.manual_add'),
  ('hod', 'reports.read_department'),
  ('admin', 'schools.configure'),
  ('admin', 'coordinators.manage'),
  ('admin', 'audit.read');

CREATE TABLE audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid,
  actor_role text REFERENCES roles(id) ON DELETE SET NULL,
  action text NOT NULL CHECK (length(btrim(action)) > 0),
  target_type text NOT NULL CHECK (length(btrim(target_type)) > 0),
  target_id uuid,
  school_id uuid REFERENCES schools(id) ON DELETE RESTRICT,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  request_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  CHECK (jsonb_typeof(metadata) = 'object')
);

CREATE INDEX audit_log_school_occurred_idx ON audit_log (school_id, occurred_at DESC);
CREATE INDEX audit_log_actor_occurred_idx ON audit_log (actor_user_id, occurred_at DESC);
