// Brevo (formerly Sendinblue) transactional email wrapper.
// Uses Brevo's REST API directly via fetch — no SDK dependency required.
// Docs: https://developers.brevo.com/reference/sendtransacemail

const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';

function getApiKey() {
  const apiKey = process.env.BREVO_API_KEY;
  if (!apiKey) throw new Error('BREVO_API_KEY env var is not set.');
  return apiKey;
}

/**
 * Returns { email, name } for the From address.
 * Accepts BREVO_FROM_EMAIL as either a plain email ("alerts@caip.app")
 * or in "Name <email>" form. BREVO_FROM_NAME overrides the parsed name.
 */
export function getFromAddress() {
  const raw = process.env.BREVO_FROM_EMAIL || 'alerts@caip.app';
  const explicitName = process.env.BREVO_FROM_NAME;
  const match = raw.match(/^\s*(.+?)\s*<\s*([^>]+)\s*>\s*$/);
  if (match) {
    return { name: explicitName || match[1], email: match[2] };
  }
  return { name: explicitName || 'CAIP Analytics', email: raw.trim() };
}

export function getAppUrl() {
  return (process.env.APP_URL || 'https://caip.app').replace(/\/$/, '');
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Brevo answers 429 when the per-second cap is exceeded and 5xx on transient
 * faults. Both are worth retrying; a 400 (bad address, blocked contact) is not,
 * so retrying it would only burn the function's time budget.
 */
function isRetryableStatus(status) {
  return status === 429 || status === 408 || (status >= 500 && status < 600);
}

/**
 * Send a single email via Brevo's transactional API.
 * Returns { id } on success or throws on failure. Thrown errors carry `status`
 * and `retryable` so callers can back off rather than give up on a recipient.
 */
export async function sendEmail({ to, subject, html, text, headers }) {
  const sender = getFromAddress();
  const recipients = (Array.isArray(to) ? to : [to]).map(addr =>
    typeof addr === 'string' ? { email: addr } : addr
  );

  const body = {
    sender,
    to: recipients,
    subject,
    htmlContent: html,
    ...(text ? { textContent: text } : {}),
    ...(headers ? { headers } : {}),
  };

  const res = await fetch(BREVO_ENDPOINT, {
    method: 'POST',
    headers: {
      'api-key': getApiKey(),
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    let detail = '';
    try {
      const data = await res.json();
      detail = data?.message || data?.code || JSON.stringify(data);
    } catch {
      detail = await res.text().catch(() => '');
    }
    const error = new Error(`Brevo send failed (${res.status}): ${detail || 'unknown error'}`);
    error.status = res.status;
    error.retryable = isRetryableStatus(res.status);
    // Brevo sets Retry-After on 429; honour it rather than guessing.
    const retryAfter = Number.parseInt(res.headers.get('retry-after') || '', 10);
    if (Number.isFinite(retryAfter) && retryAfter > 0) error.retryAfterMs = retryAfter * 1000;
    throw error;
  }

  const data = await res.json().catch(() => ({}));
  return { id: data?.messageId || null };
}

/**
 * Send one email with bounded retries on rate limits and transient faults.
 * Network errors (no response at all) are treated as retryable too.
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
      // Exponential backoff, unless Brevo told us exactly how long to wait.
      const wait = err.retryAfterMs || backoffMs * (2 ** (attempt - 1));
      await sleep(wait);
    }
  }
  throw lastError;
}

/**
 * Send many emails in small staggered batches so a large subscriber list stays
 * inside Brevo's rate limit (10 req/sec on transactional) and every recipient
 * actually gets delivered.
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
