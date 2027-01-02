# QOF Compass

QOF Compass (`/qof-compass`, or `/qof`) shows a GP practice in England what the
Quality and Outcomes Framework is worth to it this year, which patients would
bring in the most, and which registers look smaller than they should be. It
replaces the separate QOF prevalence calculator and gap calculator.

It starts from published NHS England results, so it is useful before anything is
uploaded. A practice can then add its own report from SystmOne, EMIS or another
clinical system. Like every practice tool, it needs an
[NHS.net sign-in](ACCOUNTS.md).

## Views

| View | What it answers |
| --- | --- |
| Overview | What is QOF worth now, what should we do first, are we on track? |
| Achievement | Every indicator: result, thresholds, points, patients to go, money left |
| Prevalence | Who may be missing from each register, and what finding them is worth |
| Income | Monthly payments, the final payment, the value of a point, vaccination improvement |
| PCN | The same for every practice in the network, side by side |
| Team | Hours, staff cost and capacity to close the gaps |

Addresses can be shared: `/qof-compass/A81001/prevalence`. Parsing is in
`src/utils/qof/route.js`.

## Where the code is

| Path | Purpose |
| --- | --- |
| `src/utils/qof/rules.js` | The year’s indicators, points, thresholds, prices and registers. Change this each year. |
| `src/utils/qof/money.js` | Points on a sliding scale and pounds per point |
| `src/utils/qof/model.js` | One practice’s registers, indicators, totals, gaps and prevalence |
| `src/utils/qof/income.js` | Aspiration, balancing payment and point values |
| `src/utils/qof/pace.js`, `team.js`, `pcn.js` | Progress through the year, staffing and network views |
| `src/utils/qof/focus.js` | “Focus on these first”, once a report has been added |
| `src/utils/qof/upload.js` | Reads SystmOne’s summary sheets, and CSV and Excel reports, in the browser |
| `src/utils/qof/rtf.js` | Gets the tables out of a Rich Text Format file |
| `src/utils/qof/storage.js` | Saves a practice’s own figures in this browser |
| `src/data/qofRepository.js` | Loads and checks the published data |
| `src/components/qof/` | The screens |
| `src/components/guides/` | The video guide page (`/guides/qof-compass`), its chapters and transcript |
| `public/videos/qof-compass.*` | The film, its poster and its captions |
| `scripts/import-qof-results.py` | Turns an NHS England release into one compact CSV |
| `api/_lib/national/qof.js` | Builds and checks the files the browser reads |
| `scripts/lib/yearlyData.js` | Loads new results into the database and publishes them |

## Data

| Data | Source | Shared with other CAIP tools |
| --- | --- | --- |
| Results, registers and points, 2024/25 and 2025/26 | NHS England QOF annual publication, practice-level raw data | No |
| List size, name, postcode, PCN, sub-ICB and ICB | The practice population and organisation files already used by the national dashboard | Yes |
| Deprivation | English Indices of Deprivation 2025, by practice (`src/assets/qof/practice-deprivation-imd2025.csv`) | No |
| Workforce, to start a team plan | The published workforce data, loaded only when asked for | Yes |
| Official indicator wording | `api/_data/qof-v51.json`, the SystmOne template catalogue, through `scripts/build-qof-wording.js` | Yes |

The browser loads the QOF index, one practice directory and one regional shard,
then reuses them. They come from the database, like
[the rest of the national data](DATABASE.md#the-national-data).

## How the money is worked out

Rules come from the General Medical Services Statement of Financial Entitlements
Directions and the 2026/27 QOF guidance.

- **Points.** Nothing at or below the lower threshold, full points at or above the
  upper threshold, and a straight line between. The same function gives
  every practice its published 2025/26 points on the 32 indicators that carried over
  (AF006 with last year’s 90% upper threshold).
- **Price of a point.** `£227.95 × (practice list ÷ 10,295) × (practice prevalence ÷
  England prevalence)`. List size cancels out, so this is `£227.95 × register ÷
  (10,295 × England rate)`.
- **List size only.** BP002, SMOK004 and all vaccination indicators have no
  prevalence adjustment.
- **Cervical screening** is adjusted for the number of women aged 25 to 64, taken
  from last year’s CS005 and CS006 denominators plus personalised care adjustments.
- **Patients to full points** always lands on or above the threshold. Patients to
  the first point goes one past the lower threshold, because reaching it exactly
  pays nothing.
- **Vaccination improvement (VI001 to VI003).** Pays the higher of the usual route
  and the improvement route, measured from the average of 2024/25 and 2025/26. A
  practice with no baseline in either year has no improvement route.
- **Aspiration.** The 80% method: last year’s points at last year’s price and
  prevalence, uprated to this year’s price and points, times 80%, in 12 payments.
  A practice can enter its real monthly payment instead.

## Focus on these first

Once a report with at least five results is loaded, the upload window and the
Overview show what to work on. Each reported indicator goes in one list at most:

| List | Test |
| --- | --- |
| Quick wins | 20 patients or fewer from full points, best paid per patient first |
| Falling behind | At least 3 percentage points and 3 patients below last year at the same stage, with points at risk |
| Biggest gaps | The most money that wouldn’t arrive if the rest of the year went like last year |

Anything likely to reach full points anyway is counted as “on course” instead.
Three rules stop the list misleading people:

- Children past the age limit can’t be caught up, so childhood vaccinations are
  never called quick wins.
- Six-month prescribing indicators are left to repeat prescriptions if the
  practice is keeping pace.
- Tests and referrals tied to the date of diagnosis can be listed, but never lead.

The same order is used in the one-page summary and the Achievement export.

## SystmOne’s summary sheets

**Print QOF Summary Sheets**, on SystmOne’s QOF Indicators screen, makes two RTF
files. They look the same but answer different questions, and only the title inside
tells them apart:

| File | Title | What it shows |
| --- | --- | --- |
| `GMSContractResults` | How am I Driving? | The score if the year ended today |
| `GMSContractResultsEofy` | End Of Financial Year | The score on 31 March if nothing more is recorded |

QOF is scored on 31 March, so the second is the one the tool plans from. When both
are added, in either order or one at a time on the same day, the first only supplies
today’s total. If the first is added on its own, the tool says that gaps will look
smaller than they are, and compares it with last year’s finish instead of with the
same stage. Progress charts never mix the two.

In December 2026 both sheets from a real practice were checked: all 43 thresholds
and every indicator’s points matched this tool. Real sheets are never committed;
the tests make their own.

## Finding missing patients

The default comparison is the 100 practices most like this one, by share of
patients under 18, share aged 50 and over, and deprivation. Lists under 1,000 are
left out. The England average and a practice’s own targets are also available. A
flat England average is a poor test for unusual lists, such as a university
practice.

Heart failure with reduced ejection fraction is part of the heart failure
register, so it isn’t added to the total number missing.

## What is estimated

These are labelled in the tool.

- **HF009, DM037, OB004 and OB005** are new and have no published results. Their
  starting results (15%, 45%, 20% and 60%) are CAIP’s own estimates.
- **Reworded indicators** use last year’s nearest equivalent, pooled by patients.
- **Joined registers.** NHS England doesn’t publish some of the combined registers
  that indicators are paid on. Heart disease, stroke or PAD (CHOL004) is read from
  the published denominator and personalised care adjustments. Adding CKD (CHOL003)
  assumes 70% of people with CKD aren’t already counted. Heart disease or stroke
  (CD001, CD002) assumes 5% are on both registers.
- **Staff minutes and hourly costs** are starting points for the user to change.
- **Pace** assumes yearly reviews build up evenly from April. It’s a prompt, not a
  forecast.

## Privacy

Uploaded reports are read in the browser and never sent anywhere. A file that
looks like a patient list (NHS numbers, names, dates of birth) is refused. Only
totals are saved, in `localStorage` under `caip-qof-compass:<ODS code>`, and
**Your figures → Start again** removes them. Usage analytics record that the tool
was opened, a practice was viewed, figures were added or a file was exported. They
don’t include the practice code or any figures.

## Yearly update

**When NHS England publishes results (usually September):**

1. Download the practice-level raw data ZIP from the
   [QOF publication](https://digital.nhs.uk/data-and-information/publications/statistical/quality-and-outcomes-framework-achievement-prevalence-and-exceptions-data).
2. Add its URL, SHA-256 and name to `SOURCES` in `scripts/import-qof-results.py`.
3. Run `python -I scripts/import-qof-results.py 2026-27 "<path to ZIP>"`. The two
   newest years are published to the browser.
4. Run `npm run test:unit`.
5. Commit the changed files in `src/assets/qof/` and merge to `main`. The
   deployment loads and publishes them.
6. Press **Check now** on the [Database health](https://caip.app/admin/database)
   page to show them straight away. Otherwise they appear within six hours.

**When the new contract starts (April):**

1. Update `QOF_YEAR`, `POINT_VALUE`, `ENGLAND_AVERAGE_LIST` and
   `PREVIOUS_POINT_VALUE` in `rules.js`.
2. Update `INDICATORS`: points, thresholds, what each is paid on, and `from` (last
   year’s codes). `TOTAL_POINTS` must match the contract.
3. Replace the starting estimates for indicators that now have published results.
4. Update the indicator catalogue in `api/_data/`, then run
   `node scripts/build-qof-wording.js`.
5. Check the improvement baselines, and the years named in the Income view.
6. Run `npm test`. `tests/qofEngine.test.js` checks the totals and re-scores every
   practice on the indicators that carried over. When a threshold moves, add last
   year’s to `upperLastYear` in that test.

Figures saved in a browser belong to one QOF year. Once `QOF_YEAR.id` changes, old
results are dropped and the team plan is kept.

The video guide shows the 2026/27 rules with a made-up practice, Example Surgery.
Replace the film when the screens, thresholds or dates it shows change. Keep the
captions, chapter times and transcript in step with it. Chapter 4 still shows
SystmOne’s older CSV route, which works, rather than the summary sheets.
