import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import ipaddr from 'ipaddr.js';
import { UrlSafetyError } from './errors.js';

const BLOCKED_HOSTS = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata',
  'metadata.google.internal',
  'instance-data',
]);

const BLOCKED_SUFFIXES = [
  '.localhost', '.local', '.internal', '.intranet', '.lan', '.home', '.test', '.invalid', '.example',
];

const TRACKING_PARAMS = new Set([
  'fbclid', 'gclid', 'dclid', 'msclkid', 'mc_cid', 'mc_eid', '_hsenc', '_hsmi', 'ref', 'referrer',
]);

const BLOCKED_CRAWL_EXTENSIONS = /\.(?:7z|avi|bmp|csv|docx?|exe|gif|gz|ico|jpe?g|mov|mp3|mp4|odt|pdf|png|pptx?|rar|svg|tar|tiff?|webp|xlsx?|xml|zip)$/i;
const AUTH_PATH_PATTERN = /(?:^|\/)(?:admin|auth|account|my-account|portal|patient-access|oauth|sso|secure|login|log-in|signin|sign-in|logout|log-out|register-account|reset-password|activate|session|token|delete|remove|unsubscribe)(?:[./_-]|\/|$)/i;
const SENSITIVE_QUERY_PATTERN = /^(?:access_?token|auth|authentication|delete|logout|nonce|password|remove|session|session_?id|token)$/i;
const SENSITIVE_QUERY_VALUE_PATTERN = /^(?:delete|logout|remove|signout|unsubscribe)$/i;

const abortError = () => new DOMException('The operation was aborted.', 'AbortError');

export function normalizeHostname(hostname) {
  return String(hostname || '').trim().toLowerCase().replace(/\.$/, '').replace(/^\[|\]$/g, '');
}

export function canonicalWebsiteHost(hostname) {
  return normalizeHostname(hostname).replace(/^www\./, '');
}

export function validateHostnameSyntax(hostname) {
  const normalized = normalizeHostname(hostname);
  if (!normalized || normalized.length > 253) {
    throw new UrlSafetyError('Enter a valid website address.', 'invalid_url');
  }
  if (BLOCKED_HOSTS.has(normalized) || BLOCKED_SUFFIXES.some((suffix) => normalized.endsWith(suffix))) {
    throw new UrlSafetyError('Local, private and internal network addresses cannot be inspected.');
  }
  if (normalized.includes('%')) {
    throw new UrlSafetyError('IPv6 zone identifiers cannot be inspected.');
  }
  if (!isIP(normalized) && !normalized.includes('.')) {
    throw new UrlSafetyError('Enter a public website address with a complete domain name.', 'invalid_url');
  }
  return normalized;
}

export function isPublicIp(address) {
  try {
    let parsed = ipaddr.parse(normalizeHostname(address));
    if (parsed.kind() === 'ipv6' && parsed.isIPv4MappedAddress()) {
      parsed = parsed.toIPv4Address();
    }
    return parsed.range() === 'unicast';
  } catch {
    return false;
  }
}

export function normalizeIp(address) {
  try {
    let parsed = ipaddr.parse(normalizeHostname(address));
    if (parsed.kind() === 'ipv6' && parsed.isIPv4MappedAddress()) parsed = parsed.toIPv4Address();
    return parsed.toNormalizedString();
  } catch {
    return '';
  }
}

export function normalizeSubmittedUrl(raw, {
  stripTracking = true,
  allowSensitivePath = false,
  allowDocumentPath = false,
} = {}) {
  const submitted = String(raw || '').trim();
  if (!submitted || submitted.length > 2048) {
    throw new UrlSafetyError('Enter a valid GP practice website address.', 'invalid_url');
  }

  const candidate = /^[a-z][a-z\d+.-]*:\/\//i.test(submitted) ? submitted : `https://${submitted}`;
  let url;
  try {
    url = new URL(candidate);
  } catch {
    throw new UrlSafetyError('Enter a valid website address, such as www.example.nhs.uk.', 'invalid_url');
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new UrlSafetyError('The website address must use HTTP or HTTPS.', 'invalid_scheme');
  }
  if (url.username || url.password) {
    throw new UrlSafetyError('Website addresses containing sign-in details cannot be inspected.', 'url_credentials');
  }
  if (url.port) {
    throw new UrlSafetyError('Only standard public website ports can be inspected.', 'unsafe_port');
  }

  validateHostnameSyntax(url.hostname);
  url.hostname = normalizeHostname(url.hostname);
  url.hash = '';

  const allowedDiscoveryDocument = allowDocumentPath && /\.xml$/i.test(url.pathname);
  if (!allowSensitivePath && !allowedDiscoveryDocument && BLOCKED_CRAWL_EXTENSIONS.test(url.pathname)) {
    throw new UrlSafetyError('Document, media and download addresses cannot be inspected as website pages.', 'unsupported_page_path');
  }
  if (!allowSensitivePath && (AUTH_PATH_PATTERN.test(url.pathname) || [...url.searchParams].some(([key, value]) => (
    SENSITIVE_QUERY_PATTERN.test(key) || SENSITIVE_QUERY_VALUE_PATTERN.test(value)
  )))) {
    throw new UrlSafetyError('Sign-in, account and state-changing website addresses cannot be inspected.', 'sensitive_url');
  }

  if (stripTracking) {
    for (const key of [...url.searchParams.keys()]) {
      if (key.toLowerCase().startsWith('utm_') || TRACKING_PARAMS.has(key.toLowerCase())) {
        url.searchParams.delete(key);
      }
    }
  }

  return url;
}

export async function resolvePublicAddresses(hostname, {
  lookup = dnsLookup,
  signal,
  timeoutMs = 3_000,
} = {}) {
  const host = validateHostnameSyntax(hostname);
  if (signal?.aborted) throw signal.reason || abortError();

  if (isIP(host)) {
    if (!isPublicIp(host)) {
      throw new UrlSafetyError('Local, private and internal network addresses cannot be inspected.');
    }
    return [{ address: normalizeIp(host), family: isIP(host) }];
  }

  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new UrlSafetyError('The website address could not be resolved in time.', 'dns_timeout')), timeoutMs);
    timer.unref?.();
  });
  const onAbort = () => abortReject?.(signal.reason || abortError());
  let abortReject;
  const aborted = new Promise((_, reject) => {
    abortReject = reject;
    signal?.addEventListener('abort', onAbort, { once: true });
  });

  let answers;
  try {
    answers = await Promise.race([
      Promise.resolve(lookup(host, { all: true, verbatim: true })),
      timeout,
      ...(signal ? [aborted] : []),
    ]);
  } catch (error) {
    if (error instanceof UrlSafetyError || error?.name === 'AbortError') throw error;
    throw new UrlSafetyError('The website address could not be resolved.', 'dns_failed');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }

  const normalized = (Array.isArray(answers) ? answers : [answers])
    .filter((entry) => entry?.address)
    .map((entry) => ({ address: normalizeIp(entry.address), family: Number(entry.family) || isIP(entry.address) }))
    .filter((entry) => entry.address && entry.family);

  if (!normalized.length) throw new UrlSafetyError('The website address has no usable public network address.', 'dns_empty');
  if (normalized.some((entry) => !isPublicIp(entry.address))) {
    throw new UrlSafetyError('The website resolves to a local, private or reserved network address.');
  }

  return [...new Map(normalized.map((entry) => [`${entry.family}:${entry.address}`, entry])).values()];
}

export function isSameWebsite(left, right) {
  const a = left instanceof URL ? left : normalizeSubmittedUrl(left);
  const b = right instanceof URL ? right : normalizeSubmittedUrl(right);
  return canonicalWebsiteHost(a.hostname) === canonicalWebsiteHost(b.hostname);
}

export function isSameRegistrableDomain(left, right) {
  // Intentionally conservative without a public-suffix dependency: only the
  // exact host and its conventional www alias are treated as the same site.
  // A sibling subdomain is an external destination and is never crawled.
  return isSameWebsite(left, right);
}

export function normalizeDiscoveredUrl(raw, baseUrl, { forCrawl = true } = {}) {
  let resolved;
  try {
    resolved = new URL(String(raw || '').trim(), baseUrl);
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(resolved.protocol) || resolved.username || resolved.password) return null;
  try {
    resolved = normalizeSubmittedUrl(resolved.toString(), { allowSensitivePath: !forCrawl });
  } catch {
    return null;
  }
  if (forCrawl && (BLOCKED_CRAWL_EXTENSIONS.test(resolved.pathname) || AUTH_PATH_PATTERN.test(resolved.pathname))) {
    return null;
  }
  if (forCrawl && [...resolved.searchParams].some(([key, value]) => (
    SENSITIVE_QUERY_PATTERN.test(key) || SENSITIVE_QUERY_VALUE_PATTERN.test(value)
  ))) return null;
  if (resolved.searchParams.size > 5 || resolved.toString().length > 2048) return null;
  return resolved;
}

export function normalizeUrlKey(value) {
  const url = value instanceof URL ? new URL(value.toString()) : normalizeSubmittedUrl(value);
  url.hash = '';
  if (url.pathname !== '/') url.pathname = url.pathname.replace(/\/+$/, '') || '/';
  url.searchParams.sort();
  return url.toString();
}
