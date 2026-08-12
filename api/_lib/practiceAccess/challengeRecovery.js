import { Buffer } from 'node:buffer';
import { extractPage, linkPriority } from './pageParser.js';
import { isSameWebsite, normalizeDiscoveredUrl } from './urlSafety.js';

const MAX_DISCOVERY_BYTES = 256_000;
const MAX_RECOVERED_PAGES = 8;
const WORDPRESS_SLUGS = Object.freeze([
  'contact',
  'appointments',
  'new-patients',
  'prescriptions',
  'online-services',
  'practice-information',
  'opening-times',
  'out-of-hours',
]);

const clean = (value, max = 500) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const htmlEscape = (value) => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#39;');

function rethrowIfAborted(error, signal) {
  if (signal?.aborted) throw signal.reason || error;
}

export function isAutomatedChallengeResponse(response) {
  const headers = response?.headers || {};
  const action = String(headers['x-amzn-waf-action'] || '').toLowerCase();
  const cloudflare = String(headers['cf-mitigated'] || '').toLowerCase();
  if (action === 'challenge' || cloudflare === 'challenge') return true;

  const status = Number(response?.status || 0);
  if (![202, 403, 429, 503].includes(status)) return false;
  const body = String(response?.body || '').slice(0, 30_000).toLowerCase();
  const challengeMarkers = [
    'awswafintegration',
    'awswafcookiedomainlist',
    'cf-chl-',
    'challenge-platform',
    'verify that you\'re not a robot',
    'verify you are human',
    'captcha',
  ];
  return challengeMarkers.some((marker) => body.includes(marker));
}

function sameWebsiteUrl(raw, baseUrl, { forCrawl = false } = {}) {
  const url = normalizeDiscoveredUrl(raw, baseUrl, { forCrawl });
  return url && isSameWebsite(url, baseUrl) ? url : null;
}

function responseIsHtml(response) {
  return /^(?:text\/html|application\/xhtml\+xml)(?:;|$)/i.test(String(response?.headers?.['content-type'] || ''));
}

function usableFallbackHtml(response, rootUrl) {
  return response
    && responseIsHtml(response)
    && String(response.body || '').length >= 300
    && !isAutomatedChallengeResponse(response)
    && isSameWebsite(response.finalUrl, rootUrl);
}

function sitemapUrlsFromRobots(body, rootUrl) {
  const values = [];
  for (const match of String(body || '').matchAll(/^\s*sitemap\s*:\s*(\S+)\s*$/gim)) {
    const candidate = sameWebsiteUrl(match[1], rootUrl);
    if (candidate && /\.xml(?:$|\?)/i.test(candidate.toString())) values.push(candidate.toString());
  }
  values.push(new URL('/sitemap.xml', rootUrl).toString());
  return [...new Set(values)].slice(0, 2);
}

function sitemapPageUrls(xml, rootUrl) {
  const values = [];
  for (const match of String(xml || '').matchAll(/<loc(?:\s[^>]*)?>\s*([^<]+?)\s*<\/loc>/gi)) {
    const decoded = match[1]
      .replaceAll('&amp;', '&')
      .replaceAll('&lt;', '<')
      .replaceAll('&gt;', '>')
      .trim();
    const candidate = sameWebsiteUrl(decoded, rootUrl, { forCrawl: true });
    if (candidate) values.push(candidate.toString());
  }
  return [...new Set(values)].slice(0, 250);
}

function priorityForUrl(value) {
  const url = new URL(value);
  const label = url.pathname.replace(/[/_-]+/g, ' ');
  return linkPriority({ url: value, kind: /appointment/i.test(label) ? 'appointment'
    : /contact/i.test(label) ? 'contact'
      : /opening/i.test(label) ? 'opening'
        : /register|new patient/i.test(label) ? 'register'
          : /prescription/i.test(label) ? 'prescription'
            : /online/i.test(label) ? 'online' : 'other' });
}

function wordpressApiUrlFromHeaders(headers, rootUrl) {
  const link = String(headers?.link || '');
  for (const part of link.split(',')) {
    if (!/rel\s*=\s*["']?https:\/\/api\.w\.org\/["']?/i.test(part)) continue;
    const match = part.match(/<([^>]+)>/);
    const candidate = match && sameWebsiteUrl(match[1], rootUrl);
    if (candidate?.origin === new URL(rootUrl).origin) return candidate;
  }
  return null;
}

function recoveredWordpressResponses(items, { siteName, apiResponse, rootUrl }) {
  const responses = [];
  for (const item of Array.isArray(items) ? items.slice(0, MAX_RECOVERED_PAGES) : []) {
    const pageUrl = sameWebsiteUrl(item?.link, rootUrl, { forCrawl: true });
    const rendered = String(item?.content?.rendered || '').trim().slice(0, 220_000);
    if (!pageUrl || rendered.length < 40) continue;
    const title = clean(item?.title?.rendered || item?.slug, 200);
    const body = `<!doctype html><html lang="en"><head><title>${htmlEscape(title || siteName)}</title></head><body><header><h1>${htmlEscape(siteName)}</h1></header>${rendered}</body></html>`;
    responses.push({
      status: 200,
      ok: true,
      requestedUrl: apiResponse.requestedUrl,
      finalUrl: pageUrl.toString(),
      durationMs: apiResponse.durationMs,
      bytes: Buffer.byteLength(body),
      rawBytes: apiResponse.rawBytes,
      redirectChain: apiResponse.redirectChain || [],
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'x-caip-content-source': 'wordpress-rest-api',
      },
      tls: apiResponse.tls,
      remoteAddress: apiResponse.remoteAddress,
      body,
      discoveryFallback: {
        kind: 'wordpress_rest',
        sourceUrl: apiResponse.finalUrl,
        accessibilityUnavailable: true,
      },
    });
  }
  return responses;
}

function selectIdentityResponse(responses) {
  return responses
    .map((response) => ({ response, page: extractPage(response.body, response.finalUrl) }))
    .sort((left, right) => {
      const leftIdentity = (left.page.postcodes.length ? 4 : 0)
        + (left.page.phones.length ? 2 : 0)
        + (left.page.headings.length ? 1 : 0);
      const rightIdentity = (right.page.postcodes.length ? 4 : 0)
        + (right.page.phones.length ? 2 : 0)
        + (right.page.headings.length ? 1 : 0);
      return rightIdentity - leftIdentity;
    })[0]?.response;
}

async function recoverSitemapHtml({ sitemapPages, rootUrl, httpClient, signal, maxBytes }) {
  const responses = [];
  for (const pageUrl of sitemapPages.slice(0, 4)) {
    try {
      const response = await httpClient.request(pageUrl, {
        method: 'GET',
        htmlRequired: true,
        maxBytes,
        allowedRedirectOrigins: [new URL(rootUrl).origin],
        signal,
      });
      if (
        response.status >= 200
        && response.status < 400
        && !isAutomatedChallengeResponse(response)
        && isSameWebsite(response.finalUrl, rootUrl)
      ) {
        responses.push({
          ...response,
          discoveryFallback: { kind: 'sitemap_html', accessibilityUnavailable: false },
        });
      }
    } catch (error) {
      rethrowIfAborted(error, signal);
    }
  }
  return responses;
}

async function recoverWordpressContent({ discoveryResponse, rootUrl, sitemapPages, httpClient, signal, maxBytes }) {
  const apiRoot = wordpressApiUrlFromHeaders(discoveryResponse?.headers, rootUrl);
  if (!apiRoot) return [];
  let apiResponse;
  try {
    apiResponse = await httpClient.request(apiRoot, {
      method: 'GET',
      maxBytes,
      accept: 'application/json',
      allowedRedirectOrigins: [new URL(rootUrl).origin],
      signal,
    });
  } catch (error) {
    rethrowIfAborted(error, signal);
    return [];
  }
  if (apiResponse.status < 200 || apiResponse.status >= 300) return [];
  let api;
  try {
    api = JSON.parse(apiResponse.body);
  } catch (error) {
    rethrowIfAborted(error, signal);
    return [];
  }
  const siteName = clean(api?.name, 200);
  // The REST endpoint itself was explicitly declared by, and constrained to,
  // the inspected origin. Some managed NHS WordPress platforms retain their
  // upstream vendor URL in the API's `url` field, so that field is not used as
  // an identity or fetch target.
  if (!siteName) return [];

  const sitemapSlugs = sitemapPages.map((value) => new URL(value).pathname.split('/').filter(Boolean).at(-1))
    .filter(Boolean);
  const slugs = [...new Set([...WORDPRESS_SLUGS, ...sitemapSlugs])].slice(0, 12);
  const pagesUrl = new URL('wp/v2/pages', apiRoot.toString().endsWith('/') ? apiRoot : `${apiRoot}/`);
  pagesUrl.searchParams.set('slug', slugs.join(','));
  pagesUrl.searchParams.set('per_page', String(Math.min(20, slugs.length)));
  pagesUrl.searchParams.set('_fields', 'link,title,content,slug');

  let pagesResponse;
  try {
    pagesResponse = await httpClient.request(pagesUrl, {
      method: 'GET',
      maxBytes,
      accept: 'application/json',
      allowedRedirectOrigins: [new URL(rootUrl).origin],
      signal,
    });
  } catch (error) {
    rethrowIfAborted(error, signal);
    return [];
  }
  if (pagesResponse.status < 200 || pagesResponse.status >= 300) return [];
  try {
    return recoveredWordpressResponses(JSON.parse(pagesResponse.body), {
      siteName,
      apiResponse: pagesResponse,
      rootUrl,
    });
  } catch {
    return [];
  }
}

export async function recoverAutomatedChallenge({ rootResponse, httpClient, signal, limits = {} } = {}) {
  if (!isAutomatedChallengeResponse(rootResponse)) return null;
  const rootUrl = rootResponse.finalUrl;
  const origin = new URL(rootUrl).origin;
  const maxBytes = Math.min(Number(limits.maxHtmlBytes) || 1_000_000, MAX_DISCOVERY_BYTES);
  let robotsResponse = null;
  try {
    robotsResponse = await httpClient.request(new URL('/robots.txt', rootUrl), {
      method: 'GET',
      maxBytes,
      accept: 'text/plain,text/html,application/xhtml+xml;q=0.9',
      allowedRedirectOrigins: [origin],
      signal,
    });
  } catch (error) {
    rethrowIfAborted(error, signal);
    // A missing robots resource does not prevent the standard sitemap probe.
  }

  let sitemapPages = [];
  for (const sitemapUrl of sitemapUrlsFromRobots(robotsResponse?.body, rootUrl)) {
    try {
      const response = await httpClient.request(sitemapUrl, {
        method: 'GET',
        maxBytes,
        accept: 'application/xml,text/xml;q=0.9,text/plain;q=0.8',
        allowDocumentPath: true,
        allowedRedirectOrigins: [origin],
        signal,
      });
      if (response.status >= 200 && response.status < 300 && /xml/i.test(response.headers?.['content-type'] || '')) {
        sitemapPages = sitemapPageUrls(response.body, rootUrl)
          .sort((left, right) => priorityForUrl(left) - priorityForUrl(right));
        if (sitemapPages.length) break;
      }
    } catch (error) {
      rethrowIfAborted(error, signal);
      // Continue to the next bounded, same-origin standard discovery address.
    }
  }

  const wordpressResponses = await recoverWordpressContent({
    discoveryResponse: robotsResponse,
    rootUrl,
    sitemapPages,
    httpClient,
    signal,
    maxBytes: Math.min(Number(limits.maxHtmlBytes) || 1_000_000, 1_000_000),
  });
  if (wordpressResponses.length) {
    const validationResponse = selectIdentityResponse(wordpressResponses);
    const crawlResponses = [
      validationResponse,
      ...wordpressResponses.filter((response) => response !== validationResponse),
    ].filter(Boolean);
    return {
      validationResponse,
      crawlResponses,
      rootUrl,
      limitation: 'The homepage presented an automated access challenge. Public page content was recovered passively from a same-origin content API declared by the website; rendered layout, interaction and accessibility require manual review.',
    };
  }

  const sitemapResponses = await recoverSitemapHtml({
    sitemapPages,
    rootUrl,
    httpClient,
    signal,
    maxBytes: Math.min(Number(limits.maxHtmlBytes) || 1_000_000, 1_000_000),
  });
  if (sitemapResponses.length) {
    const validationResponse = selectIdentityResponse(sitemapResponses);
    const crawlResponses = [
      validationResponse,
      ...sitemapResponses.filter((response) => response !== validationResponse),
    ].filter(Boolean);
    return {
      validationResponse,
      crawlResponses,
      rootUrl,
      limitation: 'The homepage presented an automated access challenge. Public HTML pages listed by the same-origin sitemap were inspected instead, so the homepage itself requires manual review.',
    };
  }

  if (usableFallbackHtml(robotsResponse, rootUrl)) {
    const response = {
      ...robotsResponse,
      discoveryFallback: {
        kind: 'same_origin_discovery_page',
        accessibilityUnavailable: true,
      },
    };
    return {
      validationResponse: response,
      crawlResponses: [response],
      rootUrl,
      limitation: 'The homepage presented an automated access challenge. The report uses a same-origin public discovery page, so homepage layout, interaction and accessibility require manual review.',
    };
  }
  return null;
}
