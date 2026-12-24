# Monthly national-data update

This is the release process for the NHS national datasets used by CAIP.app. Raw
spreadsheets and CSVs are build inputs only. Browsers consume the versioned,
content-hashed JSON under `public/data/v2/`.

## 0. Optional: put the national tool behind the maintenance splash

If the refresh will leave production part-updated for any length of time, set
`SPLASH_SCREEN=enabled` in Vercel and redeploy before you start. Every national
route then shows a maintenance page that offers email alerts for the relaunch
and points people at the local tools and the Practice Website Inspector, which
are unaffected.

Set it back to `disabled` and redeploy once the new artifacts are published and
verified. The flag is baked in at build time, so both changes need a redeploy.

## 1. Add the NHS source files

Download the practice-level publication files and keep the NHS filename unless a
specific parser note below says otherwise.

| Dataset | Source directory | Expected source |
| --- | --- | --- |
| GP appointments (GPAD) | `src/assets/appt/` | Annex 1 practice-level XLSX |
| Cloud telephony | `src/assets/telephony/` | Practice-level publication summary XLSX |
| Online consultations | `src/assets/oc/` | Practice-level submissions XLSX |
| GP workforce | `src/assets/workforce/` | Practice-level detailed CSV |
| Workforce definitions | `src/assets/workforce/` | Overall definitions XLSX |
| Practice population | `src/assets/population/` | `PracPop<month><YY>.csv` practice-level population CSV |

QOF results are published once a year and have their own steps in
[QOF_COMPASS.md](QOF_COMPASS.md#yearly-update). QOF Compass takes list sizes from
the newest population file here, so `npm run preprocess` keeps it current.

Telephony preprocessing requires a population file for every telephony month. A
missing match fails the build instead of publishing rates with an unknown list
size. The workforce definitions XLSX is also mandatory.

Population filenames may use an abbreviated or full English month, for example
`PracPopJul26.csv` or `PracPopJuly26.csv`. Files from January 2026 onwards must
include the two-digit year. The legacy `PracPopOct.csv`, `PracPopNov.csv` and
`PracPopDec.csv` names are mapped to 2025. Do not rename an NHS file merely to
make preprocessing pass; update the filename parser and its regression test if
the publisher introduces a genuinely new naming convention.

NHS England publishes the practice population file as `gp-reg-pat-prac-all.csv`
every month. Check its `EXTRACT_DATE` column (the first of the data month) and
save it as `PracPop<month><YY>.csv`, for example `PracPopAug26.csv`.

The telephony workbook's answered-call wait times moved from `Table 4` to
`Table 4a` in the June 2026 release, and a new `Table 4b` publishes calls
answered within two minutes for the whole day, core hours (8am-6:30pm) and
8am-10am. The producer reads either wait-time sheet and fails if neither exists.
Table 4b is optional (absent before June 2026) and is parsed by column heading in
`src/utils/telephonyTimeOfDay.js`.

From the September 2026 release the GPAD and online-consultation practice rows
store the month column as an Excel date serial (for example `46266`) rather than
text such as `Aug-2026`, and some OC Table 1 month headings are serials too. The
producers take the data month from each table's title and never read that column
or OC Table 1, so no parser change was needed. The October 2026 GPAD release went
back to text months (`Oct-2026`).

The October 2026 telephony release reworded some headings: the Table 4b groups
became "During core hours between 8am - 6:30pm" and "Between 8am - 10am", and the
Table 5 title now reads "Summary of missed calls and the time spent waiting, by
practice". The Table 4b parser matches groups by `core hours` and `8am - 10am`,
and Tables 3, 4a and 5 are read by fixed column, so no parser change was needed.

OC Table 1 is NHS England's revised national time series. Late or newly onboarded
supplier submissions revise earlier months there, but Table 2 (practice level)
only ever covers the publication month, so CAIP keeps each earlier month as
originally published. Record significant revisions in that month's NHS data note.

Useful NHS publication pages:

- [Appointments in General Practice](https://digital.nhs.uk/data-and-information/publications/statistical/appointments-in-general-practice)
- [GP telephony data](https://digital.nhs.uk/data-and-information/publications/statistical/gp-telephony-data)
- [Online consultation in general practice](https://digital.nhs.uk/data-and-information/publications/statistical/online-consultation-in-general-practice)
- [General practice workforce](https://digital.nhs.uk/data-and-information/publications/statistical/general-practice-workforce)
- [Patients registered at a GP practice](https://digital.nhs.uk/data-and-information/publications/statistical/patients-registered-at-a-gp-practice)

## 2. Update the remaining calendar metadata

Raw national files are no longer imported by React components. Do not add `?url`
or `?raw` imports for appointment, telephony, online-consultation or workforce
publication files.

The following calendar metadata is still maintained in code:

1. Add a new appointment month to `MONTHS_ORDERED` in
   `src/assets/appt/index.js`, update `PRIORITY_MONTHS`, and extend
   `FULL_DATA_MONTHS` only when all required datasets overlap.
2. Add the month to `MONTH_ORDER` in `src/utils/caipAnalysisPrompt.js`.
3. When a newer practice-population release becomes the application-wide
   default, update the import used by `src/utils/pracPopUtils.js`. The telephony
   artifact producer discovers all population CSVs itself.
4. Update the latest-month regression expectations in
   `tests/nationalDataCalendar.test.js`.
5. Copy any data-quality notes NHS England publishes with the month (list size
   changes, incomplete supplier submissions and so on) into `NHS_DATA_NOTES` in
   `src/constants/nhsDataNotes.js`. Tag each note with its data month and the
   datasets it affects; the national dashboard shows it in a compact strip at the
   top of those tabs for practices and PCNs. For incomplete online-consultation
   submissions, also list the named suppliers in `affectedSuppliers` so an
   affected practice is told its own figures are understated, and list any
   first-time suppliers in `newSuppliers`. Both drive the badges on the
   Online consultation systems panel. When NHS England attaches one note to
   several months (for example a footnote on several OC Table 1 columns), list
   them in `months` so the note appears once on any of those months or a range
   spanning them.
6. When a new online-consultation supplier appears, add it to
   `src/constants/ocSuppliers.js` with its product name (practices know the
   product, e.g. FootFall, not the company NHS England publishes, e.g. Silicon
   Practice) and a logo in `public/oc-suppliers/`. Until then it still appears,
   under a tidied company name with its initials. If NHS England renames a
   supplier's company (PATCHS Health became OneAdvanced), widen that entry's
   `match` so both names stay one system.

Telephony, online-consultation and workforce selectors derive their available
months from their v2 indexes. They do not need source imports or hard-coded month
arrays in their components.

## 3. Rebuild and verify all artifacts

Run:

```bash
npm run preprocess
```

The command rebuilds all four datasets, re-reads every published artifact, and
only then records the deterministic source-input fingerprint. It publishes:

- `public/data/v2/manifest.json` and `public/data/v2/build-inputs.json`;
- appointment full snapshots and compact trends under
  `public/data/v2/appointments/`;
- telephony and online-consultation snapshots and compact trends under their v2
  dataset directories;
- trimmed workforce snapshots under `public/data/v2/workforce/`;
- the compatibility pointer `public/data/appointments-index.json`; and
- `public/data/workforce-definitions.json`.

Appointment snapshot and trend filenames contain their content hashes and are
immutable. The obsolete `public/data/appointments/` snapshots and the old
telephony, online-consultation and workforce monoliths must not be restored.

The producer rejects a missing historical source month. If removal is genuinely
intentional, make it explicit and review the resulting index carefully:

```bash
npm run preprocess -- --allow-remove-month=appointments:2025-01
```

The flag is repeatable and dataset-scoped. Valid dataset names are
`appointments`, `telephony`, `online-consultations`, and `workforce`.

Run the standalone gate as a separate final check:

```bash
npm run verify:data
```

This validates schemas, API contract versions, root-manifest completeness,
content hashes, record counts, source/slice parity, size budgets, chronological
indexes, required appointment blocks, and the committed input fingerprint.

Review the completed preprocessing summary before continuing. Every newly added
dataset must report a non-zero practice count and its index `latest` value must
be the new month. Compare these items with the preceding month and investigate
unexpected discontinuities even when structural verification passes:

- practice coverage and summed list size for every dataset;
- total appointments and the urgency totals;
- telephony national inbound, answered and missed calls;
- online-consultation national submissions and participating practices; and
- workforce total WTE, headcount and GP WTE.

Small changes are expected as practices open, close or change reporting status.
Large changes need to be reconciled to the source publication or parser before
release. The appointment verifier checks category, booking-wait, mode, staff and
status blocks, while this month-over-month review is the plausibility gate.

## 4. Inspect and stage deliberately

First inspect the complete change set:

```bash
git status --short
git diff --check
```

`public/data/v2/.staging/` is disposable and ignored. It must contain no files
after a successful run. Content-hashed files outside `.staging` are release
artifacts; confirm each is referenced by its dataset index.

Do not use `git add .`. This repository contains large source extracts and has
local-secret exclusions. Stage only the reviewed source, generated data, and
calendar files, for example:

```bash
git add -- src/assets/appt/<new-file>.xlsx
git add -- src/assets/telephony/<new-file>.xlsx src/assets/population/<matching-file>.csv
git add -- public/data/v2 public/data/appointments-index.json public/data/workforce-definitions.json
git add -- src/assets/appt/index.js src/utils/caipAnalysisPrompt.js
git add -- src/constants/nhsDataNotes.js
git add -- docs/MONTHLY_DATA_UPDATE.md
git status --short
git diff --cached --check
```

Add the online-consultation or workforce source paths in the same explicit way
when those releases are part of the update. Ensure every expected generated
addition, modification and deletion is staged, and nothing under `.staging` is.

## 5. Test and build

Run:

```bash
npx eslint src/assets/appt/index.js src/utils/caipAnalysisPrompt.js src/utils/pracPopUtils.js
npm test
npm run build
```

Add any producer, parser, component or test files changed for that month's
release to the ESLint command.

The production build hashes all national inputs. If the committed fingerprint
matches and `npm run verify:data` passes, it skips the expensive preprocessing
pass. If inputs changed, it rebuilds all datasets with verification and records a
new fingerprint. `SKIP_PREPROCESS=1` is strict prebuilt mode: it still verifies
and fails when the fingerprint is stale or artifacts are invalid.

Check locally that:

1. the latest month is available on the national-data page;
2. practice and PCN selection work for each dataset;
3. historical charts show the expected date range;
4. telephony and online-consultation selected-month rankings load their full
   snapshots;
5. workforce definitions and metrics render; and
6. a mobile-sized browser can load and switch months without a reload loop.

## 6. Confirm the refresh and run the monthly CAIP Analyses

Once the new data is live on caip.app, open the admin panel → **Management →
Monthly CAIP Runs** and press **Confirm <month> refresh & run monthly
analyses**. This replaces the old monthly **Clear all AI analyses** step. It
checks the live month, moves earlier months' cached analyses into history (so
practices can still read last month's and see what changed), and generates and emails
each scheduled practice's or PCN's analysis through OpenAI's discounted
background mode. Choose how many of the most-viewed practices to prepare as
well (the last run's number is the default). Progress is collected every 15
minutes and you are emailed a summary at the end. See
`docs/CAIP_SCHEDULED_ANALYSES.md`.

Press it only after the deployment carrying the new artifacts is live. The
server refuses to start if the live site's newest month differs from the one
shown on the button. It is needed once per data month: after that the panel
shows the month as confirmed until the next month's data goes live. Tell the
administrator when the deploy is live, since they press it.

## Troubleshooting

### A historical month would be removed

Confirm that its source file was not accidentally omitted or renamed. Only use
`--allow-remove-month` when deletion is intentional and approved.

### Input fingerprint is stale

Run `npm run preprocess`, review all generated changes, then rerun
`npm run verify:data`. Do not hand-edit `build-inputs.json`.

### GPAD table layout changed

The producer requires category, booking-wait, mode, staff and status blocks for
every appointment month. Tables 2d and 2e urgency measures are optional before
June 2026. If NHS England renames a required column or sheet, update the parser
and its regression tests; do not bypass the missing-block failure.

### Preprocessing stopped mid-run

The mutable indexes and root manifest are published after their hashed files.
Fix the reported source/parser issue and rerun the command. Files under
`public/data/v2/.staging/` are ignored temporary data and can be discarded after
confirming that no preprocessing process is active.
