-- Registration asks for a full name and an organisation: a GP practice, a PCN, an
-- ICB, or anywhere else in the NHS.

ALTER TABLE app.users
  ADD COLUMN organisation_type text,
  ADD COLUMN organisation_code text,
  ADD COLUMN organisation_name text;

UPDATE app.users
SET organisation_type = 'practice', organisation_code = ods_code, organisation_name = coalesce(practice_name, ods_code)
WHERE ods_code IS NOT NULL;

-- Anyone who registered without an organisation is asked for it the next time.
UPDATE app.users SET registered_at = NULL WHERE full_name IS NULL OR organisation_type IS NULL;

ALTER TABLE app.users
  DROP COLUMN job_role,
  DROP COLUMN ods_code,
  DROP COLUMN practice_name,
  DROP COLUMN preferences,
  ADD CONSTRAINT users_organisation_known CHECK (organisation_type IN ('practice', 'pcn', 'icb', 'other')),
  ADD CONSTRAINT users_registered_in_full CHECK (
    registered_at IS NULL OR num_nulls(full_name, organisation_type, organisation_name) = 0
  );
COMMENT ON COLUMN app.users.organisation_code IS 'The ODS code. Null where organisation_type is other, which people type in themselves.';
COMMENT ON COLUMN app.users.organisation_name IS 'As NHS England named it when the person chose it.';
