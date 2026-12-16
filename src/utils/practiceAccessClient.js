const INSPECTION_ENDPOINT = '/api/practice-access-inspect';
const MAX_STREAM_BUFFER_BYTES = 12 * 1024 * 1024;

const PRIVATE_IPV4_PATTERNS = [
  /^0\./,
  /^10\./,
  /^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
  /^127\./,
  /^169\.254\./,
  /^172\.(?:1[6-9]|2\d|3[01])\./,
  /^192\.0\.0\./,
  /^192\.0\.2\./,
  /^192\.168\./,
  /^198\.(?:1[89])\./,
  /^198\.51\.100\./,
  /^203\.0\.113\./,
  /^(?:22[4-9]|23\d)\./,
  /^(?:24\d|25[0-5])\./,
];

const isIpv4Address = (hostname) => {
  const parts = hostname.split('.');
  return parts.length === 4 && parts.every((part) => (
    /^\d{1,3}$/.test(part) && Number(part) >= 0 && Number(part) <= 255
  ));
};

const isUnsafeLiteralHostname = (rawHostname) => {
  const hostname = String(rawHostname || '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');

  if (!hostname) return true;
  if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local')) {
    return true;
  }

  if (isIpv4Address(hostname)) {
    return PRIVATE_IPV4_PATTERNS.some((pattern) => pattern.test(hostname));
  }

  if (hostname.includes(':')) {
    return (
      hostname === '::'
      || hostname === '::1'
      || hostname.startsWith('fe80:')
      || hostname.startsWith('fc')
      || hostname.startsWith('fd')
      || hostname.startsWith('::ffff:127.')
      || hostname.startsWith('::ffff:10.')
      || hostname.startsWith('::ffff:192.168.')
    );
  }

  return false;
};

export class PracticeAccessClientError extends Error {
  constructor(message, { code = 'inspection_failed', status = 0, retryable = false } = {}) {
    super(message);
    this.name = 'PracticeAccessClientError';
    this.code = code;
    this.status = status;
    this.retryable = retryable === true;
  }
}

/**
 * Apply only browser-friendly validation here. The API repeats validation and
 * performs DNS-aware SSRF checks before making any outbound request.
 */
export function validatePracticeWebsiteInput(value) {
  const submitted = String(value || '').trim();
  if (!submitted) {
    return { valid: false, error: 'Enter your GP practice website.' };
  }

  const hasCompleteScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(submitted);
  if (/^[a-z][a-z\d+.-]*:/i.test(submitted) && !hasCompleteScheme) {
    return { valid: false, error: 'Enter a valid website address, including both slashes after HTTP or HTTPS.' };
  }

  const candidate = hasCompleteScheme
    ? submitted
    : `https://${submitted}`;

  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return { valid: false, error: 'Enter a valid website address, such as www.example.nhs.uk.' };
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return { valid: false, error: 'The website address must use HTTP or HTTPS.' };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, error: 'Website addresses containing sign-in details cannot be inspected.' };
  }
  if (isUnsafeLiteralHostname(parsed.hostname)) {
    return { valid: false, error: 'Local, private and internal network addresses cannot be inspected.' };
  }
  if (!parsed.hostname.includes('.') && !parsed.hostname.includes(':') && !isIpv4Address(parsed.hostname)) {
    return { valid: false, error: 'Enter a public website address with a complete domain name.' };
  }

  return {
    valid: true,
    submitted,
    normalizedForDisplay: parsed.toString(),
  };
}

export function validateOdsCode(value) {
  const odsCode = String(value || '').trim().toUpperCase();
  if (!odsCode) return { valid: true, odsCode: '' };
  if (!/^[A-Z0-9]{3,10}$/.test(odsCode)) {
    return { valid: false, error: 'Enter a valid ODS code using 3 to 10 letters or numbers.' };
  }
  return { valid: true, odsCode };
}

const parseLine = (line, responseStatus) => {
  let event;
  try {
    event = JSON.parse(line);
  } catch {
    throw new PracticeAccessClientError(
      'The inspection service returned an unreadable response. Please try again.',
      { code: 'invalid_response', status: responseStatus },
    );
  }

  if (!event || typeof event !== 'object') {
    throw new PracticeAccessClientError(
      'The inspection service returned an incomplete response. Please try again.',
      { code: 'invalid_response', status: responseStatus },
    );
  }
  return event;
};

const handleEvent = (event, state, onProgress, responseStatus) => {
  if (event.type === 'progress' && event.stage && typeof event.stage === 'object') {
    onProgress?.(event.stage);
    return;
  }

  if (event.type === 'result' && event.report && typeof event.report === 'object') {
    state.report = event.report;
    return;
  }

  // Validation, rate-limit and availability failures can be returned as a
  // compact JSON object before the NDJSON stream starts. Once streaming has
  // begun, the same fields arrive on a typed error event.
  if (event.type === 'error' || (!event.type && event.error)) {
    const streamedError = event.error;
    const message = typeof streamedError === 'string'
      ? streamedError
      : streamedError?.message || streamedError?.error || 'The inspection could not be completed. Please try again.';
    const code = event.code || (typeof streamedError === 'object' ? streamedError?.code : '') || 'inspection_failed';
    const eventStatus = Number(event.status);
    throw new PracticeAccessClientError(
      String(message),
      {
        code: String(code),
        status: Number.isInteger(eventStatus) && eventStatus >= 100 && eventStatus <= 599
          ? eventStatus
          : responseStatus,
        retryable: event.retryable === true
          || (typeof streamedError === 'object' && streamedError?.retryable === true),
      },
    );
  }
};

async function readNdjsonResponse(response, onProgress) {
  const state = { report: null };

  if (!response.body?.getReader) {
    const text = await response.text();
    if (text.length > MAX_STREAM_BUFFER_BYTES) {
      throw new PracticeAccessClientError('The inspection response was unexpectedly large.', {
        code: 'response_too_large',
        status: response.status,
      });
    }

    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      handleEvent(parseLine(line, response.status), state, onProgress, response.status);
    }
    return state.report;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let receivedBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    receivedBytes += value?.byteLength || 0;
    if (receivedBytes > MAX_STREAM_BUFFER_BYTES) {
      await reader.cancel('Response too large').catch(() => {});
      throw new PracticeAccessClientError('The inspection response was unexpectedly large.', {
        code: 'response_too_large',
        status: response.status,
      });
    }

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      handleEvent(parseLine(line, response.status), state, onProgress, response.status);
    }
  }

  buffer += decoder.decode();
  if (buffer.trim()) {
    handleEvent(parseLine(buffer.trim(), response.status), state, onProgress, response.status);
  }

  return state.report;
}

export const SELF_VERIFICATION_LIMITS = Object.freeze({
  maxPracticeNameLength: 160,
  minPracticeNameLength: 3,
  maxRoleLength: 80,
});

export function validateSelfVerification(declaration) {
  if (!declaration) return { valid: true, selfVerification: null };
  // Reported in the order the fields appear in the form.
  const practiceName = String(declaration.practiceName || '').replace(/\s+/g, ' ').trim();
  if (practiceName.length < SELF_VERIFICATION_LIMITS.minPracticeNameLength) {
    return { valid: false, error: 'Enter the name of the practice you are confirming.' };
  }
  if (declaration.confirmed !== true) {
    return { valid: false, error: 'Confirm that this is your practice website before continuing.' };
  }
  const odsValidation = validateOdsCode(declaration.odsCode || '');
  if (!odsValidation.valid) return { valid: false, error: odsValidation.error };
  return {
    valid: true,
    selfVerification: {
      confirmed: true,
      practiceName: practiceName.slice(0, SELF_VERIFICATION_LIMITS.maxPracticeNameLength),
      ...(odsValidation.odsCode ? { odsCode: odsValidation.odsCode } : {}),
      ...(declaration.role
        ? { role: String(declaration.role).trim().slice(0, SELF_VERIFICATION_LIMITS.maxRoleLength) }
        : {}),
    },
  };
}

export async function inspectPracticeWebsite({
  url,
  odsCode = '',
  selfVerification = null,
  fresh = false,
  signal,
  onProgress,
} = {}) {
  const urlValidation = validatePracticeWebsiteInput(url);
  if (!urlValidation.valid) {
    throw new PracticeAccessClientError(urlValidation.error, { code: 'invalid_url', status: 400 });
  }

  const odsValidation = validateOdsCode(odsCode);
  if (!odsValidation.valid) {
    throw new PracticeAccessClientError(odsValidation.error, { code: 'invalid_ods_code', status: 400 });
  }

  const selfValidation = validateSelfVerification(selfVerification);
  if (!selfValidation.valid) {
    throw new PracticeAccessClientError(selfValidation.error, {
      code: 'invalid_self_verification', status: 400,
    });
  }

  const response = await fetch(INSPECTION_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/x-ndjson',
    },
    body: JSON.stringify({
      url: urlValidation.submitted,
      ...(odsValidation.odsCode ? { odsCode: odsValidation.odsCode } : {}),
      ...(selfValidation.selfVerification ? { selfVerification: selfValidation.selfVerification } : {}),
      ...(fresh ? { fresh: true } : {}),
    }),
    signal,
  });

  const report = await readNdjsonResponse(response, onProgress);
  if (report) return report;

  if (!response.ok) {
    throw new PracticeAccessClientError(
      response.status === 429
        ? 'Too many inspections have been requested. Please wait a little while and try again.'
        : 'The inspection service could not complete this request. Please try again.',
      {
        code: response.status === 429 ? 'rate_limited' : 'inspection_failed',
        status: response.status,
        retryable: response.status === 429 || response.status >= 500,
      },
    );
  }

  throw new PracticeAccessClientError(
    'The inspection service finished without returning a report. Please try again.',
    { code: 'missing_report', status: response.status },
  );
}
