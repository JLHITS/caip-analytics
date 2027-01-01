-- The national GP datasets: one typed table per dataset, the published files
-- built from them, and the record of what was fetched from where.

CREATE SCHEMA national;

-- Practice details repeat every month and rarely change, so each distinct set is
-- stored once and the monthly rows point at it.
CREATE TABLE national.practice_details (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  fingerprint uuid NOT NULL UNIQUE,
  ods_code text NOT NULL,
  name text NOT NULL,
  supplier text,
  pcn_code text NOT NULL,
  pcn_name text NOT NULL,
  sub_icb_code text,
  sub_icb_name text,
  icb_code text,
  icb_name text,
  region_code text,
  region_name text
);
COMMENT ON COLUMN national.practice_details.fingerprint IS 'Hash of every other column, so the same details are never stored twice.';
COMMENT ON COLUMN national.practice_details.supplier IS 'Clinical system supplier; only the appointments publication gives it.';
CREATE INDEX practice_details_by_ods_code ON national.practice_details (ods_code);

-- One row for each month of each dataset.
CREATE TABLE national.dataset_months (
  dataset text NOT NULL,
  month date NOT NULL,
  practices integer NOT NULL,
  national_totals json,
  source_file text NOT NULL,
  source_url text,
  source_sha256 text NOT NULL,
  source_bytes bigint NOT NULL,
  index_entry json,
  imported_at timestamptz NOT NULL DEFAULT now(),
  imported_by text NOT NULL,
  PRIMARY KEY (dataset, month),
  CONSTRAINT dataset_months_dataset_known CHECK (
    dataset IN ('appointments', 'telephony', 'online-consultations', 'workforce', 'population')
  ),
  CONSTRAINT dataset_months_first_of_month CHECK (extract(day FROM month) = 1)
);
COMMENT ON COLUMN national.dataset_months.national_totals IS 'The England figures as published. json, not jsonb, because field order is part of the published file.';
COMMENT ON COLUMN national.dataset_months.index_entry IS 'This month as it appears in the published index: its files, sizes and hashes.';
COMMENT ON TABLE national.dataset_months IS 'Every month held. The dashboards show those up to the latest month of the current release.';

-- Appointments in General Practice: counts from Tables 1, 2a, 2d, 2e, 3a, 4, 5, 6.
-- Percentages are worked out from the counts and are not stored. A practice missing
-- from one of the tables has nulls for that group of columns.
CREATE TABLE national.appointments (
  ods_code text NOT NULL,
  month date NOT NULL,
  position smallint NOT NULL,
  details_id integer NOT NULL REFERENCES national.practice_details (id),
  list_size integer NOT NULL,
  total_appointments integer NOT NULL,
  appointments_per_1000 double precision NOT NULL,
  category_general_acute integer,
  category_general_routine integer,
  category_planned_clinics integer,
  category_planned_procedure integer,
  category_unplanned_activity integer,
  category_walk_in integer,
  category_clinical_triage integer,
  category_home_visit integer,
  category_care_home_visit integer,
  category_group_consultation integer,
  category_medication_review integer,
  category_care_home_contact integer,
  category_care_home_assessment integer,
  category_social_prescribing integer,
  category_service_by_organisation integer,
  category_non_contractual integer,
  category_care_related_encounter integer,
  category_inconsistent_mapping integer,
  category_unmapped integer,
  wait_same_day integer,
  wait_1_day integer,
  wait_2_to_7_days integer,
  wait_8_to_14_days integer,
  wait_15_to_21_days integer,
  wait_22_to_28_days integer,
  wait_over_28_days integer,
  wait_unknown integer,
  mode_face_to_face integer,
  mode_home_visit integer,
  mode_telephone integer,
  mode_video integer,
  mode_unknown integer,
  staff_gp integer,
  staff_other integer,
  staff_unknown integer,
  status_attended integer,
  status_dna integer,
  status_unknown integer,
  urgent_same_day integer,
  urgent_1_day integer,
  urgent_2_to_7_days integer,
  urgent_8_to_14_days integer,
  urgent_15_to_21_days integer,
  urgent_22_to_28_days integer,
  urgent_over_28_days integer,
  urgent_unknown integer,
  urgent_published_same_day_pct double precision,
  urgent_published_within_7_days_pct double precision,
  urgent_published_within_14_days_pct double precision,
  non_urgent_same_day integer,
  non_urgent_1_day integer,
  non_urgent_2_to_7_days integer,
  non_urgent_8_to_14_days integer,
  non_urgent_15_to_21_days integer,
  non_urgent_22_to_28_days integer,
  non_urgent_over_28_days integer,
  non_urgent_unknown integer,
  non_urgent_published_same_day_pct double precision,
  non_urgent_published_within_7_days_pct double precision,
  non_urgent_published_within_14_days_pct double precision,
  PRIMARY KEY (ods_code, month)
);
COMMENT ON COLUMN national.appointments.position IS 'Order of practices in the published file.';
COMMENT ON COLUMN national.appointments.urgent_same_day IS 'Table 2d, published from June 2026; null before then.';
COMMENT ON COLUMN national.appointments.non_urgent_same_day IS 'Table 2e, published from June 2026; null before then.';
CREATE INDEX appointments_by_month ON national.appointments (month, position);

-- Cloud Based Telephony: Tables 3, 4 (4a), 4b and 5. Shares are fractions of 1,
-- exactly as published.
CREATE TABLE national.telephony (
  ods_code text NOT NULL,
  month date NOT NULL,
  position smallint NOT NULL,
  details_id integer NOT NULL REFERENCES national.practice_details (id),
  list_size integer,
  inbound_calls integer NOT NULL,
  answered integer NOT NULL,
  answered_share double precision NOT NULL,
  ended_during_ivr integer NOT NULL,
  ended_during_ivr_share double precision NOT NULL,
  callback_requested integer NOT NULL,
  callback_requested_share double precision NOT NULL,
  missed integer NOT NULL,
  missed_share double precision NOT NULL,
  callback_made integer NOT NULL,
  callback_made_share double precision NOT NULL,
  answer_wait_under_1_min integer,
  answer_wait_under_1_min_share double precision,
  answer_wait_1_to_2_min integer,
  answer_wait_1_to_2_min_share double precision,
  answer_wait_2_to_3_min integer,
  answer_wait_2_to_3_min_share double precision,
  answer_wait_over_3_min integer,
  answer_wait_over_3_min_share double precision,
  duration_under_1_min integer,
  duration_under_1_min_share double precision,
  duration_1_to_2_min integer,
  duration_1_to_2_min_share double precision,
  duration_2_to_5_min integer,
  duration_2_to_5_min_share double precision,
  duration_over_5_min integer,
  duration_over_5_min_share double precision,
  missed_wait_under_1_min integer,
  missed_wait_under_1_min_share double precision,
  missed_wait_1_to_2_min integer,
  missed_wait_1_to_2_min_share double precision,
  missed_wait_2_to_3_min integer,
  missed_wait_2_to_3_min_share double precision,
  missed_wait_over_3_min integer,
  missed_wait_over_3_min_share double precision,
  has_time_of_day boolean NOT NULL DEFAULT false,
  all_day_inbound integer,
  all_day_answered integer,
  all_day_within_2_min_share double precision,
  core_hours_inbound integer,
  core_hours_answered integer,
  core_hours_within_2_min_share double precision,
  morning_peak_inbound integer,
  morning_peak_answered integer,
  morning_peak_within_2_min_share double precision,
  PRIMARY KEY (ods_code, month)
);
COMMENT ON COLUMN national.telephony.list_size IS 'Registered patients that month, from Patients Registered at a GP Practice.';
COMMENT ON COLUMN national.telephony.has_time_of_day IS 'True when Table 4b covers this practice. Published from June 2026.';
CREATE INDEX telephony_by_month ON national.telephony (month, position);

-- Submissions via Online Consultation Systems: Table 2.
CREATE TABLE national.online_consultations (
  ods_code text NOT NULL,
  month date NOT NULL,
  position smallint NOT NULL,
  details_id integer NOT NULL REFERENCES national.practice_details (id),
  list_size integer NOT NULL,
  suppliers text[] NOT NULL,
  submissions integer NOT NULL,
  clinical_submissions integer NOT NULL,
  admin_submissions integer NOT NULL,
  other_submissions integer NOT NULL,
  rate_per_1000 double precision NOT NULL,
  participation smallint NOT NULL,
  PRIMARY KEY (ods_code, month)
);
CREATE INDEX online_consultations_by_month ON national.online_consultations (month, position);

-- General Practice Workforce, practice level. WTE is whole-time equivalent at
-- 37.5 hours. A null role means the practice sent no figure for it, not zero.
CREATE TABLE national.workforce (
  ods_code text NOT NULL,
  month date NOT NULL,
  position smallint NOT NULL,
  details_id integer NOT NULL REFERENCES national.practice_details (id),
  list_size integer NOT NULL,
  gp_partner_wte double precision,
  gp_partner_headcount integer,
  gp_salaried_wte double precision,
  gp_salaried_headcount integer,
  gp_locum_wte double precision,
  gp_locum_headcount integer,
  gp_registrar_wte double precision,
  gp_registrar_headcount integer,
  nurse_wte double precision,
  nurse_headcount integer,
  hca_wte double precision,
  hca_headcount integer,
  pharmacist_wte double precision,
  pharmacist_headcount integer,
  pharm_tech_wte double precision,
  pharm_tech_headcount integer,
  paramedic_wte double precision,
  paramedic_headcount integer,
  physio_wte double precision,
  physio_headcount integer,
  mental_health_wte double precision,
  mental_health_headcount integer,
  reception_wte double precision,
  reception_headcount integer,
  admin_wte double precision,
  admin_headcount integer,
  practice_mgr_wte double precision,
  practice_mgr_headcount integer,
  other_wte double precision,
  other_headcount integer,
  total_wte double precision,
  total_gp_wte double precision,
  total_clinical_wte double precision,
  total_non_clinical_wte double precision,
  total_arrs_wte double precision,
  total_arrs_roles_wte double precision,
  arrs_other_wte double precision,
  total_headcount integer,
  total_gp_headcount integer,
  total_clinical_headcount integer,
  total_non_clinical_headcount integer,
  total_arrs_headcount integer,
  arrs_other_headcount integer,
  PRIMARY KEY (ods_code, month)
);
CREATE INDEX workforce_by_month ON national.workforce (month, position);

-- Patients Registered at a GP Practice: all ages, all sexes.
CREATE TABLE national.population (
  ods_code text NOT NULL,
  month date NOT NULL,
  postcode text,
  patients integer NOT NULL,
  PRIMARY KEY (ods_code, month)
);
CREATE INDEX population_by_month ON national.population (month);

-- Quality and Outcomes Framework: one release a year, so indicators come and go.
-- They are kept as a document keyed by indicator code for that reason.
CREATE TABLE national.qof_years (
  year text PRIMARY KEY,
  details json NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now(),
  imported_by text NOT NULL
);
COMMENT ON COLUMN national.qof_years.details IS 'Publisher, source file and the points available for each indicator.';

CREATE TABLE national.qof_results (
  ods_code text NOT NULL,
  year text NOT NULL REFERENCES national.qof_years (year) ON DELETE CASCADE,
  sub_icb_code text NOT NULL,
  list_size integer NOT NULL,
  registers jsonb NOT NULL,
  cohorts jsonb NOT NULL,
  indicators jsonb NOT NULL,
  PRIMARY KEY (ods_code, year)
);
COMMENT ON COLUMN national.qof_results.registers IS 'Patients on each disease register.';
COMMENT ON COLUMN national.qof_results.cohorts IS 'Patients in the age group each register is measured against.';
COMMENT ON COLUMN national.qof_results.indicators IS 'Indicator code to [numerator, denominator, personalised care adjustments, points].';

CREATE TABLE national.practice_deprivation (
  ods_code text PRIMARY KEY,
  imd_score double precision NOT NULL,
  edition text NOT NULL
);

-- Published files --------------------------------------------------------------

-- The JSON the dashboards download. A file never changes: its name carries the
-- start of its SHA-256, so browsers and the CDN can keep it for a year.
CREATE TABLE national.files (
  path text PRIMARY KEY,
  dataset text NOT NULL,
  kind text NOT NULL,
  month date,
  sha256 text NOT NULL,
  bytes integer NOT NULL,
  brotli_bytes integer NOT NULL,
  content bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON COLUMN national.files.content IS 'Brotli-compressed JSON.';
-- Already compressed: storing it as is saves the database trying again.
ALTER TABLE national.files ALTER COLUMN content SET STORAGE EXTERNAL;
CREATE INDEX files_by_dataset ON national.files (dataset, month);

-- A release is what the dashboards show: one index for each dataset, listing its
-- files. Every dataset changes over together, and going back is a matter of making
-- an earlier release the current one again.
CREATE TABLE national.releases (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  latest_month date NOT NULL,
  note text NOT NULL DEFAULT '',
  published_at timestamptz NOT NULL DEFAULT now(),
  published_by text NOT NULL,
  is_current boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX releases_one_current ON national.releases (is_current) WHERE is_current;

CREATE TABLE national.release_indexes (
  release_id bigint NOT NULL REFERENCES national.releases (id) ON DELETE CASCADE,
  dataset text NOT NULL,
  latest text NOT NULL,
  index_json text NOT NULL,
  index_sha256 text NOT NULL,
  manifest_entry json NOT NULL,
  PRIMARY KEY (release_id, dataset)
);
COMMENT ON COLUMN national.release_indexes.latest IS 'Newest period: 2026-10 for monthly datasets, 2025-26 for QOF.';

-- Fetching new months ------------------------------------------------------------

-- What NHS England has announced or published for each dataset and month.
CREATE TABLE national.publications (
  dataset text NOT NULL,
  month date NOT NULL,
  title text NOT NULL,
  release_at timestamptz,
  date_confirmed boolean NOT NULL DEFAULT false,
  is_published boolean NOT NULL DEFAULT false,
  gov_uk_url text,
  page_url text,
  file_url text,
  file_name text,
  file_checked_at timestamptz,
  file_problem text,
  checked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (dataset, month)
);
COMMENT ON COLUMN national.publications.page_url IS 'The NHS England Digital publication page.';
COMMENT ON COLUMN national.publications.file_url IS 'The practice-level file on that page.';

-- One attempt to bring in a month across every dataset.
CREATE TABLE national.import_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  month date NOT NULL,
  trigger text NOT NULL,
  status text NOT NULL,
  started_by text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  problem text,
  CONSTRAINT import_runs_trigger_known CHECK (trigger IN ('automatic', 'manual')),
  CONSTRAINT import_runs_status_known CHECK (
    status IN ('fetching', 'ready', 'published', 'failed', 'cancelled')
  )
);
CREATE INDEX import_runs_recent ON national.import_runs (started_at DESC);
CREATE UNIQUE INDEX import_runs_one_open ON national.import_runs ((true)) WHERE status IN ('fetching', 'ready');

CREATE TABLE national.import_files (
  run_id uuid NOT NULL REFERENCES national.import_runs (id) ON DELETE CASCADE,
  dataset text NOT NULL,
  status text NOT NULL DEFAULT 'waiting',
  file_name text,
  source_url text,
  bytes bigint,
  sha256 text,
  practices integer,
  checks jsonb NOT NULL DEFAULT '[]',
  problem text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (run_id, dataset),
  CONSTRAINT import_files_status_known CHECK (status IN ('waiting', 'working', 'imported', 'failed'))
);

-- An uploaded workbook is larger than one web request allows, so it arrives in
-- parts that are joined and then deleted.
CREATE TABLE national.upload_parts (
  upload_id uuid NOT NULL,
  part integer NOT NULL,
  content bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (upload_id, part)
);
ALTER TABLE national.upload_parts ALTER COLUMN content SET STORAGE EXTERNAL;
