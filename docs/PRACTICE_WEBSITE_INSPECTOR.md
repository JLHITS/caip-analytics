# Practice Website Inspector

The Practice Website Inspector audits the public website of an NHS GP practice
in England. It checks the submitted site against NHS Organisation Data Service
(ODS) records, reads a limited set of public pages, rates them against a
published set of criteria, and lets a person complete, export and repeat the
audit.

It was called the Practice Access Inspector until version 2. The old addresses
`/practice-access` and `/access-inspector` still open it. API routes, Firestore
collections, environment variables and analytics keys keep their original names
so that existing data and configuration carry on working.

It never signs in, submits a form, enters patient details, creates an
appointment, or sends a request to a practice. The report supports local
review. It is not an assessment by NHS England, an ICB or the CQC, and is not
endorsed by any of them.

## Request flow

The React client posts the website and optional ODS code to
`/api/practice-access-inspect`. The Vercel function streams newline-delimited
JSON events so the interface only shows stages that the server has actually
reached:

1. Open website
2. Verify practice
3. Inspect public pages (including static accessibility checks)
4. Rate against the criteria
5. Prepare report

An inspection is stopped before the crawl when the site cannot be matched to an
active GP practice or branch. The user can correct the address, retry with an
ODS code, or self-verify the practice themselves. A valid but unrelated ODS code
does not unlock the crawl.

The server keeps the engine under `api/_lib/practiceAccess/`, split into URL and
network safety, ODS access, page parsing, crawl discovery, accessibility,
versioned audit rules, reporting, and storage/rate controls. The frontend is
under `src/components/practice-access/`. Modules that both sides need (criteria,
scoring, reviews, comparison, saved audits and exports) are in
`src/utils/practiceWebsite/`.

## URL and crawler safety

Submitted URLs are treated as hostile input.

- Missing schemes default to HTTPS; only HTTP and HTTPS on their standard ports
  are accepted.
- Credentials, localhost/internal hostnames, private/reserved/loopback/
  link-local addresses, cloud metadata destinations, IPv4-mapped private IPv6,
  and non-HTML initial responses are rejected.
- Every redirect is normalised, resolved and checked again. All DNS answers
  must be public, and the approved address is pinned into the actual HTTP/TLS
  connection to close the DNS-rebinding gap.
- Redirects, request duration, response bytes, total attempts, pages, crawl
  depth, external reachability checks and overall inspection time are bounded.
- Connections do not retain cookies, scripts are never executed, forms are
  recorded only as page facts, and login/account routes and file downloads are
  excluded from the crawl.
- Same-site HTML pages are prioritised by patient-access relevance. Important
  external destinations may receive a bounded reachability check but are never
  recursively crawled.

Default limits are configured in `api/_lib/practiceAccess/constants.js`: up to
40 HTML pages, three same-site requests at a time, 110 HTTP attempts, 16
external link checks, eight seconds per request and a 200-second crawl deadline.
The API route stops at 240 seconds and Vercel allows 300, so a partial report
can still be put together near the deadline.

## Practice validation

The matcher uses the open NHS ODS ORD API at the fixed NHS production host.
ODS requests are serialised below the published five-requests-per-second
guidance and cached.

- `Verified GP practice` requires an authoritative match: the submitted domain
  matching an active ODS website contact, or the page publishing the practice's
  ODS code with at least one other published detail agreeing.
- `Likely GP practice` requires one direct identity link to the active ODS
  record plus at least one further independent signal, a total evidence score
  above the configured threshold, and at least one GP service signal on the
  page.
- `Unable to verify` stops the crawl and offers the ODS-code fallback and
  self-verification.

Active GP practices require the expected ODS GP roles. Branch records are
checked as branches and must relate back to an appropriate active practice.
Name, postcode, telephone, published ODS code, domain and GP-service signals
are retained only as small structured facts for matching.

### Matching is deliberately permissive

ODS often holds no website contact for a genuine practice, and current practice
website templates commonly keep the postcode and telephone number off the
homepage. Requiring one authoritative signal therefore rejected a large share of
real practices, so identity is scored from several independent public signals in
`constants.js` (`MATCH_WEIGHTS` and `MATCH_THRESHOLDS`):

- an exact ODS website-contact domain match, or an ODS code published on the
  page;
- an exact postcode or telephone match, or a weaker postcode-district or
  telephone-area agreement;
- a strong, distinctive-token or partial practice-name match against the ODS
  record, with page-chrome words such as "welcome to our website" excluded so
  they cannot dilute an obvious heading match;
- a domain named after the practice;
- being the only active candidate that plausibly matches the published details;
- a practice-specific `nhs.uk` host, which only NHS organisations can hold.

Deliberate consequences of this looser matching:

- A `.co.uk` or supplier domain with agreeing details is accepted. Many genuine
  practices publish there.
- A practice trading under a name that differs from its ODS legal name reaches
  `Likely` when it shares a postcode, telephone number or distinctive word.
  The matched practice is shown in the report so a reader can check it.
- All discovery routes are tried in order of precision. A homepage publishing a
  branch or nearby postcode falls through to name search instead of stopping,
  and a stale or PCN ODS code published on the page no longer ends the
  inspection.

Discovery searches the postcode the page gives as its own address (in the
title, description or h1) first, then up to three postcodes in total, then the
practice name from the h1 and title with greetings ("Welcome to the …") and
address segments removed, because ODS name search matches a contiguous phrase.
Candidates are ranked by that cleaned name, so the right practice is chosen
from a health centre that houses several. Searches and candidate lookups are
bounded because they spend the inspection's shared request budget.


These limits are not softened, and are covered by tests:

- Inactive, non-GP, non-England and unlinked branch ODS records never pass.
- A trust signal alone never verifies anything. A verdict always needs a direct
  identity link plus a second independent signal.
- When several active practices share a name and nothing on the website locates
  it, the inspection stops and asks for the ODS code rather than guessing.
- A postcode the page merely mentions never attributes it to a differently
  named practice. Homepages give postcodes for car parks, clinics, open days,
  hubs and neighbouring practices. When the page names itself and the ODS
  record shares no word with that name or the domain, the record must match
  the page's telephone number, or the page's own-address postcode where no
  other practice shares it. Otherwise discovery continues and, failing that,
  asks for the ODS code. A user-supplied ODS code is exempt.

## Self-verification

Automated matching is best effort, so a user whose practice could not be matched
can confirm it themselves and run the inspection. They supply the practice name,
optionally an ODS code, and an explicit confirmation that the site is the
official public website of the NHS GP practice they work at or represent.

The resulting report is labelled `Self-verified by user`. It retains the
automated outcome and reason, states in its limitations that the identity was
not confirmed against NHS organisation data, and its practice name and ODS code
are the user's own values. Self-verified reports are archived but never written
to the shared public report cache, so one person's declaration is never served
to a later visitor inspecting the same domain.

Each declaration is recorded in `practiceAccessSelfVerifications` for
administrator abuse review with the submitted and resolved website, domain,
declared practice name, declared ODS code and role, the automated failure state
and reason, the inspection outcome and score, the request user-agent, and —
unlike every other store in this tool — **the raw request IP address**. The form
tells the user this before they confirm. Records are kept for 180 days
(`SELF_VERIFICATION.retentionMs`), browser access is denied in
`firestore.rules`, and the authenticated admin endpoint is the only read path.
Self-verification also consumes a dedicated per-address allowance (five per
hour) on top of the ordinary inspection limits.

The Analytics tab lists these records newest first and flags addresses that
appear more than once in the selected window.

## Criteria

`src/utils/practiceWebsite/criteria.js` is the single list of checks. It covers
every row of NHS England's *GP website benchmarking and improvement tool*
(PRN00274, May 2023) and adds checks that tool does not have.

| IDs | What they are | Scale |
| --- | --- | --- |
| `NHSE-01` to `NHSE-50` | NHS England's usability standards: 36 patient priorities and 14 practice priorities | Well, Adequate, Inadequate |
| `COMP-71` to `COMP-104` | NHS England's compliance rows | Pass, Fail |
| `CONTRACT-1` to `CONTRACT-5` | GP contract requirements newer than the NHS England tool | Pass, Fail |
| `TECH-01` to `TECH-17` | CAIP's own link, safety, accessibility-code and content checks | Pass, Fail |
| `ADVISORY-106` to `ADVISORY-115` | NHS England's optional extras | Found, Not found |

The numbers are NHS England's own item and row numbers. Row 105 is a heading.
Rows 99 and 100 have no pass or fail test there, so they are always Not
applicable. Every criterion states what each rating means, how to check it by
hand, what to do about it, and whether the practice or the website supplier can
fix it. Contains public sector information licensed under the Open Government
Licence v3.0.

## Rating rules

`audit.js` and `nhseRules.js` hold one rule per criterion. They work on a site
model (`siteModel.js`, `pageStructure.js`, `topics.js`, `observations.js`) that
knows the menu, the sections of each page, where a link sits and what it is
about. These principles matter more than any one rule:

- **A missing thing is only Inadequate when enough was read.** If the menu or
  homepage could not be read, or a link to the likely answer was not opened,
  the rating is Needs a person.
- **Nothing unrated counts as a pass.**
- **Uncertain ratings say so.** Ratings worked out from wording are marked
  provisional. Only measured facts, such as a broken link, are not.
- **Evidence is quoted.** Each finding gives the words, count or link it relied
  on and the page it came from.
- **The inspector does not see the rendered page.** Pop-ups, the phone menu and
  similar checks are left for a person.

When a rule changes, run it against a sample of real sites and read the evidence
before releasing it. Most faults found this way were false matches in plain
words, such as "travel vaccinations" counted as travel directions. Raise
`RULE_SET_VERSION` with any change to a rating. It is part of the cache key, and
a comparison between two audits warns when their versions differ.

### Accessibility code checks

Fetched HTML is parsed without executing page code. Scripts, frames, objects,
embeds, event-handler attributes and refresh instructions are removed, then
`axe-core` runs against an inert JSDOM document on up to five pages. Analysis
accepts at most 250 KiB and 2,500 elements per page and runs in an isolated
worker with a six-second limit. Colour contrast, focus, keyboard order, reflow
and tap targets cannot be tested this way, so a pass does not show that a site
meets WCAG 2.2 AA.

## Scoring

NHS England's tool has no overall score, so the report leads with its own counts
of Well, Adequate and Inadequate. `scoring.js` adds one CAIP figure, the
**progress score**, for tracking a single site over time:

- It uses only the 50 usability standards, weighted equally. Well is 1, Adequate
  is 0.5 and Inadequate is 0.
- Items waiting for a person, or not applicable, are left out and shown beside
  the score.
- At least 30 of the 50 must be rated, otherwise the site is Not scored.
- Compliance, contract, technical and optional checks never change the score.
  They have their own counts.
- A failed critical check (no appointments page, a broken online form or an
  insecure site) caps the band at Needs improvement.

The bands are Strong (85 and over), Good (70 to 84), Needs improvement (50 to
69) and Needs urgent improvement (below 50).

Version 1 scored most sites above 90. In a sample of 55 practice sites inspected
in December 2026, version 2 scores ran from 40 to 90 with a median of 77.
Version 1 and version 2 scores must not be compared. The admin dashboard
averages only the scores from the newest major version of the rules for each
practice, and version 1 report files cannot be opened.

What to fix is listed with critical faults first, then Inadequate patient
priorities, then everything else by importance.

## Reviews and re-audits

A person can rate any check, add notes, and record who reviewed the site, the
supplier, whether it was tested on a phone, and local priorities. The automatic
rating is kept beside the human one. Counts, score, actions and exports use the
human rating where there is one.

An audit (the report plus its review) is saved in the browser's local storage
under `caip-practice-website-audit-v1:<inspection id>`, and nothing in a review
is sent to CAIP. Up to 150 audits are kept. When space runs out the oldest
audits nobody has edited are removed first. Edited audits are never removed
automatically. The page says so if an audit could not be saved.

To share or keep an audit, export the JSON audit file. Anyone can open it in the
inspector to carry on, or to compare with a later one.

When the same practice is inspected again, the report lists what improved, what
got worse and what could not be compared. Practices are matched by ODS code, or
by website where there is no code. The supplier and unfinished local priorities
carry over. Ratings do not, because the site may have changed: the earlier
rating and note are shown beside each check instead. **Run a fresh check** and
**Check again** send `fresh: true`, which skips the six-hour cache but still
counts towards the limits below.

Exports are an Excel workbook in NHS England's row and column order, PDF, CSV,
JSON, print, and an action list grouped by who can fix each item. People who
look after several practices can download all saved audits as one CSV.

## Simple Surgery advert

The report ends with an advert for Simple Surgery, another product from the
maker of CAIP. It is labelled as an advert, sits after the report and is left
out of every export. Its wording must not say or suggest that the product passes
these checks. Sites built with it are inspected like any other.

## Data, caching and rate limits

Production uses the existing Firebase Admin connection for cross-instance
controls. Firestore holds only structured reports, small cached ODS responses,
expiry timestamps, HMAC identifiers, rate counters and short-lived domain
locks. It does not store full HTML, raw IP addresses, cookies, credentials or
form data. Browser access to all inspector collections is explicitly denied in
`firestore.rules`.

The default limits are 12 requests per IP in 15 minutes, 30 per hashed
IP/user-agent client in an hour, and four new crawls per domain per hour. These
allow one person to audit several practices in a sitting. Recent results are
reused for six hours for the same normalised domain and rule version, unless a
fresh check is asked for.
Local development and automated tests can use the warm-process memory store;
production fails closed for a fresh crawl if durable limits cannot be
initialised.

Configure Firestore TTL policies on the `expiresAt` field for these collections
so expired documents are removed automatically:

- `practiceAccessCache`
- `practiceAccessRateLimits`
- `practiceAccessLocks`
- `practiceAccessOdsCache`
- `practiceAccessInspections`
- `practiceAccessSelfVerifications`

CAIP has no user accounts, so saved audits stay in the browser that made them.

### Anonymous usage analytics and feedback

The browser assigns a random visitor ID in local storage and a
random session ID in session storage. These IDs let the administrator dashboard
show distinct browsers, repeat sessions, inspection completion, report viewing,
engagement, scroll milestones, section views and exports without identifying a
person. Events may include the public practice name, ODS code, website hostname,
inspection ID and aggregate report counts. They never include an account,
email address, raw IP address, full user-agent, URL query string, page contents
or free text. Raw IP addresses appear only in the separate self-verification
audit store described above, never in analytics or feedback records.

After a user has spent time with and scrolled through a report, an optional
anonymous feedback prompt records `Useful` or `Not useful`. It waits while they
are rating checks or writing notes. A response in local
storage prevents the prompt being shown again in that browser. Optional written
feedback is stored separately for administrators and must not contain patient
or personal information. It is emailed to `jason.gomez@nhs.net` through the
existing transactional email integration only when non-empty text accompanies
the rating. Rating-only responses do not generate email.

The public analytics endpoint is same-origin, JSON-only, size bounded,
allow-list validated and rate limited. Writes use Firebase Admin; browser writes
to the underlying collections are denied. For abuse control, the function uses
a process-randomised hash of the request address in a short-lived in-memory
counter. Written feedback also uses a secret-HMAC, short-lived durable rate
bucket so parallel function instances cannot multiply email notifications. The
raw address is never stored, and rate-limit identifiers are kept separately
from analytics and feedback records.
Interaction events are retained for
400 days and feedback for 730 days. Configure Firestore TTL on `expiresAt` for:

- `practiceAccessEvents`
- `practiceAccessFeedback`

The Analytics tab in the existing authenticated admin panel provides the
interaction funnel, anonymous browser/session counts, completion and engagement
rates, practice/domain breakdowns, report scores, exports and feedback. Preview
deployments without Firebase Admin use temporary per-function memory so the
public flow can be exercised; those preview records can disappear on a cold
start. Production fails closed rather than accepting non-durable analytics.

## Environment and deployment

### Local full-stack development

The inspector frontend calls the same-origin Vercel function at
`/api/practice-access-inspect`. The standard `npm run dev` command starts Vite
only, so it is suitable for isolated frontend work but cannot run a complete
inspection. To serve the SPA and API function together, run this from the
repository root:

```sh
npx vercel dev
```

Follow the Vercel CLI prompts to link the local checkout and make the required
environment variables available. Non-production runs can use the inspector's
warm-process memory store for cache, locking and rate-limit state.

Production requires:

- `FIREBASE_SERVICE_ACCOUNT` - the existing Firebase Admin service-account JSON
  or base64 value.
- `PRACTICE_ACCESS_RATE_LIMIT_SALT` - a new high-entropy secret used to HMAC
  rate-limit subjects. Generate and store it as a Vercel secret; do not expose
  it through a `VITE_` variable.

Written feedback notification uses the shared transactional email configuration
(`RESEND_API_KEY`, with `BREVO_API_KEY` as the fallback provider) documented in
[`EMAIL_PROVIDERS.md`](EMAIL_PROVIDERS.md). If delivery fails on every
configured provider, the feedback remains stored and a later retry can safely
reclaim the email; a successful delivery is not sent again for the same
feedback ID.

ODS is open access and requires no API key. Its base URL is fixed in server code
so a request cannot redirect the ODS client to an attacker-controlled service.

`vercel.json` gives `api/practice-access-inspect.js` a 300-second maximum and
cancellation support. The function applies its stricter internal deadline and
returns partial findings when individual public pages time out or fail.

## Validation commands

All external website and ODS responses are mocked in automated tests.

```sh
npm run test:unit
npm run test:ui
npm test
npm run build
```

The UI tests cover form errors, streamed stages, ODS fallback, rating a check,
saving, reopening and comparing audits, audit files, filters and exports. Server
tests cover URL and DNS safety, ODS matching, crawl limits, the rating rules on a
made-up practice site, scoring, cache and rate controls, and partial results.

## Limitations

- JavaScript-rendered content may not be visible to the inert HTML scanner.
- Authenticated or form-only third-party journeys are not opened or submitted.
- Static accessibility automation cannot assess visual/layout behaviour or
  establish full WCAG conformance.
- Ratings worked out from wording can be wrong. They are marked provisional so
  that a person checks them.
- Saved audits are lost if the browser's data is cleared. Export the audit file
  to keep one.
- Online availability requires repeated scheduled observations; one report is
  a timestamped observation only.
- ODS records do not always contain a practice website, so most genuine sites
  are `Likely` rather than `Verified`.
- Permissive matching accepts a same-postcode or name-adjacent ODS record, so a
  `Likely` practice name or ODS code can belong to a neighbouring practice. The
  matched record is always shown so a reader can check it.
- A self-verified report carries the user's own practice identity. It is not
  evidence that the website belongs to that practice.
- Because self-verification records hold an IP address, keep the site's privacy
  notice aligned with the retention period in `SELF_VERIFICATION`.
- Firestore TTL deletion is asynchronous; expired records are ignored by the
  service immediately even when physical deletion happens later.
