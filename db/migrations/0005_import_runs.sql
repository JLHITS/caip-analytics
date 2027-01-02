-- A run for each month, so a corrected file for an older month can be brought in
-- while the next month is still arriving, and a count of how often a file was tried.
DROP INDEX national.import_runs_one_open;
CREATE UNIQUE INDEX import_runs_one_open_per_month ON national.import_runs (month)
  WHERE status IN ('fetching', 'ready');

ALTER TABLE national.import_files ADD COLUMN attempts smallint NOT NULL DEFAULT 0;
