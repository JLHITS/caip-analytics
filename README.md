# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

## CAIP tools

CAIP Analytics includes national demand-and-capacity benchmarking, local upload
analyses, and the **Practice Website Inspector**. The inspector takes a public NHS
GP practice website, matches it to Organisation Data Service records, and rates
it against every standard in NHS England's website benchmarking tool, plus newer
contract requirements, broken links and accessibility code. People can add their
own ratings, export the audit, and compare it with an earlier one.

Criteria, scoring, re-audits, security boundaries and deployment requirements are
in [`docs/PRACTICE_WEBSITE_INSPECTOR.md`](docs/PRACTICE_WEBSITE_INSPECTOR.md).

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Babel](https://babeljs.io/) (or [oxc](https://oxc.rs) when used in [rolldown-vite](https://vite.dev/guide/rolldown)) for Fast Refresh
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/) for Fast Refresh

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.

## National data artifacts

NHS source spreadsheets and CSVs under `src/assets/` are build-time inputs. The
browser reads versioned JSON artifacts under `public/data/v2/`:

- Appointments: one content-hashed full snapshot on demand plus compact
  content-hashed per-month trend slices.
- Telephony and online consultations: one full selected snapshot plus compact
  historical slices.
- Workforce: a trimmed full snapshot for the requested or latest month.
- QOF: a practice directory plus regional files of the two latest years’ results.
  Published yearly. See [QOF Compass](docs/QOF_COMPASS.md).

Stable dataset indexes are revalidated by clients. Content-hashed snapshot and
trend files are immutable, so a monthly release only downloads new artifacts for
returning visitors. `public/data/workforce-definitions.json` remains the separate
data dictionary.

The production build compares a deterministic SHA-256 fingerprint of every
national source file and its producer/parser code with
`public/data/v2/build-inputs.json`. Matching, fully verified committed artifacts
skip preprocessing; changed inputs trigger an all-dataset verified rebuild.
`SKIP_PREPROCESS=1` never bypasses fingerprint or integrity failures.

Useful commands:

- `npm run preprocess` — rebuild and verify every national dataset, then update
  the committed input fingerprint.
- `npm run preprocess:appointments` — rebuild and verify appointments only.
- `npm run verify:data` — verify every published v2 artifact, manifest, size
  budget and the input fingerprint.
- `npm test` — run the Node test suite.

## Maintenance splash screen

The national Demand & Capacity tool can be taken offline behind a maintenance
page — useful while a monthly release is being rebuilt and verified. Set the
`SPLASH_SCREEN` environment variable in Vercel and redeploy:

| Value | Effect |
| --- | --- |
| `enabled` | Every national route (`/national`, `/telephony`, `/oc`, `/<ODS>`, `?practice=`) and the home hero tile show the maintenance splash, which offers email alerts for the relaunch and links to the tools that still work. |
| `disabled`, anything else, or unset | The national tool runs normally. |

The value is read by `vite.config.js` and baked in at build time, so the flag
only changes on redeploy — which is how Vercel propagates environment changes
anyway. Local tools (Triage, Follow Up Rates, GSF, local upload) and the
Practice Website Inspector are never affected. See
[`src/utils/splashScreen.js`](src/utils/splashScreen.js) and
[`src/components/ui/NationalMaintenanceSplash.jsx`](src/components/ui/NationalMaintenanceSplash.jsx).

Administrator authentication setup and access-management commands are
documented in [`docs/ADMIN_AUTH_SETUP.md`](docs/ADMIN_AUTH_SETUP.md).

Transactional email runs through Resend with Brevo as an automatic fallback.
Provider keys, sender configuration and rollback are documented in
[`docs/EMAIL_PROVIDERS.md`](docs/EMAIL_PROVIDERS.md).

Key implementation files:

- Runtime repositories: `src/data/nationalDataRepository.js` and
  `src/data/supplementalDataRepository.js`.
- Artifact contracts: `src/data/appointmentTrendSchema.js` and
  `src/data/supplementalDataSchema.js`.
- Build pipeline: `scripts/preprocess-data.js` and `scripts/lib/`.
- Monthly release instructions: `docs/MONTHLY_DATA_UPDATE.md`.

## NHS email addresses

Feedback and subscriptions are restricted to NHS addresses. Not every NHS
organisation issues NHSmail, so the rule accepts any sub-domain of an NHS
domain — `@nhs.net`, `@nhs.uk` and organisational addresses such as
`@stoke.nhs.uk` or `@uhnm.nhs.uk`, plus `@nhs.scot` (Scotland) and
`@hscni.net` (Northern Ireland). Only NHS organisations can hold names under
those domains, so a sub-domain carries the same assurance as the bare domain.
Look-alikes such as `nhs.uk.example.com` are still rejected.

The rule lives in [`src/utils/nhsEmail.js`](src/utils/nhsEmail.js) for the
browser and [`api/_lib/nhsEmail.js`](api/_lib/nhsEmail.js) for the serverless
functions, which are bundled separately. `tests/nhsEmail.test.js` fails if the
two copies drift apart, so change both together.
