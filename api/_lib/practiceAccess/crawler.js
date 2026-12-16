import { DEFAULT_LIMITS } from './constants.js';
import { runAccessibilityAudit } from './accessibility.js';
import { checkExternalReachability } from './safeHttp.js';
import { extractPage, linkPriority, prioritizedSameSiteLinks } from './pageParser.js';
import { isSameWebsite, normalizeUrlKey } from './urlSafety.js';
import { isAutomatedChallengeResponse } from './challengeRecovery.js';

// Requests kept back so the links patients depend on are always tested.
const EXTERNAL_REQUEST_RESERVE = 20;

const clean = (value, max = 300) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function publicFetch(response) {
  return {
    status: response.status,
    finalUrl: response.finalUrl,
    durationMs: response.durationMs,
    bytes: response.bytes,
    redirects: (response.redirectChain || []).length,
  };
}

function publicError(error) {
  const code = clean(error?.code || 'page_fetch_failed', 80);
  const messageByCode = {
    request_timeout: 'The page took too long to respond.',
    response_too_large: 'The page was larger than the inspection limit.',
    non_html_response: 'The address did not return an HTML page.',
    unsafe_url: 'The page resolved to a network address that cannot be inspected.',
    request_budget_exhausted: 'The inspection request limit was reached.',
    inspection_deadline: 'The inspection time limit was reached.',
  };
  return { code, message: messageByCode[code] || 'The page could not be inspected safely.' };
}

// Some online forms are single-page apps that send the working app with a 404
// status. The page has scripts but almost no words until a browser runs it.
function isAppShell(body) {
  const html = String(body || '');
  const words = html.replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').match(/[\p{L}\p{N}]+/gu) || [];
  return /<script\b/i.test(html) && words.length < 15;
}

export function classifyExternalResponse(status, body = '') {
  const code = Number(status || 0);
  if (code >= 200 && code < 400) return 'reachable';
  if ([404, 410].includes(code)) return isAppShell(body) ? 'indeterminate' : 'unreachable';
  // Authentication, anti-bot and throttling responses prove that a server
  // answered, not that the patient-facing destination is broken. Other 4xx
  // and 5xx responses may likewise be contextual or transient.
  return 'indeterminate';
}

export function classifyExternalError(error) {
  const code = String(error?.code || '');
  if ([
    'dns_failed',
    'dns_empty',
    'ENOTFOUND',
    'ECONNREFUSED',
    'CERT_HAS_EXPIRED',
    'ERR_TLS_CERT_ALTNAME_INVALID',
    'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  ].includes(code)) return 'unreachable';
  return 'indeterminate';
}

async function inspectResponse(response, {
  accessibility = true,
  axeSource,
  signal,
} = {}) {
  const page = extractPage(response.body, response.finalUrl, {
    status: response.status,
    headers: response.headers,
    tls: response.tls,
  });
  page.fetch = publicFetch(response);
  page.accessibility = accessibility
    ? await runAccessibilityAudit(response.body, response.finalUrl, { axeSource, signal })
    : {
      state: 'unable',
      reason: response.discoveryFallback?.accessibilityUnavailable
        ? 'Only same-origin published content was available; the rendered page requires manual accessibility review.'
        : 'The static accessibility page limit was reached.',
      violations: [],
      incomplete: [],
      manualChecks: ['This page requires manual accessibility review.'],
    };
  return page;
}

// A patient task with no page opened yet always comes before another page about
// a task already covered, so news posts cannot crowd out the complaints page.
function nextBatch(queue, size, covered) {
  const batch = [];
  while (batch.length < size && queue.length) {
    const fresh = queue.findIndex((item) => item.topics.some((topic) => !covered.has(topic)));
    const [item] = queue.splice(Math.max(0, fresh), 1);
    for (const topic of item.topics) covered.add(topic);
    batch.push(item);
  }
  return batch;
}

function enqueueLinks(queue, page, rootUrl, depth, seen) {
  for (const link of prioritizedSameSiteLinks(page, rootUrl)) {
    let key;
    try {
      key = normalizeUrlKey(link.url);
    } catch {
      continue;
    }
    if (!seen.has(key)) {
      seen.add(key);
      queue.push({ url: link.url, depth, priority: linkPriority(link), topics: link.topics || [] });
    }
  }
  queue.sort((left, right) => left.depth - right.depth || left.priority - right.priority || left.url.localeCompare(right.url));
}

const TESTED_ANYWHERE = new Set([
  'online_consultation', 'urgent', 'registration', 'appointments', 'cancel_appointment', 'prescriptions',
  'test_results', 'fit_notes', 'online_services', 'accessibility', 'friends_family',
]);
// The order in which links are tested when there are more than the limit.
const EXTERNAL_ORDER = ['online_consultation', 'urgent', 'registration', 'appointments', 'prescriptions', 'test_results'];
const externalRank = (link) => {
  const index = EXTERNAL_ORDER.indexOf(link.kind);
  return (index < 0 ? EXTERNAL_ORDER.length : index) * 1_000 + linkPriority(link);
};

export function collectExternalLinks(pages, rootUrl, max = DEFAULT_LIMITS.maxExternalChecks) {
  const links = new Map();
  for (const page of pages) {
    for (const link of page.links || []) {
      if (link.crawlable === false) continue;
      if (link.sameSite || isSameWebsite(link.url, rootUrl)) continue;
      // Forms, registration and urgent care are worth testing wherever they are
      // hosted. Everything else is only tested when it goes to an NHS address.
      if (!TESTED_ANYWHERE.has(link.kind) && !/(?:^|\.)nhs\.(?:uk|net)$/i.test(new URL(link.url).hostname)) continue;
      let key;
      try {
        key = normalizeUrlKey(link.url);
      } catch {
        continue;
      }
      const existing = links.get(key);
      if (!existing || externalRank(link) < externalRank(existing)) links.set(key, link);
    }
  }
  return [...links.values()].sort((left, right) => externalRank(left) - externalRank(right)
    || left.url.localeCompare(right.url)).slice(0, max);
}

async function mapConcurrent(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index], index);
    }
  }));
  return results;
}

export async function crawlPracticeWebsite({
  rootResponse,
  prefetchedResponses = [],
  websiteRootUrl,
  recoveryLimitation,
  httpClient,
  signal,
  progress,
  limits = {},
  axeSource,
} = {}) {
  const config = { ...DEFAULT_LIMITS, ...limits };
  if (signal?.aborted) throw signal.reason || new DOMException('The operation was aborted.', 'AbortError');
  const rootUrl = websiteRootUrl || rootResponse.finalUrl;
  const pages = [];
  const failures = [];
  const attempted = [];
  let stoppedReason = recoveryLimitation || null;
  const seen = new Set([normalizeUrlKey(rootUrl)]);
  const initialResponses = [rootResponse, ...prefetchedResponses]
    .filter((response, index, all) => all.findIndex((candidate) => (
      normalizeUrlKey(candidate.finalUrl) === normalizeUrlKey(response.finalUrl)
    )) === index)
    .slice(0, config.maxPages);
  for (const response of initialResponses) {
    seen.add(normalizeUrlKey(response.finalUrl));
    const page = await inspectResponse(response, {
      accessibility: response.discoveryFallback?.accessibilityUnavailable !== true,
      axeSource,
      signal,
    });
    page.crawlDepth = response === rootResponse ? 0 : 1;
    pages.push(page);
    attempted.push(response.finalUrl);
  }
  if (signal?.aborted) {
    if (signal.reason?.code !== 'inspection_deadline') throw signal.reason || new DOMException('The operation was aborted.', 'AbortError');
    stoppedReason = 'The inspection time limit was reached after the homepage, so this is a partial report.';
  }

  await progress?.({
    id: 'crawl',
    label: 'Inspect public pages',
    message: initialResponses.length > 1
      ? `${initialResponses.length} public pages recovered; prioritising patient access pages.`
      : 'Homepage inspected; prioritising patient access pages.',
    completed: attempted.length,
    total: config.maxPages,
  });

  const queue = [];
  const covered = new Set();
  for (const page of pages) enqueueLinks(queue, page, rootUrl, 1, seen);
  // If a same-origin content API was needed because the rendered website
  // challenged the crawler, its bounded page set is the reliable evidence.
  // Re-requesting every linked route would only repeat the challenge.
  if (initialResponses.some((response) => response.discoveryFallback?.kind === 'wordpress_rest')) {
    queue.length = 0;
  }
  while (queue.length && attempted.length < config.maxPages && !signal?.aborted) {
    const available = Math.min(
      config.maxConcurrency,
      config.maxPages - attempted.length,
      Math.max(0, httpClient.budget.remaining - EXTERNAL_REQUEST_RESERVE),
      queue.length,
    );
    if (available <= 0) break;
    const batch = nextBatch(queue, available, covered);
    for (const item of batch) attempted.push(item.url);

    let results;
    try {
      results = await mapConcurrent(batch, config.maxConcurrency, async (item, index) => {
        try {
          const response = await httpClient.request(item.url, {
            method: 'GET',
            htmlRequired: true,
            maxBytes: config.maxHtmlBytes,
            signal,
          });
          if (response.status < 200 || response.status >= 400) {
            return { item, failure: { url: item.url, status: response.status, message: `The page returned HTTP ${response.status}.` } };
          }
          if (isAutomatedChallengeResponse(response)) {
            return {
              item,
              failure: {
                url: item.url,
                code: 'automated_challenge',
                message: 'The page returned an automated access challenge, so its content requires manual review.',
              },
            };
          }
          if (!isSameWebsite(response.finalUrl, rootUrl)) {
            return { item, failure: { url: item.url, status: response.status, message: 'The page redirected away from the practice website.' } };
          }
          const auditAccessibility = pages.length + index < config.maxAccessibilityPages;
          const page = await inspectResponse(response, {
            accessibility: auditAccessibility,
            axeSource,
            signal,
          });
          page.crawlDepth = item.depth;
          return { item, page };
        } catch (error) {
          if (signal?.aborted) throw signal.reason || error;
          return { item, failure: { url: item.url, ...publicError(error) } };
        }
      });
    } catch (error) {
      if (!signal?.aborted) throw error;
      stoppedReason = 'The inspection time limit was reached, so the report contains the pages completed before cancellation.';
      break;
    }

    for (const result of results) {
      if (result.page) {
        pages.push(result.page);
        if (result.item.depth < config.maxCrawlDepth) {
          enqueueLinks(queue, result.page, rootUrl, result.item.depth + 1, seen);
        }
      } else if (result.failure) {
        failures.push(result.failure);
      }
    }
    await progress?.({
      id: 'crawl',
      label: 'Inspect public pages',
      message: `Inspected ${pages.length} public page${pages.length === 1 ? '' : 's'}.`,
      completed: attempted.length,
      total: config.maxPages,
    });
  }

  if (signal?.aborted && !stoppedReason) {
    if (signal.reason?.code !== 'inspection_deadline') throw signal.reason || new DOMException('The operation was aborted.', 'AbortError');
    stoppedReason = 'The inspection time limit was reached, so the report contains only completed checks.';
  }
  if (queue.length && attempted.length < config.maxPages && !stoppedReason) {
    stoppedReason = 'The global website request allowance was reached before every prioritised page could be inspected.';
  }

  const possibleExternal = signal?.aborted ? [] : collectExternalLinks(pages, rootUrl, config.maxExternalChecks);
  const maxChecksFromBudget = Math.max(0, Math.min(possibleExternal.length, Math.floor(httpClient.budget.remaining / 2)));
  const externalLinks = possibleExternal.slice(0, maxChecksFromBudget);
  let externalChecks = [];
  try {
    externalChecks = await mapConcurrent(externalLinks, config.maxConcurrency, async (link) => {
      try {
        const response = await checkExternalReachability(httpClient, link.url, { signal });
        const state = classifyExternalResponse(response.status, response.body);
        return {
          url: link.url,
          label: link.label,
          kind: link.kind,
          state,
          reachable: state === 'reachable' ? true : state === 'unreachable' ? false : null,
          status: response.status,
          finalUrl: response.finalUrl,
        };
      } catch (error) {
        if (signal?.aborted) throw signal.reason || error;
        const state = classifyExternalError(error);
        return {
          url: link.url,
          label: link.label,
          kind: link.kind,
          state,
          reachable: state === 'unreachable' ? false : null,
          ...publicError(error),
        };
      }
    });
  } catch (error) {
    if (!signal?.aborted) throw error;
    stoppedReason = 'The inspection time limit was reached before every selected external link could be checked.';
  }

  if (signal?.aborted && signal.reason?.code !== 'inspection_deadline') {
    throw signal.reason || new DOMException('The operation was aborted.', 'AbortError');
  }
  if (signal?.aborted && !stoppedReason) {
    stoppedReason = 'The inspection time limit was reached before every selected check completed.';
  }

  await progress?.({
    id: 'crawl',
    label: 'Inspect public pages',
    message: 'Public-page inspection completed.',
    completed: attempted.length,
    total: attempted.length,
  });

  return {
    rootUrl,
    pages,
    failures,
    attempted,
    externalChecks,
    stoppedReason,
    limits: {
      maxPages: config.maxPages,
      maxDepth: config.maxCrawlDepth,
      maxConcurrency: config.maxConcurrency,
      maxExternalChecks: config.maxExternalChecks,
    },
  };
}

export { inspectResponse, mapConcurrent };
