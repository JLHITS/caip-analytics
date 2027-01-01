/**
 * Shared NHS email address rules.
 *
 * NHS staff do not all have an @nhs.net (NHSmail) mailbox. Many organisations
 * issue addresses on their own sub-domain of the restricted nhs.uk namespace —
 * for example @stoke.nhs.uk or @uhnm.nhs.uk — and the devolved nations use
 * nhs.scot (Scotland) and hscni.net (Northern Ireland). Only NHS organisations
 * can hold names under those domains, so a sub-domain carries the same trust as
 * the bare domain and must be accepted.
 *
 * `api/_lib/nhsEmail.js` mirrors this module for the serverless functions, which
 * are bundled separately from `src/`. `tests/nhsEmail.test.js` asserts the two
 * stay in step.
 */

// A single DNS label: alphanumeric, with internal hyphens allowed.
const DNS_LABEL = '[a-z0-9](?:[a-z0-9-]*[a-z0-9])?';

// The registrable NHS domains. Everything to the left must be a sub-domain of
// one of these, so look-alikes such as nhs.uk.example.com are still rejected.
const NHS_DOMAINS = ['nhs\\.uk', 'nhs\\.net', 'nhs\\.scot', 'hscni\\.net'];

export const NHS_EMAIL_PATTERN = new RegExp(
  `^[^\\s@]+@(?:${DNS_LABEL}\\.)*(?:${NHS_DOMAINS.join('|')})$`,
  'i',
);

/** RFC 5321 caps an address at 254 characters. */
export const MAX_EMAIL_LENGTH = 254;

export const NHS_EMAIL_ERROR =
  'Please use your NHS email address (for example @nhs.net, @nhs.uk or your organisation’s nhs.uk address)';

export const NHS_EMAIL_HINT = 'NHS email required (@nhs.net, @nhs.uk or an organisation nhs.uk address).';

/** True when `value` is a usable NHS email address. */
export function isNhsEmail(value) {
  const email = String(value ?? '').trim();
  if (!email || email.length > MAX_EMAIL_LENGTH) return false;
  return NHS_EMAIL_PATTERN.test(email);
}

// Emailed CAIP analyses go only to NHSmail (@nhs.net) or an nhs.uk address,
// including organisation sub-domains such as @stoke.nhs.uk. The local part is
// limited to ordinary mailbox characters so one value can never name two
// recipients.
export const NHS_NET_OR_UK_EMAIL_PATTERN = new RegExp(
  `^[a-z0-9._%+'-]+@(?:nhs\\.net|(?:${DNS_LABEL}\\.)*nhs\\.uk)$`,
  'i',
);

export const NHS_NET_OR_UK_EMAIL_ERROR = 'Enter an @nhs.net or nhs.uk email address.';

/** True when `value` is a single @nhs.net or nhs.uk address. */
export function isNhsNetOrUkEmail(value) {
  const email = String(value ?? '').trim();
  if (!email || email.length > MAX_EMAIL_LENGTH) return false;
  return NHS_NET_OR_UK_EMAIL_PATTERN.test(email);
}

// Accounts are for NHSmail only. Plus addressing is refused so that one mailbox
// can only ever have one account.
export const NHS_NET_EMAIL_PATTERN = /^[a-z0-9](?:[a-z0-9._'-]*[a-z0-9])?@nhs\.net$/i;

export const NHS_NET_EMAIL_ERROR = 'Enter your NHS.net email address, such as name@nhs.net.';

/** True when `value` is a single @nhs.net mailbox. */
export function isNhsNetEmail(value) {
  const email = String(value ?? '').trim();
  return email.length <= MAX_EMAIL_LENGTH && NHS_NET_EMAIL_PATTERN.test(email);
}

export default {
  NHS_EMAIL_PATTERN,
  NHS_EMAIL_ERROR,
  NHS_EMAIL_HINT,
  MAX_EMAIL_LENGTH,
  isNhsEmail,
  NHS_NET_OR_UK_EMAIL_PATTERN,
  NHS_NET_OR_UK_EMAIL_ERROR,
  isNhsNetOrUkEmail,
  NHS_NET_EMAIL_PATTERN,
  NHS_NET_EMAIL_ERROR,
  isNhsNetEmail,
};
