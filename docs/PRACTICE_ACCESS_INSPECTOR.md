# Practice Access Inspector

Practice Access Inspector is a public-web review tool for NHS GP practices in
England. It validates a submitted practice website against NHS Organisation
Data Service (ODS) evidence, safely checks a bounded set of public pages, and
returns deterministic, evidence-backed improvement findings.

It never signs in, submits a form, enters patient details, creates an
appointment, or sends a request to a practice. The report is a CAIP improvement
indicator, not an NHS England, ICB, CQC, legal, contractual or regulatory
assessment.

## Request flow

The React client posts the website and optional ODS code to
`/api/practice-access-inspect`. The Vercel function streams newline-delimited
JSON events so the interface only shows stages that the server has actually
reached:

1. Open website
2. Verify practice
3. Inspect public pages (including static accessibility checks)
4. Analyse access
5. Prepare report

An inspection is stopped before the crawl when the site cannot be matched to an
active GP practice or branch. The user can correct the address, retry with an
ODS code, or self-verify the practice themselves. A valid but unrelated ODS code
does not unlock the crawl.

The server keeps the engine under `api/_lib/practiceAccess/`, split into URL and
network safety, ODS access, page parsing, crawl discovery, accessibility,
versioned audit rules, scoring, reporting, and storage/rate controls. The
frontend is isolated under `src/components/practice-access/` with reusable
client and export helpers in `src/utils/`.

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

Default limits are configured in `api/_lib/practiceAccess/constants.js`. The
initial release allows up to 20 relevant HTML pages, three same-site requests
at a time, roughly 30 total HTTP attempts, eight seconds per individual
request, and a 150-second internal deadline. Vercel allows the route up to 300
seconds so a partial report can still be assembled cleanly near the deadline.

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

## Accessibility and audit rules

Fetched HTML is parsed without executing page code. Before accessibility
analysis, scripts, frames, objects, embeds, event-handler attributes and refresh
instructions are removed. `axe-core` runs against an inert JSDOM document for
structural rules such as names, labels, language, landmarks and alternative
text.

To keep this work bounded on hostile or unusually complex pages, accessibility
analysis accepts at most 250 KiB and 2,500 elements per page. JSDOM and
`axe-core` execute in an isolated worker with a six-second end-to-end limit;
the worker is terminated on timeout and the check is reported as unable to
test rather than holding the API process open.

Static automation cannot prove WCAG 2.2 AA. Colour contrast, visual focus,
keyboard order, responsive reflow, tap targets, overlays, JavaScript-only menus
and third-party/authenticated journeys are explicitly returned as manual review
or unable to test. A single observation of an online consultation route never
claims availability throughout core hours; the report records the Europe/
London observation time and calls for repeated testing.

Every deterministic check has a stable ID and rule-set version and returns one
of: Good, Needs attention, Significant issue, Manual review, Unable to test, or
Not applicable. Evidence is a short excerpt, status, rule result or link target;
complete page HTML is never returned or persisted.

The initial rules are versioned independently from the tool. Any material rule
or scoring correction increments that version, which also invalidates cached
reports created by the previous rules.

## Scoring

Scoring configuration is centralised with the rule definitions rather than
embedded in the UI. The ten category weights total 100. Detected issues are
penalised by status and patient-impact importance, while Manual review, Unable
to test and Not applicable are neutral. Category caps ensure a large collection
of minor technical observations cannot outweigh a serious access or urgent-care
failure.

The overall score is clamped to 0-100 and labelled:

- 85-100: Strong
- 70-84: Generally good
- 50-69: Improvement needed
- Below 50: Significant access concerns

The headline score and band are shown only when the automated evidence covers
at least half of the applicable checks, scored categories represent at least
70% of the configured category weight, and access routes, urgent/out-of-hours
information and digital inclusion all have a scored result. Otherwise the
category results and manual-review findings remain available, but the headline
is shown as not scored. Manual review, unable-to-test and not-applicable results
remain neutral rather than becoming automatic failures.

The deterministic executive summary, positive findings and priority actions
are derived only from structured findings. Crawled text is not sent to the
existing AI endpoint.

## Data, caching and rate limits

Production uses the existing Firebase Admin connection for cross-instance
controls. Firestore holds only structured reports, small cached ODS responses,
expiry timestamps, HMAC identifiers, rate counters and short-lived domain
locks. It does not store full HTML, raw IP addresses, cookies, credentials or
form data. Browser access to all inspector collections is explicitly denied in
`firestore.rules`.

The default limits are five requests per IP in 15 minutes, ten per hashed
IP/user-agent client in an hour, and two fresh crawls per domain per hour.
Recent results are reused for the same normalised domain and rule version.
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

There is no general end-user account surface in CAIP today, so personal recent
inspection history is intentionally deferred. Completed reports remain in the
current browser state and can be exported.

### Anonymous usage analytics and feedback

The browser assigns a random Practice Access visitor ID in local storage and a
random session ID in session storage. These IDs let the administrator dashboard
show distinct browsers, repeat sessions, inspection completion, report viewing,
engagement, scroll milestones, section views and exports without identifying a
person. Events may include the public practice name, ODS code, website hostname,
inspection ID and aggregate report counts. They never include an account,
email address, raw IP address, full user-agent, URL query string, page contents
or free text. Raw IP addresses appear only in the separate self-verification
audit store described above, never in analytics or feedback records.

After a user has spent time with and scrolled through a report, an optional
anonymous feedback prompt records `Useful` or `Not useful`. A response in local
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

The UI tests cover form errors, real streamed stage updates, ODS fallback,
success/partial/error-and-retry states, filtering, accessible labels and export
controls. Server tests cover URL/DNS safety, redirects and response limits, ODS
matching, crawl boundaries, audit rule contracts, scoring, cache/rate controls,
partial results and response schemas.

## First-release limitations

- JavaScript-rendered content may not be visible to the inert HTML scanner.
- Authenticated or form-only third-party journeys are not opened or submitted.
- Static accessibility automation cannot assess visual/layout behaviour or
  establish full WCAG conformance.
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
