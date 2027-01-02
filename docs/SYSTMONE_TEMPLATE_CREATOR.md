# TPP SystmOne Auto Template Creator

An experimental CAIP tool, available only to [administrators](ACCOUNTS.md#administrators), on the admin portal’s [SystmOne tools](https://caip.app/admin/systmone) page: press **Open template creator**. The server checks with `requireAdmin` on every request; hiding the entry point is not the security boundary. There is no public route or user-facing editor.

## Generation and export

1. An administrator describes the desired template (10–6,000 characters).
2. `/api/systmone-template` reuses CAIP's server-side `OPENAI_KEY` and `OPENAI_MODEL` through the Responses API. `OPENAI_API_KEY` is accepted as a fallback. Optional `SYSTMONE_TEMPLATE_MODEL` selects a model specifically for this tool. The admin popup can trial `gpt-6.1-sol` or `gpt-6-luna` for a single request without changing CAIP's configured default. The server rejects other client-selected model IDs. No new credential is needed on the deployed app.
3. The server selects relevant areas from a pinned official England 2026/27 QOF catalogue, including indicator descriptions, numerator/denominator rules and cluster identities. OpenAI produces a strict structured JSON plan using field IDs from a server-owned library. The server resolves source bindings, completes the selected diabetes checklist and appends published indicator descriptions before compiling the demonstrated SystmOne XML grammar, allocating unique control IDs, laying out sections and paginating long templates. Model-authored XML is never imported or returned.
4. The popup shows a read-only layout preview, XML, source SNOMED references, proposed indicator links, assumptions and configuration items, with XML download/copy and a separate JSON coding reference download. The generated result survives closing/reopening the popup within the current admin session. Nothing is saved to the database or the browser; refresh discards it. Requests use `store: false`.

The supplied **SystmOneTemplates Test template.xml** is the format fixture. Its first line, `ID:1545070736`, is exactly the unsigned CRC32 of the remaining XML encoded as UTF-8. The compiler recomputes this value over the exact payload bytes for each export, and verifies it before returning a file. Do not pretty-print or alter the XML after computing the checksum.

Controls, calculation codes, metadata fields and the `baby` icon are grounded in this fixture. The current compiler uses its demonstrated source/group/position metadata; import behavior for this metadata must also be checked in SystmOne. No claim of TPP certification or successful SystmOne import is made: the structural/checksum checks are automated, while the actual SystmOne import and clinical validation remain required acceptance checks.

## Clinical bindings

Calculation types retain their exact demonstrated codes and labels. Blood pressure uses the demonstrated `bp` control without an invented code. Other coded controls require explicit CTV3/Read bindings in the prompt, such as `code: Xa1IZ`, `header: X75OA` and `qualifier: X793b` (each code annotated separately). These are user-supplied bindings, not terminology-service-verified mappings. Numerical SNOMED identifiers are not assumed to be interchangeable with the demonstrated CTV3 attribute format.

When a relevant published QOF cluster exists, the generator can use a `qofReadCode` cluster selector without manually supplying codes. Numeric/checkbox/etc. controls lacking a verified CTV3 binding can fall back to that cluster selector, with an explicit configuration note. Without a relevant source cluster, they become the demonstrated free code selector (`readCode`, `code="....."`, `restrictToSnomed="y"`). No unrelated test-template code is silently borrowed. Neither fallback preserves a fixed numeric/selection control's behavior. Configure the desired control in SystmOne before clinical use.

The sample demonstrates `ACE`, corresponding to the official `ACE_COD` cluster. Other source clusters use this convention (remove `_COD`) in the same demonstrated XML structure. **This naming convention is inferred from one example; resolution of other clusters in SystmOne remains unverified.** Indicator IDs and numeric refset IDs are never substituted for cluster IDs.

SNOMED references must be active members of the selected published cluster. Inactive, invented, wrong-cluster and drug-product concept references are discarded. The full active code list for each used cluster is available in the JSON coding reference, with identifiers retained as strings. These references are **not** emitted as direct numeric `code` bindings: that XML format has not been demonstrated. A `qofReadCode` binds a set of choices, not an individual concept. The coding view states the actual binding and highlights indicators with no proposed field links. Model-proposed links do not attest to clinical completeness or QOF achievement. The compiler rejects condition plans with no source-backed coding fields.

To add direct SNOMED binding support, obtain a SystmOne export containing a numeric entry and checkbox using explicitly identified SNOMED concepts, preferably including a modern concept without a CTV3 equivalent. Validate the serialization and round-trip before enabling it. An NHS-authorised mapping product is an alternative for legacy CTV3 concepts, but SNOMED-to-CTV3 mapping cannot cover every modern concept. The current official QOF files contain SNOMED memberships, not CTV3 mappings.

## Official QOF catalogue and maintenance

`api/_data/qof-v51.json` stores all 19 published v51 rulesets, 43 indicators, 34 populations/registers, 347 clusters and 28,489 code memberships (including inactive members for auditing). It combines:

- [NHS England QOF v51 business rules](https://digital.nhs.uk/data-and-information/data-collections-and-data-sets/data-collections/primary-care-business-rules/business-rules/quality-and-outcomes-framework-qof-business-rules-v51-2026): July 2026 release, including Diabetes 51.1, Heart failure 51.2 and Obesity 51.3. Tracked deletions and deleted rows are removed on import.
- [Primary Care Domain portal downloads](https://digital.nhs.uk/data-and-information/data-collections-and-data-sets/data-collections/primary-care-business-rules/quality-and-outcome-framework-qof-business-rules/primary-care-domain-reference-set-portal): output descriptions and output-to-cluster associations dated 8 December 2026; static workbooks with code contents dated 11 December 2026 and SNOMED and drug releases dated 18 November 2026. The workbook filenames carry 8 December; the contents date is recorded separately. Static workbooks include drug refsets, which the portal text files omit.

Condition matching also works for plain requests such as “create a diabetes template”. Diabetes retrieval includes DM006, DM014, DM020, DM021, DM034, DM035, DM036 and DM037, including all eight care processes and the population/time/threshold rules. Requests explicitly naming other nations or financial years do not automatically apply England 2026/27 bindings. The reporting year is checked and a notice is added outside it. Generation does not fetch live updates. Supplier implementation can lag the published refsets.

To reproduce the catalogue, download these official files into an ignored local directory:

1. `qof-v51.zip`: [business rules ZIP](https://digital.nhs.uk/binaries/content/assets/website-assets/data-and-information/data-collections/qof/business-rules-2025-26/quality_and_outcome_framework_v51_business_rules.zip).
2. `refsets.zip`: [portal data ZIP](https://digital.nhs.uk/binaries/content/assets/website-assets/data-and-information/data-collections/qof/primary-care-domain-reference-set-portal/pcd_refset_content_text_files.zip).
3. `expanded.zip`: [static expanded cluster ZIP](https://digital.nhs.uk/binaries/content/assets/website-assets/data-and-information/data-collections/qof/primary-care-domain-reference-set-portal/static_expanded_cluster_lists_ruleset-level_adhoc_20261211_15.07.zip).

Run `python scripts/import-qof-catalogue.py qof-research.local`. The importer uses Python's standard library, never runs macros, preserves identifiers as exact strings and verifies SHA-256 pins. For an update, audit the release, dates, file names, schema, indicator changes and active status before changing the pins/importer and rerunning the catalogue tests. Do not overwrite a release while retaining its old dates. Data and rules are attributed to NHS England; they are extraction/payment specifications, not standalone clinical guidance.

## Supported scope

All 35 unique control types in the fixture are supported: blood pressure; numeric entry; the 16 demonstrated calculations; checkboxes; single and qualified selection; radio and multiple selection; coded notes; free code selection; QOF cluster selection; date-of; scored assessments; Arms Posterior medical drawing; formatted text; vertical/horizontal lines; hyperlinks; page links; and one level of tab groups.

The screenshots also show Template Heading, Text Box, Image, View and Devine ideal body weight, but these have no distinct example in the supplied file. Headings and static prose use the demonstrated formatted-text structure. Other undocumented control structures are not invented. Only the demonstrated Arms Posterior image identifier is used for drawings. Additional sample exports can extend the catalogue and icon support later.

Quick actions, handover, patient notes and signatures are deliberately excluded, as requested, because they require internal SystmOne configuration. Hyperlinks require an explicit HTTPS URL in the prompt.

## Validation

Automated checks cover the original fixture's CRC32, every supported control against the supplied fixture, strict XML parsing, escaped/Unicode text, unique IDs, page references, pagination/overlap, code-binding fallback, unsafe hyperlinks, admin authentication, request validation, OpenAI failure/refusal/incomplete responses, and the popup's generation/download/cancellation flow.

For final acceptance in SystmOne:

1. Use **Setup → Data Entry → New Template Maintenance → Import Templates** to import a generated XML file. This route is documented in the [NIHR CHICO resource setup guide](https://www.ncbi.nlm.nih.gov/books/NBK599251/).
2. Open it in the internal template editor, inspect every page and preview it.
3. Confirm code bindings, calculation behavior, selection choices, assessment scoring, navigation, icon and metadata in the target organisation.
4. Verify clinical content, the applicable QOF specification and local workflow, then test on an appropriate test patient before publishing.

The AI request format follows the [official OpenAI Structured Outputs documentation](https://developers.openai.com/api/docs/guides/structured-outputs).

## Generation time and cost

The reported diabetes failure on 9 October 2026 was an OpenAI request timeout at 260 seconds, confirmed in Vercel production logs. Generation now uses low reasoning effort and a compact control-specific JSON schema; the compiler expands empty defaults before validating XML. Repeated source rule clauses are sent once in original rule order, preserving every substantive rule cell. Clinical candidate lists contain up to eight active concepts per cluster; drug products are excluded from clinical concept candidates. Full rule tables and memberships remain stored. This reduces diabetes request characters by about 26% and control output size by over 40% in the all-controls fixture. A timeout remains possible; its message now distinguishes it from a network error, output limit or invalid plan. Do not automatically retry paid requests.

Successful responses expose actual input, cached input, output and reasoning token counts, model, duration and an estimated standard-rate USD cost in the admin popup. Vercel logs contain usage/status/model metadata, never prompts, template content or credentials. Output usage already includes reasoning tokens. Estimates exclude cache writes, retry attempts, tier premiums and taxes; these are not invoices.

Published rates checked on 9 October 2026 (USD per million tokens): [GPT-6.1 Sol](https://developers.openai.com/api/docs/models/gpt-6.1-sol) $2 input, $0.10 cached input, $10 output; [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) $0.10 input, $0.01 cached input, $0.50 output. With 30,000 uncached input tokens and 10,000 output tokens, estimates are $0.16 for Sol and $0.008 for Luna. Actual token counts vary with scope, generated fields and reasoning. Pricing constants should be reviewed when official prices change. Luna quality requires comparison of clinical coverage, correct source-cluster selection, SNOMED meaning, indicator links and SystmOne import behavior; schema validity alone is insufficient.

Before the field-library/checklist change below, a production smoke comparison on 9 October 2026 used the same 310-character Diabetes QOF example prompt and the same source context, once per model:

| Model | Actual input / output tokens | Reasoning (included in output) | Duration | Estimated standard API cost | Generated fields / pages |
| --- | --- | --- | --- | --- | --- |
| GPT-6.1 Sol | 24,646 / 5,299 (no cache) | 62 | 101 s | $0.102282 | 55 / 6 |
| GPT-6 Luna | 24,646 / 3,699 (no cache) | 200 | 26 s | $0.0043141 | 36 / 3 |

Both returned checksum-valid XML, verified SNOMED references and proposed links to all eight diabetes indicators. This is a single-request smoke test, not an average latency, cost or clinical-quality benchmark. Sol included separate left/right foot selectors and more detailed eligibility/timing notes. Luna proposed only a left-foot low-risk reference and did not explicitly describe the DM036 frailty exclusion in its review notes. Its broad cluster selector can offer other source concepts, but the narrower field label still needs review. Keep the configured Sol default while trialling Luna; indicator links and source membership validation do not establish complete clinical coverage. Neither export has been imported into SystmOne.

## Structured coding for Luna

`api/_lib/qofTemplateBlueprint.js` builds a field library from selected official clusters. A strict `catalogueField` plan control contains only `type` and an enumerated `fieldId`. The server supplies the label, control, cluster, verified active concept reference and source-derived indicator links. Raw model-authored source bindings and overrides are rejected, including inside groups. Explicit user-supplied CTV3 bindings remain supported for additional fields. No broader CAIP model default changes.

Broad clinical clusters and medication refsets have no arbitrary individual concept reference. A sole active clinical concept can supply its exact reference; HbA1c, BMI, cholesterol, urine ACR and eGFR use curated observation references checked against current active membership on every request. Numeric cluster selectors still need native SystmOne value/date configuration. Source references remain separate from native XML bindings.

A version-locked **England 2026/27 Diabetes v51.1** data entry checklist provides 14 required fields for a full diabetes QOF request, including separate left/right foot selectors, eight care processes, frailty context, home/ambulatory BP, education referral and cardiovascular risk. An explicitly named indicator selects its own subset; plain non-QOF diabetes requests do not automatically acquire the full checklist. Omitted checklist fields are added deterministically to the final requested page and reported in the Coding & QOF view and JSON reference. The checklist deliberately does not recode historic diagnoses or prescribe medicines; DM006 and DM035 also depend on existing records.

Exact published descriptions of requested indicators are appended as read-only XML content by the server, keeping population, threshold and timing requirements independent of model recall. In particular, DM036's age/frailty exclusion and the neutral labels for both foot selectors cannot be omitted or narrowed by Luna. Field presence is a limited data entry check, not full QOF extraction, eligibility, achievement or personalised care adjustment logic. Only diabetes currently has a curated required-field checklist; the source-backed field library covers all 19 published areas.

Tests cover source membership, stale checklist versions, unknown IDs/overrides, nested binding injection, missing-foot repair, narrow indicator scope, real endpoint assembly, base-schema isolation and upstream enum limits. The server reserves control/note capacity for additions. Do not automatically retry paid requests or silently fall back to a more expensive model.
