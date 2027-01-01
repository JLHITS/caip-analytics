# The CAIP database

Everything CAIP stores is in one Neon Postgres database: the national NHS datasets, accounts, subscriptions, news, saved analyses, usage figures and the admin portal's own records. It is the Neon project `caip-analytics` (London), connected to the Vercel project of the same name.

This page is for whoever maintains the code. For the monthly data update see [MONTHLY_DATA_UPDATE.md](MONTHLY_DATA_UPDATE.md).

## How it fits together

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

## Working on your own computer

```bash
npm install
npm run dev
```

With no `DATABASE_URL`, the dev server creates a private database in the `.pglite` folder and keeps it up to date. Emails, including sign-in codes, are printed in the terminal instead of being sent. Delete `.pglite` to start again.

To have the national data locally as well, load it once. The source files are in the repository and it takes about 15 minutes:

```bash
DATABASE_URL=pglite:./.pglite npm run national -- setup --through=2026-10
```

Any Postgres works: set `DATABASE_URL` to a `postgres://` address. Avoid pointing it at the live database, because anything you do will be real.

## Changing the tables

1. Add the next numbered file to `db/migrations/`, such as `0012_add_something.sql`. Numbers have no gaps.
2. Write plain SQL. Each file runs once, in a transaction.
3. Run `npm run test:unit`. Every test database is built from the real migrations.
4. Merge to `main`. The production deployment applies new migrations before it builds the site.

Never edit a migration that has reached `main`: the deployment compares checksums and stops. While a deployment is building, the previous version of the site is still running against the same database, so **add first and remove later**: a column or table can only be dropped in a deployment after the one that stopped using it.

Preview deployments use the live database but never migrate it.

### Conventions

- Names are `snake_case`. Tables are plural. Times are `timestamptz` and end in `_at`.
- Say what a value may be with `NOT NULL`, `CHECK` and foreign keys, so that bad data cannot get in.
- Add `COMMENT ON` where a name does not explain itself.
- Add an index only for a query that needs one.
- Keep a few fields that are searched or counted as columns. Put documents that are only ever read whole in `jsonb`, or `json` if the order of fields matters.
- Store nothing that could be looked up again or worked out, and no personal details that are not needed.

## Writing server code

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
- Anything only an administrator may do starts with `requireAdmin`:

  ```js
  import { requireAdmin } from './_lib/auth/guards.js';

  const admin = await requireAdmin(req, res);
  if (!admin) return;   // the refusal has been sent
  ```

- Record what administrators change with `recordAction(db, admin, 'news deleted', id)`. It appears in the Activity log.
- Limit anything public that costs money or writes a row with `countUse` in `api/_lib/rateLimits.js`.
- Tell people what went wrong in plain words, and log the error itself. Never put personal details in a log.
- Anything that expires needs a line in `api/_lib/housekeeping.js`, which runs once a day.

### Letting the database sleep

Neon stops the database after five minutes without a query and starts it again, in about half a second, when one arrives. The plan limits how many hours a month it may be awake, so nothing should wake it without a reason:

- Public pages read through the cache: `/api/site` for news, counters and settings, and `/data/…` for the national data. If the database cannot be reached they carry on with the last copy.
- Anything run by a timer must be able to tell, without asking the database, that nothing is due. Keep the time of the next piece of work in the shared cache.
- After changing something that is cached, refresh it: `refreshSite()` in `api/_lib/site.js`, or `refreshCurrentRelease()` in `api/_lib/national/published.js`.

## Writing browser code

`callApi(path, body)` in `src/utils/api.js` sends and receives JSON. It throws an `ApiError` whose message can be shown to the person. In the admin portal use `callAdminApi` in `src/utils/account.js`, which also notices when the sign-in has ended.

A section of the admin portal is one component in `src/components/admin/sections/`, listed in `src/components/admin/portal/sections.js`. Build it from `portal/ui.jsx`, `portal/hooks.js` and `portal/format.js`:

```jsx
const load = () => callAdminApi('/api/admin/something');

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

## Tests

`createTestDatabase()` in `tests/helpers/testDatabase.js` gives each test file a real Postgres in memory with every migration applied. Call a function in `api/` through `createBrowser()` or `signedInBrowser(db, email, role)` in `tests/helpers/request.js`. Nothing is mocked except what leaves CAIP, such as email and OpenAI.

```bash
npm run test:unit     # server code and calculations
npm run test:ui       # screens
npm run lint
```
