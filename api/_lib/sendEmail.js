// Transactional email wrapper.
//
// Resend is the primary provider; Brevo (formerly Sendinblue) is kept as an
// automatic fallback, so a Resend outage, quota block or unverified-domain
// rejection still gets the message out. Both are called over their REST APIs
// via fetch — no SDK dependency required.
//
// Docs: https://resend.com/docs/api-reference/emails/send-email
//       https://developers.brevo.com/reference/sendtransacemail

import process from 'node:process';
import { noteFault } from './health/faults.js';

const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';

// Resend rejects any request that arrives without a User-Agent with a 403, and
// the serverless runtime's fetch does not reliably set one.
const USER_AGENT = 'caip-analytics (+https://caip.app)';

const DEFAULT_FROM_EMAIL = 'alerts@caip.app';
const DEFAULT_FROM_NAME = 'CAIP Analytics';

/** Strip anything that would break an address header, then trim. */
function cleanName(value) {
  const name = String(value || '').replace(/[<>",;\r\n]/g, ' ').replace(/\s+/g, ' ').trim();
  return name || null;
}

/**
 * Accepts a plain address ("alerts@caip.app"), "Name <email>" form, or an
 * already-structured { email, name } and returns { email, name }.
 */
function parseAddress(value, explicitName = null, fallbackName = null) {
  if (value && typeof value === 'object') {
    return {
      email: String(value.email || '').trim(),
      name: cleanName(explicitName || value.name || fallbackName),
    };
  }
  const raw = String(value || '').trim();
  const match = raw.match(/^\s*(.+?)\s*<\s*([^>]+)\s*>\s*$/);
  if (match) {
    return { email: match[2].trim(), name: cleanName(explicitName || match[1] || fallbackName) };
  }
  return { email: raw, name: cleanName(explicitName || fallbackName) };
}

/** Resend takes addresses as strings; Brevo takes { email, name } objects. */
function formatAddress({ email, name }) {
  return name ? `${name} <${email}>` : email;
}

function toAddressList(value) {
  if (!value) return [];
  return (Array.isArray(value) ? value : [value])
    .map(entry => parseAddress(entry))
    .filter(entry => entry.email);
}

/**
 * Returns { email, name } for the From address.
 *
 * EMAIL_FROM / EMAIL_FROM_NAME are the provider-neutral setting. The
 * RESEND_FROM_* and BREVO_FROM_* overrides exist because a sending domain may
 * be verified on one provider before the other; without them Resend inherits
 * whatever BREVO_FROM_EMAIL is already configured, so adding RESEND_API_KEY
 * alone is enough to switch providers.
 */
export function getFromAddress(provider = getProviderNames()[0]) {
  const prefix = provider === 'brevo' ? 'BREVO' : 'RESEND';
  const raw = process.env[`${prefix}_FROM_EMAIL`]
    || process.env.EMAIL_FROM
    || process.env.BREVO_FROM_EMAIL
    || DEFAULT_FROM_EMAIL;
  const name = process.env[`${prefix}_FROM_NAME`]
    || process.env.EMAIL_FROM_NAME
    || process.env.BREVO_FROM_NAME;
  return parseAddress(raw, name, DEFAULT_FROM_NAME);
}

export function getAppUrl() {
  return (process.env.APP_URL || 'https://caip.app').replace(/\/$/, '');
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Both providers answer 429 when the per-second cap is exceeded and 5xx on
 * transient faults. Both are worth retrying; a 4xx validation failure (bad
 * address, blocked contact, unverified domain) is not, so retrying it would
 * only burn the function's time budget.
 */
function isRetryableStatus(status) {
  return status === 429 || status === 408 || (status >= 500 && status < 600);
}

function providerError(label, status, detail, retryAfterHeader) {
  const error = new Error(`${label} send failed (${status}): ${detail || 'unknown error'}`);
  error.provider = label;
  error.status = status;
  error.retryable = isRetryableStatus(status);
  // Both providers may set Retry-After on 429; honour it rather than guessing.
  const retryAfter = Number.parseInt(retryAfterHeader || '', 10);
  if (Number.isFinite(retryAfter) && retryAfter > 0) error.retryAfterMs = retryAfter * 1000;
  return error;
}

async function readErrorDetail(res) {
  try {
    const data = await res.json();
    return data?.message || data?.name || data?.code || JSON.stringify(data);
  } catch {
    return await res.text().catch(() => '');
  }
}

async function sendViaResend(message) {
  const from = message.from ? parseAddress(message.from, null, DEFAULT_FROM_NAME) : getFromAddress('resend');
  const replyTo = toAddressList(message.replyTo);

  const body = {
    from: formatAddress(from),
    to: toAddressList(message.to).map(formatAddress),
    subject: message.subject,
    ...(message.html ? { html: message.html } : {}),
    ...(message.text ? { text: message.text } : {}),
    ...(replyTo.length ? { reply_to: replyTo.map(formatAddress) } : {}),
    ...(message.headers ? { headers: message.headers } : {}),
  };

  const res = await fetch(RESEND_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'User-Agent': USER_AGENT,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    throw providerError('Resend', res.status, await readErrorDetail(res), res.headers.get('retry-after'));
  }

  const data = await res.json().catch(() => ({}));
  return { id: data?.id || null, provider: 'resend' };
}

async function sendViaBrevo(message) {
  const sender = message.from ? parseAddress(message.from, null, DEFAULT_FROM_NAME) : getFromAddress('brevo');
  const replyTo = toAddressList(message.replyTo);

  const body = {
    sender: { email: sender.email, ...(sender.name ? { name: sender.name } : {}) },
    to: toAddressList(message.to).map(({ email, name }) => (name ? { email, name } : { email })),
    subject: message.subject,
    htmlContent: message.html,
    ...(message.text ? { textContent: message.text } : {}),
    // Brevo accepts a single reply-to address only.
    ...(replyTo.length
      ? { replyTo: { email: replyTo[0].email, ...(replyTo[0].name ? { name: replyTo[0].name } : {}) } }
      : {}),
    ...(message.headers ? { headers: message.headers } : {}),
  };

  const res = await fetch(BREVO_ENDPOINT, {
    method: 'POST',
    headers: {
      'api-key': process.env.BREVO_API_KEY,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    throw providerError('Brevo', res.status, await readErrorDetail(res), res.headers.get('retry-after'));
  }

  const data = await res.json().catch(() => ({}));
  return { id: data?.messageId || null, provider: 'brevo' };
}

const PROVIDERS = [
  { name: 'resend', label: 'Resend', envKey: 'RESEND_API_KEY', send: sendViaResend },
  { name: 'brevo', label: 'Brevo', envKey: 'BREVO_API_KEY', send: sendViaBrevo },
];

/**
 * Configured providers in the order they will be tried. Resend leads by
 * default; EMAIL_PROVIDER=brevo pins Brevo first, which reverts to the old
 * behaviour without having to remove the Resend key.
 */
function getProviders() {
  const configured = PROVIDERS.filter(p => process.env[p.envKey]);
  const preferred = String(process.env.EMAIL_PROVIDER || '').trim().toLowerCase();
  const index = configured.findIndex(p => p.name === preferred);
  if (index > 0) configured.unshift(configured.splice(index, 1)[0]);
  return configured;
}

/** Provider names in try order, e.g. ['resend', 'brevo']. */
export function getProviderNames() {
  return getProviders().map(p => p.name);
}

/** True when at least one provider API key is present. */
export function isEmailConfigured() {
  return isPrintingEmails() || getProviders().length > 0;
}

// `npm run dev` sets EMAIL_LOG_ONLY, so nothing sent from a developer's computer
// reaches a real inbox.
const isPrintingEmails = () => process.env.EMAIL_LOG_ONLY === '1';

function printEmail(message) {
  const to = toAddressList(message.to).map(formatAddress).join(', ');
  console.log(`\n--- Email to ${to}\nSubject: ${message.subject}\n\n${message.text || '(HTML only)'}\n---\n`);
  return { id: null, provider: 'printed' };
}

/**
 * Whether a failure is the provider's or the account's, and so worth telling an
 * administrator about (see health/checks.js). A wrong address is the message's
 * fault, and sending too fast passes.
 */
const isProviderFault = ({ status, message }) => (
  !status || status >= 500 || [401, 402, 403].includes(status) || /quota|credit/i.test(message)
);

/**
 * Collapse per-provider failures into one error. `retryable` stays true if any
 * provider's failure was transient, so a Resend rate limit still earns a retry
 * even when the Brevo fallback rejected the address outright.
 */
function aggregateError(errors) {
  if (errors.length === 1) return errors[0];
  const error = new Error(errors.map(e => e.message).join(' | '));
  error.status = errors[errors.length - 1].status;
  error.retryable = errors.some(e => e.retryable !== false);
  const waits = errors.map(e => e.retryAfterMs).filter(Boolean);
  if (waits.length) error.retryAfterMs = Math.min(...waits);
  error.providerErrors = errors;
  return error;
}

/**
 * Send a single email, falling back through every configured provider in turn.
 * Returns { id, provider } on success, or throws with `status`, `retryable`
 * and `retryAfterMs` so callers can back off rather than give up on a
 * recipient.
 *
 * Accepts { to, subject, html, text, headers, replyTo, from }. `to` and
 * `replyTo` take a plain address, "Name <email>", { email, name }, or an array
 * of those; `from` defaults to the configured sender for the active provider.
 *
 * A provider that times out after accepting the message is still retried on the
 * fallback, so a transport-level failure can in principle deliver twice. That
 * is the same trade-off the retry loop below already makes, and a duplicate is
 * preferable to a silently dropped alert.
 */
export async function sendEmail(message) {
  if (isPrintingEmails()) return printEmail(message);
  const providers = getProviders();
  if (!providers.length) {
    throw new Error('No email provider configured. Set RESEND_API_KEY (preferred) or BREVO_API_KEY.');
  }

  const errors = [];
  for (let i = 0; i < providers.length; i += 1) {
    try {
      return await providers[i].send(message);
    } catch (err) {
      errors.push(err);
      if (isProviderFault(err)) await noteFault(`email:${providers[i].name}`, err.message);
      if (i < providers.length - 1) {
        console.error(`${providers[i].label} send failed, falling back to ${providers[i + 1].label}: ${err.message}`);
      }
    }
  }
  throw aggregateError(errors);
}

/**
 * Send one email with bounded retries on rate limits and transient faults.
 * Every attempt walks the full provider chain, so a retry can land on either
 * provider. Network errors (no response at all) are treated as retryable too.
 */
async function sendWithRetry(message, { maxAttempts, backoffMs }) {
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await sendEmail(message);
    } catch (err) {
      lastError = err;
      const retryable = err.retryable !== false;
      if (!retryable || attempt === maxAttempts) break;
      // Exponential backoff, unless a provider told us exactly how long to wait.
      const wait = err.retryAfterMs || backoffMs * (2 ** (attempt - 1));
      await sleep(wait);
    }
  }
  throw lastError;
}

/**
 * Send many emails in small staggered batches so a large subscriber list stays
 * inside the provider rate limit (10 req/sec on both Resend and Brevo) and
 * every recipient actually gets delivered.
 *
 * Defaults to 2 concurrent sends with a 400ms gap — roughly 5 emails/second,
 * comfortably under the cap while still clearing ~1,200 recipients inside a
 * 300s function budget. Individual failures are captured, never fatal, and each
 * one is retried up to `maxAttempts` times before being recorded.
 *
 * Returns { sent, failed, failures: [{email, error}] }.
 */
export async function sendBatch(recipients, buildMessage, {
  concurrency = 2,
  delayMs = 400,
  maxAttempts = 3,
  backoffMs = 1000,
  onProgress,
} = {}) {
  const sent = [];
  const failures = [];

  for (let i = 0; i < recipients.length; i += concurrency) {
    const slice = recipients.slice(i, i + concurrency);
    await Promise.all(slice.map(async r => {
      try {
        await sendWithRetry(buildMessage(r), { maxAttempts, backoffMs });
        sent.push(r.email);
      } catch (err) {
        failures.push({ email: r.email, error: err.message });
      }
    }));

    if (typeof onProgress === 'function') {
      onProgress({ processed: Math.min(i + concurrency, recipients.length), total: recipients.length });
    }

    if (i + concurrency < recipients.length) {
      await sleep(delayMs);
    }
  }

  return { sent: sent.length, failed: failures.length, failures };
}
