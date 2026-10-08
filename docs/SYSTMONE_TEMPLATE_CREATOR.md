# TPP SystmOne Auto Template Creator

An experimental CAIP local tool, available only in **Admin → Management → Testing → Open template creator**. The generation API verifies the existing Firebase administrator claim; hiding the entry point is not the security boundary. There is no public route or user-facing editor.

## Generation and export

1. An administrator describes the desired template (10–6,000 characters).
2. `/api/systmone-template` reuses CAIP's server-side `OPENAI_KEY` and `OPENAI_MODEL` through the Responses API. `OPENAI_API_KEY` is accepted as a fallback. Optional `SYSTMONE_TEMPLATE_MODEL` selects a model specifically for this tool. No new credential is needed on the deployed app.
3. OpenAI produces a strict structured JSON plan. The server validates and compiles it into the demonstrated SystmOne XML grammar, allocates unique control IDs, lays out sections and paginates long templates. Model-authored XML is never imported or returned.
4. The popup shows a read-only layout preview, XML, assumptions and configuration items, with XML download and copy. The generated result survives closing/reopening the popup within the current admin session. Nothing is saved to Firestore or browser storage; refresh discards it. Requests use `store: false`.

The supplied **SystmOneTemplates Test template.xml** is the format fixture. Its first line, `ID:1545070736`, is exactly the unsigned CRC32 of the remaining XML encoded as UTF-8. The compiler recomputes this value over the exact payload bytes for each export, and verifies it before returning a file. Do not pretty-print or alter the XML after computing the checksum.

Controls, calculation codes, metadata fields and the `baby` icon are grounded in this fixture. The current compiler uses its demonstrated source/group/position metadata; import behavior for this metadata must also be checked in SystmOne. No claim of TPP certification or successful SystmOne import is made: the structural/checksum checks are automated, while the actual SystmOne import and clinical validation remain required acceptance checks.

## Clinical bindings

Calculation types retain their exact demonstrated codes and labels. Blood pressure uses the demonstrated `bp` control without an invented code. Other coded controls require explicit CTV3/Read bindings in the prompt, such as `code: Xa1IZ`, `header: X75OA` and `qualifier: X793b` (each code annotated separately). These are user-supplied bindings, not terminology-service-verified mappings. Numerical SNOMED identifiers are not assumed to be interchangeable with the demonstrated CTV3 attribute format.

When a requested numeric, notes, checkbox, selection, assessment or QOF field cannot be safely bound, it becomes the demonstrated free code selector (`readCode`, `code="....."`, `restrictToSnomed="y"`). The intended label and a configuration item are retained. No unrelated test-template code is silently borrowed. This is a usable coding starting point, but an unbound selector does **not** implement the originally requested numeric/selection behavior or automatically capture the intended QOF code. Configure the desired control in SystmOne before clinical use.

`ACE` is the only demonstrated QOF cluster ID. Additional cluster IDs require explicit `QOF cluster: …` or `qofClusterId: …` input. A QOF indicator ID is not a cluster ID. QOF requests are labelled as drafts requiring comparison with the applicable country/year specification; generation does not perform live guideline retrieval and cannot attest to current QOF completeness.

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
