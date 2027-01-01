# SystmOne Report Maker

The administrator pilot appears under **Other tools** on the homepage and under **Management → Testing** in the admin panel. Visit [/systmone-report-maker](https://caip.app/systmone-report-maker) directly to sign in with Google. The homepage checks an existing session without signing anyone out. The tool rechecks the claim on entry, and each POST requires the server's existing `requireAdmin` verification, including revocation, and a Google sign-in.

## Production settings

Use the existing CAIP Firebase client settings, `FIREBASE_SERVICE_ACCOUNT` and `OPENAI_KEY`. The report endpoint uses the main CAIP key without changing the analysis model or prompts. Set `SYSTMONE_SOURCE_ADDRESS` as a sensitive production variable only for an authorised import environment. Redeploy after changing it.

The address is supplied only to the compiler and is embedded in the generated .rpt, including the copy in the ZIP. Keep both files within the authorised environment. Never include an address in a prompt, repository, example or log. Missing production configuration stops a practice request. In local development an absent setting gives an offline file that will probably be refused. A hub or PCN requires the same local organisation group on every definition, so it gets the manual pack only.

## OpenCodelists

Choose **Add CTV3 codes from OpenCodelists** before sending. Find a published version by name, owner, hash or complete version URL. Read the source and check the codes and terms. A text filter only changes the display. Tick the individual selection option for a subset. Choose whether matches are required or excluded and edit the draft to set the period. A single attachment remains fixed for that conversation. Start a new report to change it after sending.

CAIP uses the [public catalogue API](https://github.com/opensafely-core/opencodelists/blob/main/codelists/api.py) and versioned downloads on www.opencodelists.org. Both actions use the same Google admin endpoint as generation. Search text stays in the browser. Public metadata is cached in memory for up to five minutes. Before each report CAIP checks publication again, fetches the CSV by version hash without redirects and compares its SHA-256 digest with the preview. The skill checks the CTV3 column, terms and selected membership. The server includes the source and digest in the pack.

The model sees the role and user-entered chat, without the downloaded labels, selected codes, source URL or fingerprint. Its only reference to a list is `attached`. The server requires exactly one use, as a separate required group or an exclusion according to the chosen role. The list cannot replace a register rule. An unmatched role, a missing list or an unverified selection cannot release a file.

Only exact matches count. No descendants, automatic mapping, synonyms or guessed codes are added. Check the original purpose, coding dates and local coverage. The [OpenCodelists release page](https://www.opencodelists.org/coding-systems/latest-releases) listed the 2018 CTV3 release with TPP extensions through November 2022 when checked. Individual studies may be older. Local application limits are 2 MB per download, 5,000 distinct codes in a whole list and 500 individually selected codes. These limits do not describe SystmOne capabilities. Review local permissions and source terms before reuse.

## Report boundaries

Use anonymous cohort criteria only. The app checks for common identifiers before submission and again on the server. These checks cannot detect every name or identifying detail. Previous user criteria and fixed clarification questions are sent to OpenAI on each model turn, with `store: false`. CAIP keeps this conversation in the current page's memory. Avoid entering any patient, staff or organisation details. No patient records or SystmOne connection are needed.

The model chooses from a fixed schema. It can request a clarification, decline, or specify a single GMS cohort using the catalogue, age, sex, time periods, numeric measurements, BP, include groups and exclusions. The server validates with Zod and generates names, joins and all user-facing text. It never passes through model prose, shell commands, arbitrary code lists, report bytes or file paths. Unsupported conditions require a new request. The chat allows eight messages, with a per-instance burst guard for administrators. Revisit distributed limits, access, governance and unit-specific configuration before any wider rollout.

The server runs the original [v1.5 builder](https://github.com/JLHITS/systmone-report-builder/tree/68e61cc499ff3b45d02b15ca355efc0dd715b9d7) using a pinned local Pyodide runtime. It invokes `--bundle` then `--check` in a separate in-memory directory per request. The compiler source, licence and catalogues are in `api/_lib/reportMaker/builder`. The NHS England catalogue is covered by the [Open Government Licence](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/). Check the [2026/27 QOF v51 rules](https://digital.nhs.uk/data-and-information/data-collections-and-data-sets/data-collections/primary-care-business-rules/business-rules/quality-and-outcomes-framework-qof-business-rules-v51-2026) and local cluster membership before relying on results. These are run-date drafts. For payment figures use the official reports.

## Validation

1. Run `node --test tests/systmOneReport.test.js` and `npm run test:ui -- tests-ui/ReportMaker.test.jsx tests-ui/adminAuth.test.js`. The tests use synthetic criteria and the real compiler with a documentation-only address. No credentials are required.
2. In an approved environment try the examples. Check the group, date boundaries, units, missing results, exclusions and age limits against the intended question. Confirm the ZIP and direct report have the same SHA-256 digest as the manifest.
3. Use **Reporting → Clinical Reporting → Import** in an empty test category. The [builder evidence](https://github.com/JLHITS/systmone-report-builder/blob/68e61cc499ff3b45d02b15ca355efc0dd715b9d7/references/import-and-check.md) records a corrected file accepted in one NHS environment. Acceptance of CAIP files remains unverified until tested locally. Use the build steps if refused.
4. Inspect Report Information including all joins. Locally compare a fresh export with `python scripts/s1build.py --check plan.json exported.rpt` using the matching skill. Have a clinician review known included, excluded and boundary cases before coding, recall or treatment. Case finding alone cannot establish a diagnosis.
5. When updating the skill, copy only the six licensed source and catalogue files from a verified release. Recheck the bridge, prompts, version labels, examples and tests. Never vendor an export or personal local settings.

## Cost

[GPT-6.2 Sol](https://developers.openai.com/api/docs/models/gpt-6.2-sol) uses low reasoning effort and strict structured output. [Standard rates](https://developers.openai.com/api/docs/pricing/) per million tokens are $2 input, $0.10 cached input and $10 output. The app converts reported usage using the [Bank of England rate for 30 December 2026](https://www.bankofengland.co.uk/boeapps/database/Rates.asp?into=GBP) of $1.2733 per pound. At roughly 11,300 uncached input and 500 output tokens, a single request costs about £0.022 (2.2p). This is a planning estimate before taxes and hosting. Local clarification checks incur no model cost. Revisit rates in `api/systmone-report.js` when prices or the model change.
