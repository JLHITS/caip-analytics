# Accounts and access

Anyone with an NHS.net email address can have a CAIP account. There are no passwords: each time, CAIP emails a six-digit code.

- [Signing in](#signing-in)
- [What needs an account](#what-needs-an-account)
- [Administrators](#administrators)
- [Working on the code](#working-on-the-code)

## Signing in

1. Enter an NHS.net address.
2. Enter the code that arrives by email.
3. The first time only, give a full name and choose an organisation. This registers the account.

Practices, PCNs and ICBs are chosen from the list in the national data. Anyone who works somewhere else types its name.

People stay signed in on that device for 14 days, then need a new code. From the **Account** button they can change their details, see where they are signed in, sign out everywhere or delete their account.

Only addresses ending in `@nhs.net` can sign in. This is narrower than the monthly CAIP Analysis, which can also be sent to `nhs.uk` addresses.

### If someone can’t sign in

| What happens | What to do |
| --- | --- |
| No email arrives | Look in Junk and in NHSmail’s quarantine. Send them a **Sign-in code** from the [Test emails](https://caip.app/admin/test-emails) page, which says if the email service refused it |
| “Too many codes have been requested” | Use the last code, or wait. Each address can ask for 8 codes an hour and 25 a day |
| “That code has expired or has been used” | Ask for a new one. A code lasts 10 minutes and works once |
| “That code isn’t right, and it can’t be tried again” | Ask for a new one. Each code can be tried five times |
| “This account can’t sign in to CAIP” | It has been blocked. **Unblock** it on the [People](https://caip.app/admin/people) page |

## What needs an account

| | Who can use it |
| --- | --- |
| National Demand & Capacity, CAIP Analyses, monthly emails, guides, news and the game | Everyone, without signing in |
| QOF Compass, Practice Website Inspector, Triage Analysis, Follow-up Rates, GSF Report, Local Demand & Capacity | People who have registered |
| Shared dashboards and comparisons made with those tools | People who have registered |
| The admin portal, SystmOne Report Maker and SystmOne Template Creator | Administrators |

## Administrators

Administrators sign in at [caip.app/admin](https://caip.app/admin), in the same way as anyone else. They can use every part of the portal, and are emailed about problems with CAIP, new national data and testimonials.

One of them is the **owner**, who decides who the others are. On the **People** page:

- **Give someone admin access** takes any NHS.net address, whether or not the person has used CAIP.
- **Remove admin** takes the access away at once. The person can still use the practice tools.
- **Block** signs someone out everywhere and stops them signing in. If they were an administrator, they no longer are.
- **Delete** removes the account and its details. The person can register again.

Administrators can block or delete people who are not administrators. Only the owner can change an administrator, and nobody can change the owner. Each change is listed in the **Activity log**.

### Changing the owner

There is always one owner, and the portal cannot change who it is. If the owner is leaving the NHS, do this before their NHS.net address closes:

1. Give the new owner admin access and ask them to sign in once.
2. In Vercel open **Storage**, choose `caip-analytics` and press **Open in Neon**.
3. Run this in Neon’s **SQL Editor**, with the new owner’s address. If the address is not an administrator’s, nothing changes.

```sql
DO $$
DECLARE
  new_owner text := 'new.owner@nhs.net';
BEGIN
  UPDATE app.users SET role = 'admin' WHERE role = 'owner';
  UPDATE app.users SET role = 'owner' WHERE email = new_owner AND role = 'admin';
  IF NOT FOUND THEN RAISE EXCEPTION '% is not an administrator', new_owner; END IF;
END $$;
```

## Working on the code

| Part | Where |
| --- | --- |
| Signing in, registering, signing out, devices, deleting an account | `api/account.js` |
| Codes, sessions, and the rules about who may do what | `api/_lib/auth/` |
| The email with the code | `api/_lib/codeEmail.js` |
| The screens | `src/components/account/` |
| Who is signed in, for the browser | `src/utils/account.js` |
| The People page | `src/components/admin/sections/People.jsx`, `api/admin/people.js` |
| The organisations to choose from | `api/_lib/national/organisations.js`, served as `/data/organisations.json` |
| Tables | `app.users`, `app.sessions`, `app.sign_in_codes`, `app.rate_limits` |

To sign in on your own computer, use any NHS.net address: the code is printed in the terminal. The owner is the address in `db/migrations/0001_foundation.sql`.

### How it is kept safe

- **Codes** are stored only as a hash, made with `CRON_SECRET`. Changing that secret voids codes already sent, but nobody is signed out.
- **Each try is counted before the code is compared**, so a code can never be tried more than five times, however fast the guesses arrive. If someone keeps entering wrong codes for an administrator, administrators are emailed.
- **The email has no sign-in link.** NHSmail’s security scanners open links, which would use them up.
- **A sign-in** is a random value in a cookie that page scripts cannot read. The database holds only its hash. It ends after 14 days, when the person signs out, or when they are blocked.
- **The `caip-signed-in` cookie and what the browser remembers** only save time when a page opens. The server decides what someone may do, every time.
- **Requests that change something** are refused unless they come from CAIP’s own pages.

### Protecting an address on the server

Start the function with a guard. It sends the refusal itself:

```js
const person = await requireRegistered(req, res);   // or requireAdmin, or requireOwner
if (!person) return;
```

In the browser, call it with `callPrivateApi(path, body)` from `src/utils/account.js`. If the sign-in has ended, the page asks for a new one.

### Putting a tool behind sign-in

Everything in `src/App.jsx` except National Demand & Capacity asks for a sign-in, so a new practice tool does too:

1. Add it to `src/components/ui/practiceTools.js`. Its `dataSource` must not be `national`.
2. Show it only when `registered` is true. If people could lose work in it, keep it inside the block that starts `{opened && !linkedShareId && (`, which hides the tool, rather than closing it, if a sign-in ends while it is open.
3. If it has an address of its own on the server, use `requireRegistered` there.

QOF Compass, Triage Analysis, Follow-up Rates, GSF Report and Local Demand & Capacity work in the browser, on public data or on files that never leave the computer, so only the page asks for a sign-in. The server checks it for website inspections, shared dashboards and comparisons.
