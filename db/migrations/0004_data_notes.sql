-- What NHS England says about a month's figures, such as a supplier whose data was
-- incomplete. The dashboards show each note beside the figures it affects.
CREATE TABLE national.data_notes (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  months text[] NOT NULL,
  datasets text[] NOT NULL,
  title text NOT NULL,
  summary text NOT NULL,
  detail text,
  affected_systems text[] NOT NULL DEFAULT '{}',
  new_systems text[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL,
  CONSTRAINT data_notes_months_known CHECK (array_to_string(months, ' ') ~ '^\d{4}-\d{2}( \d{4}-\d{2})*$'),
  CONSTRAINT data_notes_datasets_known CHECK (
    cardinality(datasets) > 0
    AND datasets <@ ARRAY['appointments', 'telephony', 'online-consultations', 'workforce']
  )
);
COMMENT ON COLUMN national.data_notes.months IS 'Every data month the note describes, such as 2026-10.';
COMMENT ON COLUMN national.data_notes.detail IS 'The longer explanation, shown on request.';
COMMENT ON COLUMN national.data_notes.affected_systems IS 'Online consultation systems with incomplete data, by id in src/constants/ocSuppliers.js.';
COMMENT ON COLUMN national.data_notes.new_systems IS 'Online consultation systems that supplied data for the first time.';

INSERT INTO national.data_notes
  (months, datasets, title, summary, detail, affected_systems, new_systems, updated_by)
VALUES
  ('{2026-04}', '{online-consultations}', 'Incomplete data for April 2026',
   'NHSE received partial submissions for April 2026 from EConsult, iPlato and Klinik, so data for practices using these systems will be incomplete.',
   NULL,
   '{econsult,mygp-triage,klinik-access}', '{}', 'system'),
  ('{2026-08}', '{appointments,telephony,online-consultations,workforce}', 'Reduction in total number of registered patients',
   'The total number of registered patients in England has declined by 198,600 in August 2026 compared to the previous month as a result of ongoing work to address patient list inflation.',
   NULL,
   '{}', '{}', 'system'),
  ('{2026-08}', '{online-consultations}', 'Incomplete data submissions for August',
   'Incomplete data submissions for August 2026 were received from EConsult, EvergreenLife, iPlato, Rapid Health and Silicon Practice. Data for practices using these systems will be incomplete.',
   'NHSE’s September 2026 publication refreshed the national time series with the late August submissions: August now totals 8,177,451 submissions from 5,940 practices (originally 7,250,521 from 5,176), with no supplier still marked incomplete. The refresh covers national totals only, so the August practice figures shown here remain those from the original August release.',
   '{econsult,askmygp,mygp-triage,smart-triage,footfall}', '{}', 'system'),
  ('{2026-09}', '{appointments,telephony,online-consultations,workforce}', 'Reduction in total number of registered patients',
   'The total number of registered patients in England has declined by 118,255 in September 2026 compared to the previous month as a result of ongoing work to address patient list inflation.',
   NULL,
   '{}', '{}', 'system'),
  ('{2026-09}', '{online-consultations}', 'New suppliers',
   'Archvale Ltd and GP Triage have supplied data for the first time in September 2026. GP Triage have provided data back to May 2026.',
   'GP Triage’s earlier months are included only in NHSE’s refreshed national time series, so practice figures shown here for May to August 2026 do not include them.',
   '{}', '{archvale,gp-triage}', 'system'),
  ('{2026-09}', '{online-consultations}', 'Incomplete data for September',
   'Partial submissions have been received from Rapid Health, GP Triage, Archvale Ltd and Silicon Practice for September 2026, so data for practices using these systems will be incomplete.',
   'NHSE’s October 2026 publication revised the national September total to 9,801,392 submissions from 5,965 practices (originally 9,729,087), and now lists only Archvale, GP Triage and Silicon Practice as partial. The revision covers national totals only, so the September practice figures shown here remain those from the original September release.',
   '{smart-triage,gp-triage,archvale,footfall}', '{}', 'system'),
  ('{2026-10}', '{appointments,telephony,online-consultations,workforce}', 'Reduction in total number of registered patients',
   'The total number of registered patients in England has declined by 105,684 in October 2026 compared to the previous month as a result of ongoing work to address patient list inflation.',
   NULL,
   '{}', '{}', 'system'),
  ('{2026-07,2026-08,2026-09,2026-10}', '{online-consultations}', 'Incomplete practice coverage',
   'NHSE is aware of a technical issue with one of its suppliers where data has not been included for all practices since July 2026, and is working with the affected supplier to rectify it.',
   'NHSE has not named the supplier, so practices it affects cannot be flagged individually. Figures for July to October 2026 may be understated for some practices.',
   '{}', '{}', 'system'),
  ('{2026-10}', '{online-consultations}', 'Incomplete data for October',
   'Partial submissions have been received from GP Triage, OneAdvanced, Silicon Practice and Smart General Practice for October 2026, so data for practices using these systems will be incomplete.',
   NULL,
   '{gp-triage,patchs,footfall,smartconsult}', '{}', 'system');
