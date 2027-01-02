# Bringing in a new month of national data

CAIP looks for each new month itself, and normally puts it on the dashboards without anyone's help. Nothing needs adding to the repository and nothing needs deploying.

Everything happens on **National data** in the [admin portal](https://caip.app/admin/data).

## What you do each month

CAIP emails administrators when the new month is live. Three things are left for a person, in this order:

1. **Say if any figures are incomplete.** NHS England's page for the month mentions suppliers whose data was late or missing. Under **Notes about the figures**, press **Add a note**. The dashboards show it beside the figures it affects. See [Writing a note](#writing-a-note).
2. **Run the monthly analyses.** Open **Monthly runs** and press **Confirm … and run its analyses…**. That writes and emails every scheduled practice's CAIP Analysis. See [CAIP_SCHEDULED_ANALYSES.md](CAIP_SCHEDULED_ANALYSES.md).
3. **Tell everyone else.** Open **Subscribers** and use **Send the monthly update**. It leaves out people who get the analysis for the same practice. See [EMAIL_EDITOR.md](EMAIL_EDITOR.md).

## What CAIP does by itself

NHS England publishes five datasets, on different days. CAIP waits until all five are out, so the dashboards never show one a month ahead of another.

1. Every ten minutes it checks whether anything is due. Release dates come from GOV.UK's calendar.
2. When a dataset comes out, it finds the file on NHS England's page.
3. Once all five are out, it downloads each file, saves the figures and compares them with the month before.
4. If every check passes, it publishes the month and emails administrators. All of this takes a few minutes.

List sizes come out in the middle of the month they are for. The others come out towards the end of the month after, or a little later around Christmas.

Two tick boxes under **Next** switch off the automatic parts: fetching, and publishing. With either off, CAIP emails you when it is your turn.

## If CAIP emails you

| Email | What to do |
| --- | --- |
| *November 2026 data is live on CAIP* | The three things above. |
| *… is waiting for you to publish it* | Look at the figures marked **Unusual** and compare them with NHS England's page. If they are right, press **Publish**. |
| *… a file could not be imported* | The page says why. Press **Try again**, or add the right file yourself. |
| *… is out: please add the files* | NHS England's website would not give CAIP the files. Download them from the links in the email and add them yourself. |
| *… is ready to fetch* | Automatic fetching is off. Press **Fetch every file**. |

Nothing changes on the dashboards until a month is published, so there is never a hurry.

## Doing it yourself

- **Check for new data** looks at GOV.UK and NHS England straight away.
- **Fetch every file** works once all five files have been found.
- **Add files yourself**: drop in the files with the names NHS England gave them, all together if you like. CAIP works out which dataset and month each one is. You can also paste links to them.

| Dataset | NHS England page | File |
| --- | --- | --- |
| Patient list sizes | [Patients registered at a GP practice](https://digital.nhs.uk/data-and-information/publications/statistical/patients-registered-at-a-gp-practice) | `gp-reg-pat-prac-all.zip` or `.csv` |
| Telephony | [Cloud based telephony data in general practice](https://digital.nhs.uk/data-and-information/publications/statistical/cloud-based-telephony-data-in-general-practice) | `Cloud Based Telephony Publication Summary … .xlsx` |
| Online consultations | [Submissions via online consultation systems](https://digital.nhs.uk/data-and-information/publications/statistical/submissions-via-online-consultation-systems-in-general-practice) | `Submissions via OC Systems in General Practice - … .xlsx` |
| Workforce | [General practice workforce](https://digital.nhs.uk/data-and-information/publications/statistical/general-and-personal-medical-services) | `GPWPracticeCSV … .zip`, or the practice-level CSV inside it |
| Appointments | [Appointments in general practice](https://digital.nhs.uk/data-and-information/publications/statistical/appointments-in-general-practice) | `GPAD_Annex1_Practice_Level_Breakdown_Summary_… .xlsx` |

Once all five are in, the page shows the checks. Press **Publish**.

### A corrected file for an earlier month

Add it the same way. CAIP asks before replacing the file it has, checks the new figures, and waits for you to publish the correction.

If you correct **patient list sizes**, add that file first and confirm the replacement. If CAIP already has telephony for that month, it asks for the telephony workbook again. You can use the same workbook. CAIP recalculates the rates using the new list sizes. Check the results before pressing **Publish**.

### Going back

**On the dashboards** lists every release. **Go back to this** shows an earlier one at once, and you can return to the latest the same way. No data is lost either way.

## Writing a note

- Choose every month and dataset the note is about. If NHS England attaches one remark to several months, write one note and tick them all.
- Say what NHS England says in one or two plain sentences. Longer explanations go in **More detail**.
- For online consultations, tick the systems whose data is incomplete, so that practices using them are told their own figures may be low. Tick any system supplying data for the first time.
- NHS England sometimes revises earlier months in Table 1 of the online consultations file. CAIP keeps each month as first published, because the practice-level table only covers the newest one. If a revision is large, say so in that month's note.

## When something needs a developer

### A new online consultation system

It appears straight away under its company's name. To show the product's name and logo, add it to `src/constants/ocSuppliers.js` with a logo in `public/oc-suppliers/`. Practices know the product (FootFall), not the company NHS England names (Silicon Practice). If a company is renamed, widen that entry's `match` so both names stay one system.

### NHS England changes a file

A file whose layout has changed is refused, with the reason, and the dashboards carry on with the month before. Fix the parser in `api/_lib/national/parsers.js`, add a test, deploy, then press **Try again**.

Never work around a check to make a file fit. These differences are handled already:

- **Telephony.** Answered-call waits moved from Table 4 to Table 4a in June 2026. Table 4b, calls answered within two minutes, is new that month and optional. It is read by heading (`src/utils/telephonyTimeOfDay.js`), and the wording of its headings changed in October 2026. Tables 3, 4a and 5 are read by position.
- **Months as numbers.** In September 2026 the appointments and online consultations files gave months as Excel dates, such as 46266, instead of text. CAIP takes the month from each table's title, so either is fine.
- **Urgency tables.** Tables 2d and 2e of the appointments file are optional before June 2026. Every other table is required.
- **List sizes** give the day they were counted in an `EXTRACT_DATE` column, as `2026-10-01` or `01OCT2026`.
- **Workforce** is the only file that does not say which month it is for, so CAIP reads that from its name. Don't rename it.

If NHS England renames a file or a publication, or moves a page, change `api/_lib/releases/datasets.js`.

### A check is too strict or too loose

`api/_lib/releases/checks.js` holds how far each figure may move from one month to the next. Each limit is a little wider than the biggest change there has been so far.

## Once a year

| When | What | Where |
| --- | --- | --- |
| September | QOF results | [QOF_COMPASS.md](QOF_COMPASS.md#yearly-update) |
| April | The new QOF contract | [QOF_COMPASS.md](QOF_COMPASS.md#yearly-update) |
| Before the first month of a new year arrives | England's [bank holidays](https://www.gov.uk/bank-holidays), for figures per working day. 2027 is in; 2028 is next. | `ENGLAND_BANK_HOLIDAYS` in `src/utils/demandCapacityMetrics.js` |
| If NHS England changes its workforce columns | The definitions workbook, shown as the workforce data dictionary | Replace the `.xlsx` in `src/assets/workforce/` and deploy |

## How it works

| Part | Where |
| --- | --- |
| The timer, and deciding what is due | `api/data-release-tick.js`, `api/_lib/releases/watch.js` |
| GOV.UK's calendar | `api/_lib/releases/calendar.js` |
| NHS England's pages and files | `api/_lib/releases/nhsSite.js`, `datasets.js`, `archive.js` |
| Reading a file | `api/_lib/releases/importFile.js`, `api/_lib/national/parsers.js` |
| Bringing in a month, a file at a time | `api/_lib/releases/runs.js` |
| The checks | `api/_lib/releases/checks.js` |
| Saving rows, building the dashboards' files, publishing | `api/_lib/national/` |
| The portal page | `src/components/admin/sections/NationalData.jsx`, `/api/admin/national-data` |

[DATABASE.md](DATABASE.md#the-national-data) explains how the figures are stored and published.
