# CAIP Analyses and the monthly emails

A CAIP Analysis is the AI write-up of one practice's or PCN's figures. Anyone can generate one on the national dashboard, and practices and PCNs can ask for theirs to be emailed every month.

When a national data refresh is live, an administrator confirms it in the admin portal. CAIP then archives last month's analyses, writes a new one for every scheduled practice or PCN (and, optionally, the most-viewed practices) through OpenAI's discounted background mode, and emails it to each subscriber with what changed since last month and any CAIP.app news.

This is CAIP.app's one monthly email. Every subscribe button on the site (home page, news panel, About, the maintenance splash and the dashboard header) opens the same sign-up; outside a practice page it asks for the practice first. The older "updates & news" list, confirmed by a link, still exists for people already on it, but `/api/send-monthly-update` skips anyone who also gets the monthly CAIP Analysis for the same practice.

## Where things are

| Part | Where |
| --- | --- |
| Saved and archived analyses | `api/_lib/caipAnalyses.js` |
| What public pages ask, answered from the shared cache | `api/_lib/caipAnalysisIndex.js`, `GET /api/analyses` |
| Writing one on demand | `api/_lib/caipAnalysisWriter.js`, `POST /api/analyze` |
| Emailing one on demand | `POST /api/email-analysis`, see [EMAIL_PROVIDERS.md](EMAIL_PROVIDERS.md) |
| Who gets the monthly email | `api/_lib/caipScheduleStore.js`, `/api/caip-schedule` |
| Monthly runs | `api/_lib/caipScheduler.js` decides what happens, `caipRunJobs.js` writes, `caipRunEmails.js` sends, `caipRunStore.js` records |
| The timer | `/api/caip-scheduler-tick`, every 15 minutes (`crons` in `vercel.json`) |
| Admin portal | Analyses and Monthly runs, through `/api/caip-admin` |
| Tables | `db/migrations/0007_analyses.sql` |

## Generating one on the dashboard

The browser says only which practice or PCN and which month. The server builds the prompt from the published national data, asks OpenAI, saves the answer, records the use and returns it. So nobody can use CAIP's OpenAI account for anything else, or save their own words as a practice's analysis.

- One analysis is kept for each practice. A new one takes its place, unless that is for a later month.
- If the saved one is already up to date (this month or later, and the current prompt), it is returned and nothing is paid for. To have one written again, delete it in the admin portal first.
- If two people ask for the same practice at once, it is written once and both get it.
- The limits only exist to stop a script: 100 an hour from one network address and 1,000 a day in all. They are at the top of `caipAnalysisWriter.js`.
- If OpenAI fails, the visitor is asked to try again later and the team is emailed the reason, about once every 15 minutes while the same problem lasts.

## How a practice signs up

1. On the national dashboard, under the CAIP Analysis banner, in the report's toolbar or with the header's **Subscribe** button, the user clicks **Email me monthly**. PCNs work the same way, keyed by their dashboard code (`PCN-U00351`).
2. They enter an @nhs.net or nhs.uk address, the same rule as emailed analyses. `POST /api/caip-schedule { action: 'request-code' }` emails a 6-digit code. Only a keyed hash of it is stored. It expires after 15 minutes, can't be sent again within a minute, and locks after five wrong attempts.
3. `POST /api/caip-schedule { action: 'confirm' }` starts the monthly emails.
   - However many people follow a practice, its analysis is written once.
   - If this month's run has already finished the practice, the new subscriber is emailed that analysis straight away.
   - If the practice is new to the current run, it is added to it, so the first analysis arrives within hours rather than next month. A run for an older month than the live data is never joined.
   - Otherwise, if the practice already generated its analysis from the live month's data on the dashboard, that one is emailed straight away.
4. Every monthly email has a **Stop these monthly emails** link and RFC 8058 one-click `List-Unsubscribe` headers. Opening the link only shows a confirmation page in the app (`/?caipUnsubscribe=TOKEN`), because NHSmail's link scanners open every URL. A subscriber's token never changes, so links in old emails keep working.

An address can follow up to 20 practices. Codes are limited for each mailbox, each network address and overall. Sign-ups that are never confirmed are deleted after seven days.

Subscribing never stops anyone generating an analysis on the dashboard; it only adds the monthly email.

## Running the month

In the admin portal, open **Monthly runs** and press **Confirm <month> and run its analyses…**. It:

1. checks that the live site's newest appointment month is the one being confirmed, so it can't run against the previous month's data while a deployment is under way;
2. archives the saved analyses from earlier months, with the figures each was written from. Older analyses were saved without their figures, so those are worked out from that month's published data. Analyses already written from the confirmed month's data stay on their pages;
3. queues one job for each scheduled practice or PCN, plus the **most-viewed practices** the administrator chose (of those opened in the last 60 days). Those are prepared but not emailed;
4. checks the run at once, which sends the jobs to OpenAI.

A month can only have one run. Starting a second needs **Run again** ticked: it stops the first and its unfinished requests to OpenAI, writes every analysis afresh, and emails everyone again.

Each check, by the timer or with **Check progress now**:

- sends queued jobs to OpenAI. If the practice already has an analysis written from this month's data with the current prompt, that one is emailed instead of paying for another (when running again, only one written since the run started);
- saves the analyses that have come back, so their pages show them at once, and records each use;
- emails each finished analysis to the practice's subscribers, with a "What changed since last month" table from last month's archived figures, and up to three active news items;
- closes the run when nothing is left, and emails a summary to `CAIP_SCHEDULE_ALERT_EMAIL`.

### If something goes wrong

- A failed or incomplete response is tried once more, but not when it ran out of output tokens. One that is still unfinished after 30 hours is cancelled and tried again.
- If OpenAI's queue is full, its key is refused or it can't be reached, jobs keep their place, and the reason is shown with the run.
- An email the provider refuses for the time being is tried again at the next checks, up to three times.
- **Nothing is written or emailed twice.** Every step is claimed in the database before it happens: a job before it goes to OpenAI, an email before it is sent. If a server stops halfway, nobody can know whether the other side received it, so it is reported as failed and never repeated by itself.
- A failed analysis has a **Try again** button under the run.

### Editions

Each email is recorded against an edition, such as `2026-10`. Anyone who has had an edition is left out of every later run for that month. A run started with **Run again** is an edition of its own, which is why it reaches everybody.

## Managing saved analyses

The **Analyses** section shows the model in use, every saved analysis, and how many of each month are saved and archived.

- **Archive** makes the same move as a run, for one month. Archive the month before the live one to switch on "What changed since <month>" without waiting for the next run.
- **Delete** removes a month, one practice's analysis or all of them, without keeping them. The archive is never touched.

## On the dashboard

- The Overview tab opens with **CAIP Analysis at a glance**: the analysis's opening summary and the lead of each finding (quoted, never inferred, by `summariseAnalysis`), and the biggest moves in national position since last month. The banner shows the same summary line.
- The report has a **What changed since {last month}** table and a button to read last month's archived analysis, laid out with its own figures.
- Every figure beside a finding links to the tab that charts it (`src/constants/caipMetricSources.js`).
- PCNs get an analysis of their pooled figures, benchmarked against every other PCN, with a table of member practices' own figures in the prompt.

## One prompt for every analysis

`api/_lib/caipNationalData.js` gathers the figures from the published data files, and `src/utils/caipAnalysisPrompt.js` writes the prompt, whether someone pressed Generate or a monthly run is under way. The pooling, distributions and member summaries are in `src/utils/caipAnalysisInputs.js`, which the dashboard also uses for its own figures. Keep that shared path when the prompt or its inputs change, and raise `PROMPT_VERSION` in `src/constants/caipAnalysisVersion.js` so that pages say when an analysis came from the old one.

## Letting the database sleep

- Opening a practice asks for its analysis and its schedule. Both are answered from one small index in the shared cache, which is replaced whenever an analysis, a subscription or a run changes, and lasts an hour otherwise. The words of an analysis are read once and then cached under the time they were written, so an old copy can never be shown.
- The timer asks the shared cache whether a run is in progress, and stops there if not. The database is only asked if the cache doesn't know.

## OpenAI background mode

Monthly requests are sent with `background: true` and `background_options.completion_window`. They are collected with `GET /v1/responses/{id}` ([OpenAI guide](https://developers.openai.com/api/docs/guides/background)).

| Window | Token discount | Notes |
| --- | --- | --- |
| `soonest` | none | Standard background priority |
| `2h` | 30% | Targets completion within 2 hours |
| `8h` (default) | 40% | Targets completion within 8 hours |

The discounted windows are a public beta for GPT-6.2 Astra, GPT-6.2 Sol, GPT-6.1 Terra and GPT-6 Luna. They need Standard processing, so `service_tier: 'default'` is sent. If OpenAI rejects the window for the configured model, the job is sent again at `soonest` and marked "Full price" in the run's table. The admin portal also warns when the model isn't in the beta list. The windows are targets, not guarantees, and share the Batch API's rate limit.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `OPENAI_KEY` | Required. Shared by on-demand and monthly analyses. |
| `OPENAI_MODEL` | Model for on-demand analyses, and for monthly runs unless overridden. Shown in the admin portal. |
| `OPENAI_REASONING_EFFORT`, `OPENAI_MAX_OUTPUT_TOKENS` | Shared settings (defaults `high`, 25000). |
| `CAIP_SCHEDULED_MODEL` | Optional model for monthly runs only. |
| `CAIP_SCHEDULED_COMPLETION_WINDOW` | Optional: `soonest`, `2h` or `8h` (default `8h`). |
| `CRON_SECRET` | Recommended. Vercel sends it with the timer; other callers are then refused. |
| `CAIP_DATA_ORIGIN` | Optional. Where the published data is read from; defaults to `APP_URL` / https://caip.app. |
| `CAIP_SCHEDULE_ALERT_EMAIL` | Optional. Who gets the summary of each run (default jason.gomez@nhs.net). |

`CAIP_SCHEDULE_SALT` and `ANALYSIS_EMAIL_RATE_LIMIT_SALT` are no longer used.

## Tables

- `app.analyses`: the analysis each practice's page shows.
- `app.archived_analyses`: earlier months', with their figures.
- `app.analysis_subscriptions`: one person following one practice or PCN.
- `app.analysis_runs` and `app.analysis_jobs`: each month confirmed, and each analysis in it, with the tokens used.
- `app.analysis_emails`: who has been emailed which edition.
