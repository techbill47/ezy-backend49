ALTER TABLE classes ADD CONSTRAINT classes_course_scope_unique
  UNIQUE (school_id,id,department_id,level);

CREATE TABLE courses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  class_id uuid NOT NULL,
  department_id uuid NOT NULL,
  level text NOT NULL,
  semester_id uuid NOT NULL,
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  code text NOT NULL CHECK (length(btrim(code)) > 0 AND code=upper(btrim(code))),
  signal_code text NOT NULL CHECK (signal_code ~ '^[0-9A-F]{14}$'),
  filter text NOT NULL CHECK (filter ~ '^[0-9A-F]{6}$' AND filter=left(signal_code,6)),
  credits numeric NOT NULL CHECK (credits > 0),
  lecturers text[] NOT NULL CHECK (cardinality(lecturers) > 0),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT courses_class_scope_fk FOREIGN KEY (school_id,class_id,department_id,level)
    REFERENCES classes(school_id,id,department_id,level) ON DELETE RESTRICT,
  CONSTRAINT courses_semester_fk FOREIGN KEY (school_id,semester_id)
    REFERENCES semesters(school_id,id) ON DELETE RESTRICT,
  CONSTRAINT courses_creator_fk FOREIGN KEY (created_by,school_id)
    REFERENCES users(id,school_id) ON DELETE RESTRICT,
  CONSTRAINT courses_official_code_scope_unique UNIQUE (school_id,department_id,level,semester_id,code),
  CONSTRAINT courses_school_filter_unique UNIQUE (school_id,filter)
);

CREATE INDEX courses_class_semester_idx ON courses(class_id,semester_id,name);
CREATE INDEX courses_department_semester_idx ON courses(department_id,semester_id,level,name);

CREATE TABLE course_enrollments (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id,course_id)
);
CREATE INDEX course_enrollments_course_idx ON course_enrollments(course_id,user_id);
