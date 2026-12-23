CREATE TABLE admin_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  password_hash text NOT NULL,
  failed_password_attempts integer NOT NULL DEFAULT 0 CHECK (failed_password_attempts >= 0),
  locked_until timestamptz,
  token_version integer NOT NULL DEFAULT 1 CHECK (token_version > 0),
  is_privacy_officer boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX admin_accounts_email_lower_unique ON admin_accounts(lower(email));

CREATE TABLE admin_sessions (
  token_hash bytea PRIMARY KEY,
  admin_id uuid NOT NULL REFERENCES admin_accounts(id) ON DELETE CASCADE,
  token_version integer NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_sessions_admin_idx ON admin_sessions(admin_id);

ALTER TABLE coordinator_appointments ADD COLUMN coordinator_slot smallint;
WITH ordered AS (
  SELECT id, row_number() OVER (PARTITION BY school_id,class_id ORDER BY (revoked_at IS NULL) DESC,valid_from,created_at,id) AS slot_number
  FROM coordinator_appointments WHERE kind='permanent'
)
UPDATE coordinator_appointments a SET coordinator_slot=CASE WHEN ordered.slot_number=2 THEN 2 ELSE 1 END
FROM ordered WHERE ordered.id=a.id;
ALTER TABLE coordinator_appointments ADD CONSTRAINT coordinator_appointment_slot_check
  CHECK ((kind = 'permanent' AND coordinator_slot IS NOT NULL AND coordinator_slot IN (1, 2)) OR (kind = 'backup' AND coordinator_slot IS NULL));
CREATE UNIQUE INDEX coordinator_permanent_slot_active_unique
  ON coordinator_appointments(school_id, class_id, coordinator_slot)
  WHERE kind = 'permanent' AND revoked_at IS NULL;
CREATE UNIQUE INDEX coordinator_permanent_user_active_unique
  ON coordinator_appointments(user_id, school_id, class_id)
  WHERE kind = 'permanent' AND revoked_at IS NULL;

ALTER TABLE users ADD COLUMN temporary_pin_hash text;
ALTER TABLE users ADD COLUMN temporary_pin_expires_at timestamptz;
ALTER TABLE users ADD COLUMN temporary_pin_used_at timestamptz;
ALTER TABLE users ADD COLUMN must_change_pin boolean NOT NULL DEFAULT false;
ALTER TABLE users ALTER COLUMN name DROP NOT NULL;
ALTER TABLE users ALTER COLUMN phone DROP NOT NULL;
ALTER TABLE users ALTER COLUMN matricule DROP NOT NULL;
ALTER TABLE users ALTER COLUMN department_id DROP NOT NULL;
ALTER TABLE users ALTER COLUMN level DROP NOT NULL;
ALTER TABLE users ALTER COLUMN pin_hash DROP NOT NULL;
ALTER TABLE account_deletion_requests ADD COLUMN due_at timestamptz NOT NULL DEFAULT (now() + interval '30 days');
ALTER TABLE account_deletion_requests ADD COLUMN identity_verified_at timestamptz;
ALTER TABLE account_deletion_requests ADD COLUMN verified_by uuid;
ALTER TABLE account_deletion_requests ADD COLUMN user_notified boolean NOT NULL DEFAULT false;
ALTER TABLE account_deletion_requests ADD COLUMN notification_prohibited_by_law boolean NOT NULL DEFAULT false;
ALTER TABLE account_deletion_requests ADD COLUMN handled_by uuid;
ALTER TABLE account_deletion_requests ADD COLUMN completed_at timestamptz;
ALTER TABLE account_deletion_requests ADD COLUMN resolution_note text;
ALTER TABLE account_deletion_requests ADD COLUMN retention_expires_at timestamptz NOT NULL DEFAULT (now() + interval '3 years');
ALTER TABLE not_me_reports ADD COLUMN resolved_by uuid;
ALTER TABLE not_me_reports ADD COLUMN resolved_at timestamptz;
ALTER TABLE not_me_reports ADD COLUMN resolution_note text;
ALTER TABLE not_me_reports ADD COLUMN retention_expires_at timestamptz NOT NULL DEFAULT (now() + interval '12 months');
ALTER TABLE not_me_reports ALTER COLUMN matricule DROP NOT NULL;
ALTER TABLE not_me_reports ALTER COLUMN name DROP NOT NULL;
ALTER TABLE not_me_reports ALTER COLUMN phone DROP NOT NULL;
ALTER TABLE not_me_reports ALTER COLUMN message DROP NOT NULL;

ALTER TABLE audit_log ADD COLUMN retention_expires_at timestamptz;
UPDATE audit_log SET retention_expires_at=occurred_at + interval '12 months' WHERE retention_expires_at IS NULL;
ALTER TABLE audit_log ALTER COLUMN retention_expires_at SET DEFAULT (now() + interval '12 months');
CREATE INDEX audit_log_retention_idx ON audit_log(retention_expires_at);

CREATE TABLE account_legal_holds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reason text NOT NULL CHECK (length(btrim(reason)) > 0),
  authority text NOT NULL CHECK (length(btrim(authority)) > 0),
  covered_data jsonb NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  review_at timestamptz NOT NULL,
  created_by uuid NOT NULL REFERENCES admin_accounts(id) ON DELETE RESTRICT,
  released_at timestamptz,
  released_by uuid REFERENCES admin_accounts(id) ON DELETE RESTRICT,
  CHECK (jsonb_typeof(covered_data) = 'array'),
  CHECK (review_at > started_at AND review_at <= started_at + interval '90 days')
);
CREATE INDEX account_legal_holds_user_active_idx ON account_legal_holds(user_id,review_at) WHERE released_at IS NULL;

CREATE TABLE account_legal_hold_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hold_id uuid NOT NULL REFERENCES account_legal_holds(id) ON DELETE CASCADE,
  category text NOT NULL,
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  captured_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (hold_id,category)
);
