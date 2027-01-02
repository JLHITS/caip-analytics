# CAIP Analytics

[caip.app](https://caip.app) helps GP practices in England understand their demand, capacity and quality, using NHS England's published data and their own reports.

| Tool | What it does | Who can use it |
| --- | --- | --- |
| National Demand & Capacity | Appointments, telephony, online consultations, workforce and list sizes for every practice in England, with an analysis written by AI | Everyone |
| QOF Compass | What QOF is worth, who to see next and who may be missing from registers | NHS.net sign-in |
| Practice Website Inspector | Checks a practice website against NHS England's standards | NHS.net sign-in |
| Triage Analysis, Follow-up Rates, GSF Report, Local Demand & Capacity | Read a practice's own exports in the browser | NHS.net sign-in |
| [Admin portal](https://caip.app/admin) | Monthly data, database health, analyses, news and emails, usage and people | Administrators |

## Guides

| For | Read |
| --- | --- |
| Each month's new data | [Monthly data update](docs/MONTHLY_DATA_UPDATE.md) |
| The database: health, limits, backups, changing tables | [Database](docs/DATABASE.md) |
| Signing in, administrators, the owner | [Accounts and access](docs/ACCOUNTS.md) |
| News, subscribers and writing emails | [Email editor](docs/EMAIL_EDITOR.md) |
| How emails are sent, and Resend and Brevo settings | [Transactional email](docs/EMAIL_PROVIDERS.md) |
| Analyses written and emailed each month | [Scheduled analyses](docs/CAIP_SCHEDULED_ANALYSES.md) |
| QOF Compass, and its yearly update | [QOF Compass](docs/QOF_COMPASS.md) |
| Practice Website Inspector | [Practice Website Inspector](docs/PRACTICE_WEBSITE_INSPECTOR.md) |
| Figures on waiting-room displays | [SurgeryScreen](docs/SURGERYSCREEN_INTEGRATION.md) |
| The administrators' SystmOne tools | [Report Maker](docs/SYSTMONE_REPORT_MAKER.md), [Clinical knowledge and approval](docs/CLINICAL_KNOWLEDGE.md), [Template Creator](docs/SYSTMONE_TEMPLATE_CREATOR.md) |

## How it is built

- **Pages:** React, built with Vite, in `src/`
- **Server:** Vercel functions, one file for each address, in `api/`
- **Database:** Neon Postgres, with its tables defined in `db/migrations/`
- **Other services:** OpenAI writes the analyses, Resend and Brevo send the emails, and Google Analytics, through Firebase, counts visits

## Running it on your own computer

Install Node 24, then:

```bash
npm install
npm run dev
```

It needs no settings. The dev server creates its own database, and prints emails, including sign-in codes, in the terminal. To load the national data and for anything else about the database, see [On your own computer](docs/DATABASE.md#on-your-own-computer).

Before merging:

```bash
npm run lint
npm run test:unit     # server code and calculations
npm run test:ui       # screens
```

## Going live

Vercel deploys every push to `main`. The production build updates the database's tables, loads any new QOF results from the repository, then builds the site. If a step fails, the version that is already live stays up.

New months of national data need no deployment. CAIP [fetches and publishes them itself](docs/MONTHLY_DATA_UPDATE.md).

Other branches get a preview deployment. Previews use the **live database**, so anything done in one is real.

## Settings

These are environment variables, in Vercel under **Settings → Environment Variables**. A change takes effect on the next deployment.

| Needed | What for |
| --- | --- |
| `DATABASE_URL` | The database. Connecting Neon in **Storage** sets it, and `NEON_PROJECT_ID` |
| `CRON_SECRET` | A long random value. It proves that timed jobs were started by Vercel, and protects sign-in codes |
| `RESEND_API_KEY`, `BREVO_API_KEY` | Sending email. One is enough; with both, Brevo is the fallback. [More email settings](docs/EMAIL_PROVIDERS.md#environment-variables) |
| `OPENAI_KEY` | Writing analyses, and the SystmOne tools |
| `VITE_FIREBASE_…` | Google Analytics. Without them nothing is counted there |

| Optional | What for |
| --- | --- |
| `NEON_API_KEY` | Lets Database health [watch compute hours and network transfer](docs/DATABASE.md#letting-caip-watch-compute-hours-and-transfer) |
| `OPENAI_MODEL`, `OPENAI_REASONING_EFFORT`, `OPENAI_MAX_OUTPUT_TOKENS` | How analyses are written |
| `CAIP_SCHEDULED_MODEL`, `CAIP_SCHEDULED_COMPLETION_WINDOW`, `CAIP_SCHEDULE_ALERT_EMAIL` | The [monthly analyses](docs/CAIP_SCHEDULED_ANALYSES.md) |
| `SYSTMONE_SOURCE_ADDRESS`, `SYSTMONE_TEMPLATE_MODEL`, `REPORT_REVIEW_SECRET` | The [SystmOne](docs/SYSTMONE_REPORT_MAKER.md) [tools](docs/SYSTMONE_TEMPLATE_CREATOR.md) |
| `APP_URL` | The address used in emails, if it is not `https://caip.app` |
| `SPLASH_SCREEN` | `enabled` takes National Demand & Capacity offline, as below |

### Taking National Demand & Capacity offline

Set `SPLASH_SCREEN` to `enabled` and redeploy. The tool and its tile on the home page are replaced by a maintenance page, which offers an email when it is back. The other tools carry on. Any other value, or none, turns it back on. The code is in `src/utils/splashScreen.js` and `src/components/ui/NationalMaintenanceSplash.jsx`.

## NHS email addresses

| For | Accepted |
| --- | --- |
| Signing in | `@nhs.net` only |
| Emailed CAIP Analyses | `@nhs.net` and `nhs.uk`, including an organisation's own, such as `@stoke.nhs.uk` |
| Feedback and news | Those, and `nhs.scot` and `hscni.net` |

Only NHS organisations can have names under these domains. Look-alikes such as `nhs.uk.example.com` are refused.

The rules are in `src/utils/nhsEmail.js` for the browser and `api/_lib/nhsEmail.js` for the server. Change both together: a test fails if they differ.
