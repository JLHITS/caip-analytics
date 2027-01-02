# The CAIP database

Everything CAIP stores is in one Neon Postgres database: the national NHS datasets, accounts, subscriptions, news, saved analyses, usage figures and the admin portal's own records. It is the Neon project `caip-analytics` (London), connected to the Vercel project of the same name.

- [Looking after it](#looking-after-it): health checks, Neon's limits, backups
- [The national data](#the-national-data): how figures are stored and reach the dashboards
- [Working on the code](#working-on-the-code): running it locally, changing tables, conventions, tests

For the monthly data update see [MONTHLY_DATA_UPDATE.md](MONTHLY_DATA_UPDATE.md). For accounts see [ACCOUNTS.md](ACCOUNTS.md).

## Looking after it

### Health checks

**Database health** in the [admin portal](https://caip.app/admin/database) shows how things stand. CAIP checks every six hours, and within half an hour of something going wrong. Administrators are emailed when a problem starts and again if it gets worse. **Check now** runs every check at once.

The page names any checks that could not finish. Storage can be measured directly. Compute hours and network transfer need a [Neon API key](#letting-caip-watch-compute-hours-and-transfer). Under **Where the space goes**, each of the 12 largest tables has a description, an estimated row count and its size on disk.

| Check | Warns when |
| --- | --- |
| Storage, compute hours, network transfer | 75% of what the plan allows is used (serious at 90%), or the month's allowance will run out early |
| Neon cost, on a paid plan | The month is heading past $25 |
| National data | A file the dashboards need is missing. An out-of-date copy is put right by itself |
| NHS England's website | It stops letting CAIP read its pages or download files |
| Scheduled jobs | One fails twice running |
| Email | Resend or Brevo turns an email away |
| Administrator sign-ins | Someone keeps entering wrong codes for an administrator |

If the database itself stops answering, administrators are emailed about that too, and again when it is back. The public pages carry on with their last copies.

### Neon's limits

Neon stops the database after five minutes without a query and starts it again, in about half a second, when one arrives. Only the hours it is awake count.

| Each month | Free plan | Launch plan |
| --- | --- | --- |
| Storage | 1 GB. Nothing more can be saved once it is full | $0.35 per GB |
| Compute | 100 CU-hours, which is about 400 hours awake at the smallest size | $0.106 per CU-hour |
| Network transfer | 5 GB | 500 GB |
| Going back to an earlier moment | 6 hours | 7 days, and scheduled backups |

Passing the free compute or transfer allowance suspends the database until the month ends, or until the plan is changed. Prices are from [Neon's plans page](https://neon.com/docs/introduction/plans), December 2026.

In January 2027 the database held 373 MB, and each month of national data adds about 23 MB.

**To change the plan:** in Vercel open **Storage**, choose `caip-analytics`, then **Settings** and **Change Configuration**. If CAIP has no Neon API key, also choose the new plan on the Database health page.

### Letting CAIP watch compute hours and transfer

Only Neon knows these two, so CAIP needs a key to ask:

1. In Vercel open **Storage**, choose `caip-analytics` and press **Open in Neon**.
2. In Neon open the organisation's **Settings**, then **API keys**. Create a **project-scoped** key for `caip-analytics`. It can change that project, so treat it as a password.
3. Save it in Vercel as `NEON_API_KEY`, for Production only, and redeploy.
4. In **Database health**, press **Check now**. On the Free plan, check that both compute hours and network transfer show readings.

### The completed Firestore import

The final production import ran on 2 January 2027 at commit `e3d9268c`. Neon now holds the live records. Deployments no longer copy old data. Restoring a backup of Neon is the way to recover current records.

The initial inventory included caches, locks and rate limits that expire. The import omitted these and included the jobs inside monthly analysis runs. The final count check compared 15,294 source documents with 15,266 rows after the importer excluded 28 inspection reports under its retention and validation rules. These are counts at the time of the move. They change as people use CAIP.

`app.retired_documents` holds archived records. `app.firestore_copies` records import progress and includes repeated reads. Keep both when making a backup.

The server no longer needs `FIREBASE_SERVICE_ACCOUNT`. Keep the browser's `VITE_FIREBASE_…` settings for Google Analytics. Vercel deployments leave the old Firebase project's rules and credentials unchanged. Once you have confirmed that no other clients need the old database, restrict Firestore access in Firebase and retire the old service account key.

### Backups

The free plan can go back six hours, and keeps one snapshot made by hand. For a copy you hold yourself, install [Postgres 18's tools](https://www.postgresql.org/download/), copy `DATABASE_URL_UNPOOLED` from **Vercel → Storage** and run:

```bash
pg_dump "<DATABASE_URL_UNPOOLED>" --exclude-schema=neon_auth --no-owner --format=custom --file=caip.dump
```

That is everything CAIP has saved. It makes a file of about 200 MB and uses about 0.4 GB of the month's network transfer. The file holds people's names and NHS.net addresses, so keep it somewhere safe and delete it when you no longer need it.

**To undo a mistake made in the last few hours**, use **Backup & restore** in Neon. It takes the whole database back, so anything saved since then goes too. Neon keeps the replaced version as a separate branch.

**To undo a month of national data**, use **Go back to this** on the National data page instead.

### Starting again with an empty database

1. Connect the new database in **Vercel → Storage**.
2. If you have a copy, put it back: `pg_restore --no-owner --dbname="<DATABASE_URL_UNPOOLED>" caip.dump`.
3. Redeploy. That creates any tables that are missing.

Without a copy, accounts, subscribers and saved analyses are lost, but the national data is not. Load the months up to October 2026 from the repository, which takes about 15 minutes, then add each later month in order on the National data page, from [NHS England's pages](MONTHLY_DATA_UPDATE.md#doing-it-yourself):

```bash
DATABASE_URL="<DATABASE_URL>" npm run national -- setup --through=2026-10
```

## The national data

NHS England's files become rows, the rows become the files the dashboards read, and a **release** says which files are showing.

```
NHS England's file  →  national.appointments, telephony, …      one row per practice and month
                    →  national.files                            one compressed JSON file per month and dataset
                    →  national.releases                        which files the dashboards use
                    →  /data/v2/…  →  CDN  →  browser
```

- **Importing** a month saves its rows and files without changing what anyone sees. **Publishing** makes a new release. Going back shows an earlier one.
- A file's address contains its fingerprint, so browsers and the CDN keep it for good. Only the small indexes, such as `/data/v2/appointments/index.json`, are checked again.
- `/data/…` is answered by `api/national-data.js`, from the shared cache first and the database second. If the database is out of reach, the last copies are used.
- **A file in `public/data` would be served instead**, so that folder must not exist.

| Address | What |
| --- | --- |
| `/data/v2/<dataset>/index.json`, `/data/v2/manifest.json` | The months each dataset has, and where their files are |
| `/data/v2/<dataset>/…<fingerprint>.json` | One month in full, or a short version for trends |
| `/data/notes.json` | NHS England's notes about the figures, written in the portal |
| `/data/organisations.json` | Practices, PCNs and ICBs to choose from when registering |
| `/data/workforce-definitions.json` | The workforce data dictionary |
| `/surgeryscreen/v1/…` | Figures for [waiting-room displays](SURGERYSCREEN_INTEGRATION.md) |

Appointments, telephony, online consultations, workforce and list sizes arrive monthly. QOF results, deprivation scores and the workforce data dictionary change yearly at most, and are loaded from `src/assets` by `npm run national -- yearly`, which every production deployment runs. It does nothing unless one of them has changed.

| Command | What it does |
| --- | --- |
| `npm run national -- status` | Lists the months held and the releases |
| `npm run national -- check` | Builds every file again from its rows and compares |
| `npm run national -- setup --through=2026-10` | Fills an empty database from `src/assets` and publishes it |
| `npm run national -- yearly` | Brings in new QOF results and the like |

Each uses the database at `DATABASE_URL`.

## Working on the code

| Part | Where |
| --- | --- |
| Tables | `db/migrations/`, numbered SQL files |
| Connection | `api/_lib/db/client.js` |
| Server code | `api/` (one file for each address) and `api/_lib/` (shared) |
| Shared cache | `api/_lib/sharedCache.js`, kept in Vercel's Runtime Cache |
| Browser code | `src/utils/`, which calls `/api/…`. Browsers never connect to the database |

There are two schemas:

- `national`: NHS England data, the files built from it, and the record of each monthly update.
- `app`: everything else.

### On your own computer

```bash
npm install
npm run dev
```

With no `DATABASE_URL`, the dev server creates a private database in the `.pglite` folder and keeps it up to date. Emails, including sign-in codes, are printed in the terminal instead of being sent. To open the admin portal, sign in as the owner: the code is in the terminal. Delete `.pglite` to start again.

To have the national data locally as well, load it once. The source files are in the repository and it takes about 15 minutes:

```bash
DATABASE_URL=pglite:./.pglite npm run national -- setup --through=2026-10
```

Any Postgres works: set `DATABASE_URL` to a `postgres://` address. Avoid pointing it at the live database, because anything you do will be real.

### Changing the tables

1. Add the next numbered file to `db/migrations/`, such as `0012_add_something.sql`. Numbers have no gaps.
2. Write plain SQL. Each file runs once, in a transaction. Add a short `COMMENT ON TABLE` for every new table in `app` or `national`. Database health shows it to administrators.
3. Run `npm run test:unit`. Every test database is built from the real migrations.
4. Merge to `main`. The production deployment applies new migrations before it builds the site.

Never edit a migration that has reached `main`: the deployment compares checksums and stops. While a deployment is building, the previous version of the site is still running against the same database, so **add first and remove later**: a column or table can only be dropped in a deployment after the one that stopped using it.

Preview deployments use the live database but never migrate it.

Conventions:

- Names are `snake_case`. Tables are plural. Times are `timestamptz` and end in `_at`.
- Say what a value may be with `NOT NULL`, `CHECK` and foreign keys, so that bad data cannot get in.
- Add `COMMENT ON` where a name does not explain itself.
- Add an index only for a query that needs one.
- Keep a few fields that are searched or counted as columns. Put documents that are only ever read whole in `jsonb`, or `json` if the order of fields matters.
- Store nothing that could be looked up again or worked out, and no personal details that are not needed.

### Writing server code

```js
import { getDb } from './_lib/db/client.js';

const { rows } = await getDb().query('SELECT headline FROM app.news WHERE id = $1', [id]);

await getDb().transaction(async (tx) => {
  await tx.query('…');
  await tx.query('…');
});
```

- **Values always travel as parameters** (`$1`), never inside the SQL text.
- Put the SQL for one subject in one module in `api/_lib/`, whose functions take `db` first. The file in `api/` checks the request and calls it.
- Prefer one statement to a transaction. `INSERT … ON CONFLICT`, `UPDATE … RETURNING` and `WITH` cover most needs, and a single statement needs no connection.
- To insert many rows use `insertRows` in `api/_lib/db/bulkInsert.js`.
- Whole numbers and decimals arrive as numbers, `date` as `'YYYY-MM-DD'`, and times as `Date`.
- Begin anything private with a guard from `api/_lib/auth/guards.js`: `requireRegistered` for the practice tools, `requireAdmin` for the portal, `requireOwner` for what only the owner may do.

  ```js
  const admin = await requireAdmin(req, res);
  if (!admin) return;   // the refusal has been sent
  ```

- Record what administrators change with `recordAction(db, admin, 'Deleted a news item', headline)`. It appears in the Activity log.
- Limit anything public that costs money or writes a row with `countUse` in `api/_lib/rateLimits.js`.
- Choices administrators make are settings: add one to `api/_lib/settings.js`.
- Tell people what went wrong in plain words, and log the error itself. Never put personal details in a log.
- Anything that expires needs a line in `api/_lib/housekeeping.js`, which runs after each scheduled health check.

### Letting the database sleep

The plan limits how long the database may be awake, so nothing should wake it without a reason:

- Public pages read through the cache: `/api/site` for news, counters and the latest month, and `/data/…` for the national data. If the database cannot be reached they carry on with the last copy.
- Anything run by a timer must be able to tell, without asking the database, that nothing is due. Keep the time of the next piece of work in the shared cache.
- After changing something that is cached, refresh it: `refreshSite()` in `api/_lib/site.js`, `showCurrentRelease()` in `api/_lib/releases/runs.js`, or `refreshDataNotes()` in `api/_lib/national/published.js`.

### Jobs that run on a timer

| Job | How often | File |
| --- | --- | --- |
| Look for new national data and import it | 10 minutes | `api/data-release-tick.js` |
| Write and email the monthly analyses | 15 minutes | `api/caip-scheduler-tick.js` |
| Check the database, then clear out what has expired | 30 minutes | `api/health-tick.js` |

To add one, wrap it in `scheduledJob` from `api/_lib/cron.js`, name it in `JOBS` there, and add it to `crons` and `functions` in `vercel.json`. Vercel sends `CRON_SECRET` with each call, and anyone else is refused.

### Writing browser code

`callApi(path, body)` in `src/utils/api.js` sends and receives JSON. It throws an `ApiError` whose message can be shown to the person. For anything that needs a sign-in use `callPrivateApi` in `src/utils/account.js`, which also notices when the sign-in has ended.

A section of the admin portal is one component in `src/components/admin/sections/`, listed in `src/components/admin/portal/sections.js`. Build it from `portal/ui.jsx`, `portal/hooks.js` and `portal/format.js`:

```jsx
const load = () => callPrivateApi('/api/admin/something');

export default function Something() {
  const { data, error, loading, reload } = useLoad(load);
  const task = useTask();
  return (
    <Page title="Something" intro="What this is for.">
      {task.message && <Notice tone={task.message.tone}>{task.message.text}</Notice>}
      {data ? <Panel>…</Panel> : <LoadState loading={loading} error={error} retry={reload} />}
    </Page>
  );
}
```

### Tests

`createTestDatabase()` in `tests/helpers/testDatabase.js` gives each test file a real Postgres in memory with every migration applied. Call a function in `api/` through `createBrowser()`, `signedInBrowser(db, email, role)` or `registeredBrowser(db, email)` in `tests/helpers/request.js`. Nothing is mocked except what leaves CAIP, such as email and OpenAI.

```bash
npm run test:unit     # server code and calculations
npm run test:ui       # screens
npm run lint
```
