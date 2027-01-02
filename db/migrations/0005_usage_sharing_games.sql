-- How much CAIP is used, the dashboards people share, and the Surgery Runner scores.

-- Usage ------------------------------------------------------------------------

CREATE TABLE app.usage_totals (
  only_row boolean PRIMARY KEY DEFAULT true,
  look_ups bigint NOT NULL DEFAULT 0,
  analyses bigint NOT NULL DEFAULT 0,
  CONSTRAINT usage_totals_only_row CHECK (only_row)
);
COMMENT ON TABLE app.usage_totals IS 'The lifetime counters. They are higher than the number of events, because counting began before each use was recorded.';
INSERT INTO app.usage_totals DEFAULT VALUES;

CREATE TABLE app.practice_usage (
  ods_code text PRIMARY KEY,
  practice_name text,
  pcn_name text,
  icb_name text,
  look_ups integer NOT NULL,
  last_used_at timestamptz,
  CONSTRAINT practice_usage_not_negative CHECK (look_ups >= 0),
  CONSTRAINT practice_usage_names_not_blank CHECK (practice_name <> '' AND pcn_name <> '' AND icb_name <> '')
);
COMMENT ON TABLE app.practice_usage IS 'Every practice and PCN that has been looked up, as it was last named, with its lifetime counter.';

CREATE TABLE app.usage_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  kind text NOT NULL,
  ods_code text,
  practice_name text,
  pcn_name text,
  icb_name text,
  month text,
  scope text,
  prompt_version text,
  source text,
  CONSTRAINT usage_events_kind_known CHECK (kind IN ('look_up', 'analysis')),
  CONSTRAINT usage_events_names_not_blank CHECK (ods_code <> '' AND practice_name <> '' AND pcn_name <> '' AND icb_name <> '')
);
COMMENT ON TABLE app.usage_events IS 'One row for each practice looked up in the national dashboards and each AI analysis written, with the names used at the time. Kept for good: the admin dashboard charts them all.';
COMMENT ON COLUMN app.usage_events.month IS 'The month analysed. Look-ups leave this and the columns after it empty.';
COMMENT ON COLUMN app.usage_events.source IS '"scheduled" for the monthly runs; empty when a person asked for the analysis.';

CREATE TABLE app.tool_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  tool text NOT NULL,
  action text NOT NULL,
  surface text,
  source text,
  system text
);
COMMENT ON TABLE app.tool_events IS 'What people do in the local tools. No practice or network is recorded.';

-- Sharing ------------------------------------------------------------------------

CREATE TABLE app.shared_dashboards (
  id text PRIMARY KEY,
  type text NOT NULL,
  content bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  views integer NOT NULL DEFAULT 0,
  last_viewed_at timestamptz,
  CONSTRAINT shared_dashboards_type_known CHECK (type IN ('demand-capacity', 'triage-slots')),
  CONSTRAINT shared_dashboards_size CHECK (octet_length(content) <= 900 * 1024)
);
COMMENT ON COLUMN app.shared_dashboards.id IS 'The end of the link, /shared/…, and the only key to what is in it. Never list these.';
COMMENT ON COLUMN app.shared_dashboards.content IS 'The dashboard as JSON, compressed with Brotli.';
-- Already compressed, so Postgres need not try.
ALTER TABLE app.shared_dashboards ALTER COLUMN content SET STORAGE EXTERNAL;

CREATE TABLE app.comparison_sets (
  id text PRIMARY KEY,
  name text NOT NULL,
  share_ids text[] NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  views integer NOT NULL DEFAULT 0,
  last_viewed_at timestamptz
);
COMMENT ON TABLE app.comparison_sets IS 'Shared dashboards put side by side at /compare/…';
COMMENT ON COLUMN app.comparison_sets.share_ids IS 'Dashboards in app.shared_dashboards. Some may have expired since.';

-- Surgery Runner -----------------------------------------------------------------
-- The classic game and the 3D one are kept apart: their scores do not compare.
-- Plays are anonymous. A name is only ever one a player typed for the board.

CREATE TABLE app.surgery_runner_scores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  name text NOT NULL,
  score bigint NOT NULL,
  days integer NOT NULL,
  CONSTRAINT surgery_runner_scores_name_length CHECK (char_length(name) BETWEEN 1 AND 10),
  CONSTRAINT surgery_runner_scores_possible CHECK (score >= 0 AND days >= 0)
);

CREATE TABLE app.surgery_runner_plays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  score bigint NOT NULL,
  days integer NOT NULL,
  patients integer,
  hit_by text,
  max_combo integer NOT NULL DEFAULT 0,
  power_hours integer NOT NULL DEFAULT 0,
  CONSTRAINT surgery_runner_plays_possible CHECK (score >= 0 AND days >= 0 AND max_combo >= 0 AND power_hours >= 0),
  CONSTRAINT surgery_runner_plays_hit_by_length CHECK (char_length(hit_by) <= 24)
);
COMMENT ON COLUMN app.surgery_runner_plays.patients IS 'Logged by early versions only. Since then the score has stood in for it.';

CREATE TABLE app.surgery_runner_3d_scores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  name text NOT NULL,
  score integer NOT NULL,
  levels smallint NOT NULL,
  CONSTRAINT surgery_runner_3d_scores_name_length CHECK (char_length(name) BETWEEN 1 AND 10),
  CONSTRAINT surgery_runner_3d_scores_possible CHECK (score BETWEEN 0 AND 3750000 AND levels BETWEEN 0 AND 15)
);

CREATE TABLE app.surgery_runner_3d_plays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  level text NOT NULL,
  outcome text NOT NULL,
  score integer NOT NULL,
  seconds integer NOT NULL,
  cards smallint NOT NULL,
  deaths smallint NOT NULL,
  lost_to text NOT NULL,
  new_visit boolean NOT NULL,
  CONSTRAINT surgery_runner_3d_plays_level_length CHECK (char_length(level) <= 8),
  CONSTRAINT surgery_runner_3d_plays_outcome_known CHECK (outcome IN ('cleared', 'burnout', 'left')),
  CONSTRAINT surgery_runner_3d_plays_possible CHECK (
    score BETWEEN 0 AND 250000 AND seconds BETWEEN 0 AND 36000
    AND cards BETWEEN 0 AND 3 AND deaths BETWEEN 0 AND 999
  ),
  CONSTRAINT surgery_runner_3d_plays_lost_to_length CHECK (char_length(lost_to) <= 200)
);
COMMENT ON TABLE app.surgery_runner_3d_plays IS 'One row for each visit to a level.';
COMMENT ON COLUMN app.surgery_runner_3d_plays.level IS 'Such as 5-3, with H on the end in hard mode.';
COMMENT ON COLUMN app.surgery_runner_3d_plays.lost_to IS 'What each life was lost to, separated by commas.';
