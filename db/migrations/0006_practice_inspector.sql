-- The Practice Website Inspector: what an inspection needs while it runs, what is
-- kept of it, and how the tool is used. Recent reports and answers from the NHS
-- directory only save repeating work, so they are in the shared cache instead.

CREATE TABLE app.inspector_locks (
  key text PRIMARY KEY,
  owner text NOT NULL,
  expires_at timestamptz NOT NULL
);
COMMENT ON TABLE app.inspector_locks IS 'One row for each website being inspected right now, so that it is not read twice at once.';
COMMENT ON COLUMN app.inspector_locks.expires_at IS 'After this anyone may take the lock, in case an inspection stopped without releasing it.';

CREATE TABLE app.inspector_reports (
  id text PRIMARY KEY,
  inspected_at timestamptz NOT NULL,
  website text NOT NULL,
  ods_code text,
  practice_name text,
  validation_state text,
  overall_score numeric(5, 2),
  score_band text,
  rule_set_version text,
  pages_attempted smallint,
  pages_succeeded smallint,
  ratings jsonb NOT NULL
);
COMMENT ON TABLE app.inspector_reports IS 'The result of every complete inspection, for 30 days. The evidence behind it is not kept: inspecting the website again finds it.';
COMMENT ON COLUMN app.inspector_reports.validation_state IS 'How sure CAIP was whose website it is: verified, likely or self_declared.';
COMMENT ON COLUMN app.inspector_reports.ratings IS 'Each check and how it was rated, such as {"NHSE-01": "well"}.';

CREATE TABLE app.inspector_self_verifications (
  id text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  submitted_url text,
  website text,
  domain text,
  declared_practice_name text,
  declared_ods_code text,
  declared_role text,
  automated_state text,
  automated_reason text,
  ip_address text,
  user_agent text,
  rule_set_version text,
  outcome text NOT NULL,
  inspection_id text,
  overall_score numeric(5, 2)
);
COMMENT ON TABLE app.inspector_self_verifications IS 'Inspections that ran because someone said the website was their practice’s when NHS records could not confirm it. Kept for 180 days to look into misuse.';
COMMENT ON COLUMN app.inspector_self_verifications.ip_address IS 'The only place the inspector keeps an IP address. People are told before they confirm.';
COMMENT ON COLUMN app.inspector_self_verifications.outcome IS 'started, then the status of the report, or failed: and a code.';

CREATE TABLE app.inspector_events (
  id text PRIMARY KEY,
  type text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  visitor_id text NOT NULL,
  session_id text NOT NULL,
  inspection_id text,
  ods_code text,
  practice_name text,
  domain text,
  status text,
  overall_score numeric(5, 2),
  score_band text,
  rule_set_version text,
  cached boolean,
  pages_attempted smallint,
  pages_succeeded smallint,
  findings_count smallint,
  priority_actions_count smallint,
  source text,
  section text,
  scroll_depth smallint,
  duration_seconds integer,
  export_format text,
  error_code text
);
COMMENT ON TABLE app.inspector_events IS 'What visitors do in the inspector, for 400 days.';
COMMENT ON COLUMN app.inspector_events.visitor_id IS 'A random id the browser made up. It identifies nobody.';
COMMENT ON COLUMN app.inspector_events.cached IS 'True if the report was a recent one shown again.';
CREATE INDEX inspector_events_by_time ON app.inspector_events (created_at);

CREATE TABLE app.inspector_feedback (
  id text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  visitor_id text NOT NULL,
  session_id text NOT NULL,
  usefulness text NOT NULL,
  comment text,
  inspection_id text,
  ods_code text,
  practice_name text,
  domain text,
  status text,
  overall_score numeric(5, 2),
  score_band text,
  rule_set_version text,
  cached boolean,
  pages_attempted smallint,
  pages_succeeded smallint,
  findings_count smallint,
  priority_actions_count smallint,
  email_status text NOT NULL DEFAULT 'not_requested',
  email_error text,
  emailed_at timestamptz,
  CONSTRAINT inspector_feedback_usefulness_known CHECK (usefulness IN ('useful', 'not_useful')),
  CONSTRAINT inspector_feedback_email_status_known CHECK (email_status IN ('not_requested', 'sending', 'sent', 'failed'))
);
COMMENT ON TABLE app.inspector_feedback IS 'What visitors think of their report, for 730 days.';
COMMENT ON COLUMN app.inspector_feedback.email_status IS 'A comment is emailed to the owner once. Whoever changes this to sending is the one who sends it.';
