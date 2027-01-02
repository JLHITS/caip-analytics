-- Database health shows these descriptions beside the largest tables.
-- Keep the import history and archived documents intact.

COMMENT ON TABLE app.sign_in_codes IS 'One-time sign-in codes, stored as hashes, with their expiry times and failed attempts.';
COMMENT ON TABLE app.rate_limits IS 'Short-lived counters that limit how often someone can request a code or use a service.';
COMMENT ON TABLE app.settings IS 'Settings shared by the site and its scheduled jobs.';
COMMENT ON TABLE app.health_checks IS 'Results of each database check, including usage readings used to forecast when the plan might run out.';

COMMENT ON TABLE app.retired_documents IS 'Archived records from the old database that CAIP no longer uses.';
COMMENT ON TABLE app.firestore_copies IS 'Progress of the completed Firestore import. Counts include repeat reads and are not totals of unique records.';

COMMENT ON TABLE app.shared_dashboards IS 'Compressed dashboards saved for sharing, with their links, expiry dates and view counts.';
COMMENT ON TABLE app.surgery_runner_scores IS 'Scores submitted to the original Surgery Runner leaderboard.';
COMMENT ON TABLE app.surgery_runner_plays IS 'Anonymous results from the original Surgery Runner game.';
COMMENT ON TABLE app.surgery_runner_3d_scores IS 'Scores submitted to the Surgery Runner 3D leaderboard.';
COMMENT ON TABLE app.news IS 'Updates shown on the home page and included in CAIP emails.';
COMMENT ON TABLE app.testimonials IS 'Feedback from users, including whether they agreed to have it displayed.';

COMMENT ON TABLE national.practice_details IS 'Practice names and organisation details shared by monthly records. A change in details creates a new entry.';
COMMENT ON TABLE national.appointments IS 'Monthly appointment counts by practice, including booking waits, staff groups and consultation modes.';
COMMENT ON TABLE national.telephony IS 'Monthly call volumes, outcomes and waiting times by practice.';
COMMENT ON TABLE national.online_consultations IS 'Monthly submissions through online consultation systems by practice.';
COMMENT ON TABLE national.workforce IS 'Monthly staffing by practice and role, measured in whole-time equivalents.';
COMMENT ON TABLE national.population IS 'Registered patient numbers for each practice and month.';
COMMENT ON TABLE national.qof_years IS 'Annual Quality and Outcomes Framework releases and the points available for each indicator.';
COMMENT ON TABLE national.qof_results IS 'Annual registers, patient groups and indicator results for each practice.';
COMMENT ON TABLE national.practice_deprivation IS 'Index of Multiple Deprivation scores and the edition used for each practice.';
COMMENT ON TABLE national.data_notes IS 'Notes about a particular month shown beside the affected dashboard figures.';

COMMENT ON TABLE national.files IS 'Compressed files built from the national data for the dashboards to download.';
COMMENT ON TABLE national.releases IS 'Published sets of national data. One is current and earlier releases can be restored.';
COMMENT ON TABLE national.release_indexes IS 'Lists of the dashboard files included in each release, grouped by dataset.';
COMMENT ON TABLE national.publications IS 'Expected publication dates and download links for each monthly NHS England dataset.';
COMMENT ON TABLE national.import_runs IS 'Automatic and manual attempts to bring in a month of national data, with the outcome of each run.';
COMMENT ON TABLE national.import_files IS 'Sources, progress and checks for each dataset in an import run.';
COMMENT ON TABLE national.upload_parts IS 'Temporary pieces of files uploaded through the admin portal, removed after the files are assembled.';
