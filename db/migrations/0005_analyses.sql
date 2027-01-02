-- CAIP Analyses: the AI write-ups, the people who are emailed one every month,
-- and the monthly runs that write and send them.

-- Write-ups ------------------------------------------------------------------

CREATE TABLE app.analyses (
  ods_code text PRIMARY KEY,
  practice_name text NOT NULL,
  month date,
  analysis text NOT NULL,
  evidence jsonb NOT NULL DEFAULT '[]',
  prompt_version text,
  model text,
  source text NOT NULL,
  generated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT analyses_first_of_month CHECK (extract(day FROM month) = 1),
  CONSTRAINT analyses_source_known CHECK (source IN ('dashboard', 'scheduled'))
);
COMMENT ON TABLE app.analyses IS 'The analysis the page of each practice or PCN shows. One each: a new one replaces it.';
COMMENT ON COLUMN app.analyses.month IS 'The month of data it describes. Null only where that was never recorded.';
COMMENT ON COLUMN app.analyses.evidence IS 'The figures shown beside the findings: [{ key, value, percentile }]. Older analyses were saved without them; they are worked out when first needed.';
COMMENT ON COLUMN app.analyses.source IS 'dashboard: someone pressed Generate. scheduled: a monthly run wrote it.';

CREATE TABLE app.archived_analyses (
  ods_code text NOT NULL,
  month date NOT NULL,
  practice_name text NOT NULL,
  analysis text NOT NULL,
  evidence jsonb NOT NULL DEFAULT '[]',
  prompt_version text,
  model text,
  source text NOT NULL,
  generated_at timestamptz,
  archived_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ods_code, month),
  CONSTRAINT archived_analyses_first_of_month CHECK (extract(day FROM month) = 1),
  CONSTRAINT archived_analyses_source_known CHECK (source IN ('dashboard', 'scheduled'))
);
COMMENT ON TABLE app.archived_analyses IS 'Earlier months'' analyses, so that people can read last month''s and see what has changed.';

-- Monthly emails ---------------------------------------------------------------

CREATE TABLE app.analysis_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  ods_code text NOT NULL,
  practice_name text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  unsubscribe_token text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz,
  cancelled_at timestamptz,
  code_hash text,
  code_sent_at timestamptz NOT NULL DEFAULT now(),
  code_attempts smallint NOT NULL DEFAULT 0,
  CONSTRAINT analysis_subscriptions_one_each UNIQUE (email, ods_code),
  CONSTRAINT analysis_subscriptions_status_known CHECK (status IN ('pending', 'active', 'cancelled'))
);
COMMENT ON TABLE app.analysis_subscriptions IS 'One person following one practice or PCN. Everyone following a practice receives the same analysis.';
COMMENT ON COLUMN app.analysis_subscriptions.unsubscribe_token IS 'In the link at the foot of every email, including those already sent, so it never changes.';
COMMENT ON COLUMN app.analysis_subscriptions.code_hash IS 'Keyed hash of the code waiting to be entered. The six digits themselves are never stored.';
CREATE INDEX analysis_subscriptions_active ON app.analysis_subscriptions (ods_code) WHERE status = 'active';

-- Monthly runs -------------------------------------------------------------------

CREATE TABLE app.analysis_runs (
  id text PRIMARY KEY,
  month date NOT NULL,
  status text NOT NULL DEFAULT 'running',
  forced boolean NOT NULL DEFAULT false,
  started_at timestamptz NOT NULL DEFAULT now(),
  started_by uuid REFERENCES app.users (id) ON DELETE SET NULL,
  ended_at timestamptz,
  ended_by uuid REFERENCES app.users (id) ON DELETE SET NULL,
  popular_requested integer NOT NULL DEFAULT 0,
  archived_analyses integer NOT NULL DEFAULT 0,
  model text NOT NULL,
  reasoning_effort text NOT NULL,
  max_output_tokens integer NOT NULL,
  completion_window text NOT NULL,
  summary_emailed_at timestamptz,
  last_error text,
  CONSTRAINT analysis_runs_first_of_month CHECK (extract(day FROM month) = 1),
  CONSTRAINT analysis_runs_status_known CHECK (status IN ('running', 'completed', 'cancelled', 'superseded'))
);
COMMENT ON TABLE app.analysis_runs IS 'One row each time an administrator confirms a month of data. The newest is the current run.';
COMMENT ON COLUMN app.analysis_runs.forced IS 'Run again: every analysis is written afresh and every subscriber is emailed, even if they already had this month''s.';
COMMENT ON COLUMN app.analysis_runs.ended_by IS 'The administrator who cancelled or replaced it.';
COMMENT ON COLUMN app.analysis_runs.popular_requested IS 'How many of the most-viewed practices to prepare as well.';
COMMENT ON COLUMN app.analysis_runs.model IS 'The AI settings when the run started. Every analysis in it uses the same.';
CREATE UNIQUE INDEX analysis_runs_one_per_month ON app.analysis_runs (month) WHERE status IN ('running', 'completed');

CREATE TABLE app.analysis_jobs (
  run_id text NOT NULL REFERENCES app.analysis_runs (id) ON DELETE CASCADE,
  ods_code text NOT NULL,
  practice_name text NOT NULL,
  pcn_name text,
  icb_name text,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'queued',
  updated_at timestamptz NOT NULL DEFAULT now(),
  reused boolean NOT NULL DEFAULT false,
  submit_attempts smallint NOT NULL DEFAULT 0,
  failed_generations smallint NOT NULL DEFAULT 0,
  response_id text,
  submitted_at timestamptz,
  completed_at timestamptz,
  window_error text,
  evidence jsonb,
  usage jsonb,
  error text,
  PRIMARY KEY (run_id, ods_code),
  CONSTRAINT analysis_jobs_reason_known CHECK (reason IN ('scheduled', 'popular')),
  CONSTRAINT analysis_jobs_status_known CHECK (
    status IN ('queued', 'submitting', 'submitted', 'notifying', 'completed', 'failed', 'skipped', 'cancelled')
  )
);
COMMENT ON TABLE app.analysis_jobs IS 'One analysis to write in a run, however many people follow the practice.';
COMMENT ON COLUMN app.analysis_jobs.reason IS 'scheduled: people follow the practice. popular: prepared in advance because it is opened often.';
COMMENT ON COLUMN app.analysis_jobs.reused IS 'The practice had already generated this month''s analysis, so that one was sent.';
COMMENT ON COLUMN app.analysis_jobs.response_id IS 'OpenAI''s name for the analysis it is writing.';
COMMENT ON COLUMN app.analysis_jobs.completed_at IS 'When the analysis was ready, or the job ended without one.';
COMMENT ON COLUMN app.analysis_jobs.window_error IS 'Why OpenAI refused the cheaper completion window, if it did. The analysis was then written at full price.';
COMMENT ON COLUMN app.analysis_jobs.evidence IS 'The figures in the prompt, held here until the analysis is saved with them.';
COMMENT ON COLUMN app.analysis_jobs.usage IS 'Tokens used: { inputTokens, cachedInputTokens, outputTokens, reasoningTokens }.';

CREATE TABLE app.analysis_emails (
  subscription_id uuid NOT NULL REFERENCES app.analysis_subscriptions (id) ON DELETE CASCADE,
  edition text NOT NULL,
  run_id text REFERENCES app.analysis_runs (id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'sending',
  attempts smallint NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  error text,
  PRIMARY KEY (subscription_id, edition),
  CONSTRAINT analysis_emails_status_known CHECK (status IN ('sending', 'sent', 'failed'))
);
COMMENT ON TABLE app.analysis_emails IS 'Who has been emailed what. The row is written before the email is sent, so nobody can be sent the same edition twice.';
COMMENT ON COLUMN app.analysis_emails.edition IS 'The month, such as 2026-10, or the id of a run that an administrator chose to send again.';
COMMENT ON COLUMN app.analysis_emails.run_id IS 'Null if it was sent outside a run, to someone who signed up when that month''s analysis was already saved.';
