CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE RESTRICT,
  department_id uuid NOT NULL,
  level text NOT NULL,
  class_id uuid,
  matricule text NOT NULL,
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  phone text NOT NULL CHECK (length(btrim(phone)) > 0),
  pin_hash text NOT NULL,
  consent_accepted_at timestamptz NOT NULL,
  photo_key text,
  token_version integer NOT NULL DEFAULT 1 CHECK (token_version > 0),
  failed_pin_attempts integer NOT NULL DEFAULT 0 CHECK (failed_pin_attempts >= 0),
  lockout_count integer NOT NULL DEFAULT 0 CHECK (lockout_count >= 0),
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  FOREIGN KEY (school_id, department_id) REFERENCES departments(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, level) REFERENCES school_levels(school_id, level) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, class_id) REFERENCES classes(school_id, id) ON DELETE RESTRICT,
  UNIQUE (school_id, matricule),
  UNIQUE (id, school_id)
);

CREATE INDEX users_school_name_idx ON users (school_id, lower(name)) WHERE deleted_at IS NULL;

CREATE TABLE auth_devices (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  device_id text NOT NULL CHECK (device_id ~ '^[A-Fa-f0-9]{32}$'),
  bound_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE auth_sessions (
  token_hash bytea PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_version integer NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_sessions_user_idx ON auth_sessions(user_id);

CREATE TABLE auth_rate_limits (
  ip_hash bytea NOT NULL,
  action text NOT NULL,
  window_started_at timestamptz NOT NULL,
  hit_count integer NOT NULL CHECK (hit_count > 0),
  PRIMARY KEY (ip_hash, action)
);
CREATE INDEX auth_rate_limits_expiry_idx ON auth_rate_limits(window_started_at);

CREATE TABLE coordinator_appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  school_id uuid NOT NULL,
  class_id uuid NOT NULL,
  semester_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('permanent', 'backup')),
  valid_from timestamptz NOT NULL,
  valid_until timestamptz,
  appointed_by uuid,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (user_id, school_id) REFERENCES users(id, school_id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, class_id) REFERENCES classes(school_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (school_id, semester_id) REFERENCES semesters(school_id, id) ON DELETE RESTRICT,
  CHECK (valid_until IS NULL OR valid_until >= valid_from)
);
CREATE INDEX coordinator_appointments_user_idx ON coordinator_appointments(user_id, class_id, valid_from, valid_until);

CREATE TABLE account_deletion_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  school_id uuid REFERENCES schools(id) ON DELETE RESTRICT,
  matricule text,
  registered_phone text,
  message text,
  source text NOT NULL CHECK (source IN ('app', 'web')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'cancelled', 'completed')),
  acknowledge_queued_checkins_loss boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  scheduled_for timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX account_deletion_pending_idx ON account_deletion_requests(status, created_at);

CREATE TABLE not_me_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE RESTRICT,
  matricule text NOT NULL,
  name text NOT NULL,
  phone text NOT NULL,
  message text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'resolved', 'dismissed')),
  created_at timestamptz NOT NULL DEFAULT now()
);
