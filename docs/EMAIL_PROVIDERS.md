# Transactional email

All outbound email goes through one wrapper, [`api/_lib/sendEmail.js`](../api/_lib/sendEmail.js).
**Resend is the primary provider and Brevo is an automatic fallback**: every
send tries Resend first, and if Resend fails for any reason — outage, quota
block, rate limit, unverified sending domain — the same message is immediately
retried through Brevo before the caller sees an error.

Neither provider needs an SDK. Both are called over their REST APIs with
`fetch`, so there is no dependency to keep in step with `package.json`.

## Environment variables

Set these in the Vercel project (Production, Preview and Development as
needed). Nothing here belongs in a `VITE_` variable — these are server-only
secrets.

| Variable | Required | Purpose |
| --- | --- | --- |
| `RESEND_API_KEY` | Yes (primary) | Resend API key, `re_...`. Its presence is what makes Resend the active provider. |
| `BREVO_API_KEY` | Recommended | Brevo API key. Kept as the fallback provider; remove it to run Resend-only. |
| `EMAIL_PROVIDER` | No | `brevo` pins Brevo ahead of Resend — an instant revert that does not require deleting the Resend key. Anything else (or unset) means Resend first. |
| `EMAIL_FROM` | No | Provider-neutral From address. Accepts `alerts@caip.app` or `CAIP Analytics <alerts@caip.app>`. |
| `EMAIL_FROM_NAME` | No | Overrides the display name parsed from `EMAIL_FROM`. |
| `RESEND_FROM_EMAIL` / `RESEND_FROM_NAME` | No | Resend-only sender override. |
| `BREVO_FROM_EMAIL` / `BREVO_FROM_NAME` | No | Brevo-only sender override. Also the fallback source for the Resend sender. |
| `APP_URL` | No | Base URL used in email links. Defaults to `https://caip.app`. |
| `EMAIL_LOG_ONLY` | No | `1` prints emails instead of sending them. The dev server sets it, so never set it in Vercel. |

If no key is set at all, `sendEmail` throws rather than silently dropping the
message.

### Sender resolution order

For Resend: `RESEND_FROM_EMAIL` → `EMAIL_FROM` → `BREVO_FROM_EMAIL` →
`alerts@caip.app`.
For Brevo: `BREVO_FROM_EMAIL` → `EMAIL_FROM` → `alerts@caip.app`.

Resend deliberately falls back to `BREVO_FROM_EMAIL`, so an existing deployment
switches over by adding `RESEND_API_KEY` alone — the From address stays exactly
as it was.

## Switching to Resend

1. Add and verify the sending domain (`caip.app`) in the Resend dashboard,
   including the DKIM and SPF records it asks for. Until the domain is
   verified, Resend answers `403 The caip.app domain is not verified` and every
   send silently falls through to Brevo.
2. Create an API key with **Sending access** and add it to Vercel as
   `RESEND_API_KEY`.
3. Leave `BREVO_API_KEY` in place so the fallback stays armed.
4. Redeploy, then send yourself a test from **Admin > News and email > Test
   emails**.

Confirm which provider actually delivered: `sendEmail` returns
`{ id, provider }`, and every fallback logs
`Resend send failed, falling back to Brevo: …` in the Vercel function logs. A
run of those lines means the Resend side needs attention even though users are
still receiving mail.

### Rolling back

Set `EMAIL_PROVIDER=brevo` and redeploy. Brevo becomes the primary and Resend
becomes the fallback; no code change or key deletion is needed.

## Sending an email from application code

```js
import { sendEmail, sendBatch, isEmailConfigured } from './_lib/sendEmail.js';

await sendEmail({
  to: 'someone@nhs.net',          // string, "Name <email>", { email, name }, or an array
  subject: 'Subject line',
  html: '<p>Body</p>',
  text: 'Body',                   // optional but improves deliverability
  replyTo: 'reporter@nhs.net',    // optional
  from: { email: 'noreply@caip.app', name: 'CAIP.app Feedback' }, // optional per-message sender
  headers: { 'List-Unsubscribe': '<https://caip.app/api/unsubscribe?token=…>' },
});
```

Address fields are normalised per provider: Resend receives
`"Name <email>"` strings, Brevo receives `{ email, name }` objects. Brevo
supports a single reply-to address, so only the first is passed there.

`sendBatch(recipients, buildMessage, options)` paces a bulk send at roughly
five emails per second (two concurrent, 400ms apart), comfortably inside the
10 requests-per-second cap that both Resend and Brevo apply. Each recipient is
retried up to three times with exponential backoff, honouring `Retry-After`
when a provider sets it; failures are collected per recipient and never abort
the run. Emails to subscribers use it through `sendMailing` in
[`api/_lib/mailings.js`](../api/_lib/mailings.js), which also remembers who has
had each one. See [EMAIL_EDITOR.md](EMAIL_EDITOR.md).

`isEmailConfigured()` reports whether any provider key is present — use it for
"is email available?" checks instead of testing a specific key.

## Emails with a code

The code for [signing in](ACCOUNTS.md#signing-in) and the one that confirms a
monthly CAIP Analysis share a design, in
[`api/_lib/codeEmail.js`](../api/_lib/codeEmail.js): the code under CAIP's logo,
then the three newest news items from the home page and the latest month of data.
The code still goes out if the news can't be read.

- **The code is not in the subject**, where it would show on a shared screen.
- **Each item links to itself** on the home page (`/?news=<id>#caip-news`).
- **It has to look right in Outlook on Windows**, which ignores rounded corners
  and background pictures, and often blocks pictures until someone allows them.
  The two pictures are in `public/email/`.

Send yourself either one from the portal's **Test emails** page.

## Emailed CAIP analyses

Users can email a CAIP Analysis from the national dashboard, either with the
**Email analysis** button on a saved report or by ticking **Email me the
analysis when it's ready** before generating one. Both call
[`api/email-analysis.js`](../api/email-analysis.js):

- Recipients must be a single `@nhs.net` or `nhs.uk` address (including
  organisation sub-domains such as `@stoke.nhs.uk`). This is narrower than the
  general NHS rule: `nhs.scot` and `hscni.net` are not accepted.
- The browser sends only the address and the practice's code. The server sends
  the analysis that the practice's page shows, with the figures it was written
  from.
- [`api/_lib/analysisEmail.js`](../api/_lib/analysisEmail.js) lays the email out
  with the same section and figure-placement rules as the page
  (`src/utils/nationalAnalysisPresentation.js`), inside the shared branded shell.
  Model output is escaped, and only links to NHS, GOV.UK and CAIP pages stay
  clickable.
- Sends are limited to 5 an hour for each recipient, 30 an hour for each network
  address and 500 a day overall (`EMAIL_LIMITS` in `api/email-analysis.js`).
  Recipients and network addresses are only stored as keyed hashes.

## Failure semantics

- A `429`, `408` or `5xx` is treated as transient and retryable; other `4xx`
  responses (bad address, blocked contact, unverified domain) are not retried
  on the same provider, but the fallback provider is still tried once.
- When every provider fails, the thrown error carries the combined message, the
  last `status`, a `retryable` flag that stays `true` if *any* provider's
  failure was transient, and `providerErrors` with the individual errors.
- A provider that times out after accepting a message is still retried on the
  fallback, so a transport-level failure can in principle deliver twice. That
  matches the pre-existing retry behaviour: a duplicate is preferable to a
  silently dropped alert.

Covered by [`tests/sendEmail.test.js`](../tests/sendEmail.test.js).
