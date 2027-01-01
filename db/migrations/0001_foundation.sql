-- Accounts, sign-in, settings and the records the admin portal keeps about itself.

CREATE SCHEMA app;

-- People ---------------------------------------------------------------------

CREATE TABLE app.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  role text NOT NULL DEFAULT 'user',
  full_name text,
  job_role text,
  ods_code text,
  practice_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  registered_at timestamptz,
  last_signed_in_at timestamptz,
  sign_in_count integer NOT NULL DEFAULT 0,
  blocked_at timestamptz,
  preferences jsonb NOT NULL DEFAULT '{}',
  CONSTRAINT users_role_known CHECK (role IN ('owner', 'admin', 'user')),
  CONSTRAINT users_email_nhs_net CHECK (email = lower(email) AND email ~ '^[^@[:space:]]+@nhs\.net$'),
  CONSTRAINT users_owner_never_blocked CHECK (role <> 'owner' OR blocked_at IS NULL)
);
COMMENT ON TABLE app.users IS 'Everyone who has signed in, plus administrators added before their first sign-in.';
COMMENT ON COLUMN app.users.registered_at IS 'When the person completed registration; null until then.';
COMMENT ON COLUMN app.users.preferences IS 'Settings that follow the person between devices, such as saved practices.';

-- The owner is the only person who can give or remove administrator access, and
-- there can only be one.
CREATE UNIQUE INDEX users_single_owner ON app.users (role) WHERE role = 'owner';
CREATE INDEX users_admins ON app.users (role) WHERE role IN ('owner', 'admin');
INSERT INTO app.users (email, role) VALUES ('jason.gomez@nhs.net', 'owner');

-- Signing in -----------------------------------------------------------------

CREATE TABLE app.sign_in_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  code_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  failed_attempts smallint NOT NULL DEFAULT 0,
  used_at timestamptz
);
COMMENT ON COLUMN app.sign_in_codes.code_hash IS 'Keyed hash. The six digits themselves are never stored.';
CREATE INDEX sign_in_codes_by_email ON app.sign_in_codes (email, created_at DESC);

CREATE TABLE app.sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES app.users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  device text
);
COMMENT ON TABLE app.sessions IS 'One row per signed-in browser. Only a hash of the cookie is stored.';
CREATE INDEX sessions_by_user ON app.sessions (user_id);
CREATE INDEX sessions_by_expiry ON app.sessions (expires_at);

-- Shared counters for anything that must be limited: codes, sign-ups, AI calls.
CREATE TABLE app.rate_limits (
  key text PRIMARY KEY,
  count integer NOT NULL,
  resets_at timestamptz NOT NULL
);
CREATE INDEX rate_limits_by_expiry ON app.rate_limits (resets_at);

-- Running the service ----------------------------------------------------------

CREATE TABLE app.settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES app.users (id) ON DELETE SET NULL
);

CREATE TABLE app.audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  actor_id uuid REFERENCES app.users (id) ON DELETE SET NULL,
  actor_email text NOT NULL,
  action text NOT NULL,
  target text,
  detail jsonb NOT NULL DEFAULT '{}'
);
COMMENT ON TABLE app.audit_log IS 'Who changed what in the admin portal. actor_email is "system" for scheduled work.';
CREATE INDEX audit_log_recent ON app.audit_log (at DESC);

CREATE TABLE app.health_checks (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  checked_at timestamptz NOT NULL DEFAULT now(),
  trigger text NOT NULL,
  status text NOT NULL,
  results jsonb NOT NULL,
  storage_bytes bigint,
  compute_seconds bigint,
  transfer_bytes bigint,
  CONSTRAINT health_checks_status_known CHECK (status IN ('ok', 'warning', 'critical'))
);
CREATE INDEX health_checks_recent ON app.health_checks (checked_at DESC);

CREATE TABLE app.alerts (
  key text PRIMARY KEY,
  level text NOT NULL,
  message text NOT NULL,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  notified_level text,
  notified_at timestamptz,
  resolved_at timestamptz,
  CONSTRAINT alerts_level_known CHECK (level IN ('warning', 'critical'))
);
COMMENT ON TABLE app.alerts IS 'One row per risk, so administrators are emailed when it starts or worsens, not every day.';
