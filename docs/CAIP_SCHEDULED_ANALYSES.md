# Monthly scheduled CAIP Analyses

Practices and PCNs can ask for their CAIP Analysis to be emailed every month.
When a national data refresh is deployed, an administrator confirms it in the
admin panel. CAIP then archives last month's analyses, regenerates the analysis
for every scheduled practice or PCN (and, optionally, the most-viewed practices)
through OpenAI's discounted background mode, and emails it to each subscriber
with what changed since last month and any CAIP.app news.

This is CAIP.app's one monthly email. Every subscribe button on the site (home
page, news panel, About, the maintenance splash and the dashboard header) opens
the same sign-up; outside a practice page it asks for the practice first. The
older link-confirmed "updates & news" list (`emailSubscriptions`) still exists
for people already on it, but `/api/send-monthly-update` skips anyone who also
gets the monthly CAIP Analysis for the same practice.

## How a practice signs up

1. On the national dashboard, under the CAIP Analysis banner, in the report's
   toolbar or with the header's **Subscribe** button, the user clicks **Email me
   monthly**. PCNs work the same way, keyed by their dashboard code
   (`PCN-U00351`).
2. They enter an @nhs.net or nhs.uk address, the same rule as emailed analyses.
   `POST /api/caip-schedule { action: 'request-code' }` emails a 6-digit code.
   The code is stored only as an HMAC, expires after 15 minutes, can't be
   re-sent within a minute, and locks after five wrong attempts.
3. `POST /api/caip-schedule { action: 'confirm' }` activates the subscription
   and adds it to the practice's schedule (`caipSchedules/{odsCode}`).
   - Each practice has one schedule however many people subscribe. A second
     person joins the existing schedule, and the analysis is still generated once.
   - If this month's run already finished the practice, the new subscriber is
     emailed that analysis straight away.
   - If the practice is new to the current run, it is added to it, so the first
     analysis arrives within the completion window rather than next month. A run
     for an older month than the live data is never joined.
   - Otherwise, if the practice already generated its analysis from the live
     month's data on the dashboard, that analysis is emailed straight away, with
     its figures, and `lastEmailedMonth` on the subscription keeps a later run
     for the same month from sending it twice.

Subscribing never stops anyone generating an analysis instantly on the
dashboard; it only adds the monthly email.
4. Every monthly email has a **Stop these monthly emails** link and RFC 8058
   one-click `List-Unsubscribe` headers. Opening the link only shows a
   confirmation page in the app (`/?caipUnsubscribe=TOKEN`), because NHSmail
   link scanners open every URL.

An address can follow up to 20 practices. Code requests are rate limited per
mailbox, per network and overall.

## Running the month

Admin panel → **Management → Monthly CAIP Runs** → **Confirm <month> refresh &
run monthly analyses**. The button:

1. checks that the live site's newest appointment month is the one being confirmed,
   so it can't run against the previous month's data mid-deploy;
2. moves the cached analyses from earlier months in `caip-analyses` into
   `caip-analysis-history` (`{code}_{YYYY-MM}`), with the figures each was
   written from. Analyses saved on the dashboard don't carry figures, so they are
   worked out from that month's published data (`buildEntityEvidence`), then they
   leave the cache. Analyses already written from the confirmed month's data stay
   in the cache;
3. creates a run (`caipScheduleRuns/{runId}`) with one job per scheduled practice
   or PCN, plus the **N most-viewed practices** the administrator chose (ranked by
   `practiceUsage.count` among practices opened in the last 60 days; jobs marked
   `reason: 'popular'`, prepared but not emailed);
4. submits the jobs to OpenAI straight away.

A second run for the same month needs **Run again** ticked; it cancels the
earlier run and its pending OpenAI responses.

### One month at a time

**Management → CAIP AI Analyses → Analyses by month** lists the cache month by
month (`GET /api/caip-admin?view=cached-months`) with how many of each month are
already archived. Each month can be:

- **archived** (`archive-month`): the same move into `caip-analysis-history` a
  run makes, for that month only. Archive the month before the live one to switch
  on "What changed since <month>" for analyses written from the live data
  without waiting for the next run;
- **deleted** (`delete-month`): removed from the cache without keeping them.

Other months are left alone, unlike **Clear all AI analyses**.

`/api/caip-scheduler-tick` runs every 15 minutes (Vercel cron in `vercel.json`),
and **Check progress now** runs the same tick on demand. Each tick:

- submits queued jobs. If the practice already has an analysis written from
  this month's data (generated on the dashboard, before or after the refresh was
  confirmed), that one is emailed instead of paying for another. **Run again**
  regenerates: only analyses saved after it started are reused;
- polls submitted responses and saves finished ones to `caip-analyses` (the
  dashboard shows them at once), logs an `analysisEvents` entry, and bumps the
  lifetime analysis counter;
- emails each finished analysis to every active subscriber of the practice, once,
  with a "What changed since last month" table (from last month's archived
  figures) and up to three active news items;
- closes the run when nothing is left, and emails the administrator a summary
  (`CAIP_SCHEDULE_ALERT_EMAIL`, default jason.gomez@nhs.net).

A failed or incomplete response is retried once (not when it ran out of output
tokens). A response still unfinished after 30 hours is cancelled and retried.
A Firestore lease keeps overlapping ticks apart.

## On the dashboard

- The Overview tab opens with **CAIP Analysis at a glance**: the analysis's
  opening summary and the lead of each finding (quoted, never inferred, by
  `summariseAnalysis`), and the biggest moves in national position since last
  month. The banner shows the same summary line.
- The report has a **What changed since {last month}** table and a button to
  read last month's archived analysis, laid out with its own figures.
- Every figure beside a finding links to the tab that charts it
  (`src/constants/caipMetricSources.js`).
- PCNs get an analysis of their pooled figures, benchmarked against every other
  PCN, with a table of member practices' own figures in the prompt.

## Prompts are identical to the dashboard's

The server builds each prompt from the same published v2 artifacts the browser
uses, fetched from the live site (`api/_lib/caipNationalData.js`). The metric
glue lives in `src/utils/caipAnalysisInputs.js`, which the dashboard also
imports (PCN pooling, PCN distributions, PCN workforce and member summaries
included), and `src/utils/caipAnalysisPrompt.js` builds the text for both. When
the prompt or its inputs change, keep that shared path; never fork the logic
into the API. Parity was checked byte for byte for three practices and two PCNs
(one with 31 members and incomplete telephony).

## OpenAI background mode

Requests are sent with `background: true` and
`background_options.completion_window`. They are polled with
`GET /v1/responses/{id}`
([OpenAI guide](https://developers.openai.com/api/docs/guides/background)).

| Window | Token discount | Notes |
| --- | --- | --- |
| `soonest` | none | Standard background priority |
| `2h` | 30% | Targets completion within 2 hours |
| `8h` (default) | 40% | Targets completion within 8 hours |

The discounted windows are a public beta for GPT-6.2 Astra, GPT-6.2 Sol,
GPT-6.1 Terra and GPT-6 Luna. They need Standard processing, so
`service_tier: 'default'` is sent. If OpenAI rejects the window for the
configured model, the job is re-sent at `soonest` and marked "full price" in the
admin table. The admin panel also warns when the model isn't in the beta list.
The windows are targets, not guarantees, and share the Batch API's rate limit.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `OPENAI_KEY` | Required. Shared with on-demand analyses. |
| `OPENAI_MODEL` | Model for on-demand analyses, and for scheduled runs unless overridden. Shown in the admin panel. |
| `OPENAI_REASONING_EFFORT`, `OPENAI_MAX_OUTPUT_TOKENS` | Shared settings (defaults `high`, 25000). |
| `CAIP_SCHEDULED_MODEL` | Optional model for scheduled runs only. |
| `CAIP_SCHEDULED_COMPLETION_WINDOW` | Optional: `soonest`, `2h` or `8h` (default `8h`). |
| `CRON_SECRET` | Recommended. Vercel sends it to the cron; other callers are then refused. |
| `CAIP_SCHEDULE_SALT` | Optional. HMAC salt for codes and rate limits; falls back to the existing rate-limit salts. |
| `CAIP_DATA_ORIGIN` | Optional. Where artifacts are read from; defaults to `APP_URL` / https://caip.app. |
| `CAIP_SCHEDULE_ALERT_EMAIL` | Optional. Recipient of run summaries. |

## Firestore collections

All are server-only (Admin SDK); `firestore.rules` denies browsers, including
administrator sessions.

- `caipScheduleSubscriptions`: one person and one practice; holds the email,
  status, code hash and unsubscribe token.
- `caipSchedules`: one per practice, with its active subscriber count.
- `caipScheduleRuns` and `caipScheduleRuns/{runId}/jobs`: run and per-practice
  progress, token usage and email outcomes.
- `caipScheduleState/current`: the run new subscribers join.
- `caip-analysis-history`: earlier months' analyses with their figures. Public
  `get` by ID (like `caip-analyses`) so the dashboard can show last month's;
  only the Admin SDK writes.
- `caipScheduleRateLimits`, `caipScheduleLocks`: counters and the tick lease.
