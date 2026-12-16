import { createHash } from 'node:crypto';
import * as cheerio from 'cheerio';
import { normalizeDiscoveredUrl, isSameWebsite } from './urlSafety.js';
import { readPageStructure, wordCount } from './pageStructure.js';
import { topicRank } from './topics.js';

const MAX_TEXT_CHARS = 120_000;
const MAX_HEADINGS = 80;
const MAX_FORMS = 20;

const clean = (value, max = 500) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const unique = (values) => [...new Set(values.filter(Boolean))];

function spacedNodeText(nodes, max = 500) {
  const segments = [];
  const visit = (node) => {
    if (!node) return;
    if (node.type === 'text' && node.data) segments.push(node.data);
    for (const child of node.children || []) visit(child);
  };
  for (const node of nodes || []) visit(node);
  return clean(segments.join(' '), max);
}

// Wording that shows a page belongs to a GP practice. The practice matcher uses
// these to reject unrelated websites; the audit reads sections and links instead.
const SERVICE_PATTERNS = Object.freeze({
  appointments: /\b(?:book|make|request|cancel|change)\b.{0,35}\bappointment|\bappointments?\b/i,
  onlineConsultation: /\bonline consult|\be-?consult\b|\bklinik\b|\baccu?rx\b|\bpatchs\b|\banima\b|\bcontact us online\b/i,
  prescriptions: /\brepeat prescription|\border.{0,20}\bmedicine|\bprescriptions?\b/i,
  registration: /\bregister(?:ing|ed)?\b|\bnew patients?\b|\bjoin (?:the|our) practice\b/i,
  urgent: /\burgent\b|\bemergency\b|\bcall 999\b|\bnhs 111\b|\bout[ -]?of[ -]?hours\b/i,
  homeVisit: /\bhome visits?\b/i,
  testResults: /\btest results?\b/i,
  referrals: /\breferrals?\b|\brefer(?:red|ral)?\b/i,
});

function visibleText($) {
  $('script,style,template,noscript,iframe,object,embed,svg,canvas').remove();
  $('[hidden],[aria-hidden="true"]').remove();
  const roots = $('body').length ? $('body').toArray() : $.root().toArray();
  // Cheerio's `.text()` concatenates adjacent block/inline elements without a
  // separator (for example `AppointmentsRepeat Prescriptions`). Joining text
  // nodes explicitly preserves word boundaries needed by deterministic rules.
  return spacedNodeText(roots, MAX_TEXT_CHARS);
}

export function extractPage(html, pageUrl, { status = 200, headers = {}, tls = null } = {}) {
  const url = pageUrl instanceof URL ? pageUrl : new URL(pageUrl);
  const $ = cheerio.load(String(html || ''), { xmlMode: false, scriptingEnabled: false });
  const lang = clean($('html').attr('lang'), 30).toLowerCase();
  const title = spacedNodeText($('title').first().toArray(), 300);
  const description = clean($('meta[name="description"]').attr('content'), 500);
  const viewport = clean($('meta[name="viewport"]').attr('content'), 200);
  const canonical = normalizeDiscoveredUrl($('link[rel~="canonical"]').attr('href'), url, { forCrawl: false });
  const headings = $('h1,h2,h3,h4,h5,h6').slice(0, MAX_HEADINGS).map((_, element) => ({
    level: Number(element.tagName.slice(1)),
    text: spacedNodeText([element], 300),
  })).get().filter((heading) => heading.text);
  const h1Count = headings.filter((heading) => heading.level === 1).length;
  // Read the structure before hidden elements are stripped out for plain text.
  const structure = readPageStructure($, url, String(html || ''));
  const { links } = structure;

  const forms = $('form').slice(0, MAX_FORMS).map((_, form) => {
    const element = $(form);
    const action = normalizeDiscoveredUrl(element.attr('action') || url.toString(), url, { forCrawl: false });
    return {
      method: clean(element.attr('method') || 'get', 10).toUpperCase(),
      actionUrl: action?.toString() || null,
      label: clean(element.attr('aria-label'), 200)
        || spacedNodeText(element.find('legend').first().toArray(), 200),
      fieldCount: element.find('input,select,textarea,button').length,
      passwordField: element.find('input[type="password"]').length > 0,
    };
  }).get();

  const bodyText = visibleText($);
  const lowerText = bodyText.toLowerCase();
  const postcodes = extractPostcodes(bodyText).slice(0, 20);
  const phones = unique((bodyText.match(/(?:\+44\s?\d|\b0\d)(?:[\s().-]*\d){8,11}\b/g) || [])
    .map((value) => clean(value, 40)).slice(0, 20));
  const publishedOdsCodes = unique([...bodyText.matchAll(/\bODS(?: code)?\s*[:#-]?\s*([A-Z0-9]{3,10})\b/gi)]
    .map((match) => upperCase(match[1])).slice(0, 10));
  const signals = Object.fromEntries(Object.entries(SERVICE_PATTERNS).map(([key, pattern]) => [key, pattern.test(bodyText)]));

  return {
    url: url.toString(),
    status,
    title,
    description,
    lang,
    viewport,
    canonicalUrl: canonical?.toString() || null,
    headings,
    h1Count,
    links,
    forms,
    postcodes,
    phones,
    publishedOdsCodes,
    signals,
    sections: structure.sections,
    blocks: structure.blocks,
    menus: structure.menus,
    menuButton: structure.menuButton,
    search: structure.search,
    overlays: structure.overlays,
    design: structure.design,
    logoLinksHome: structure.logoLinksHome,
    telephoneLinks: structure.telephoneLinks,
    text: bodyText,
    textLower: lowerText,
    metrics: {
      wordCount: wordCount(bodyText),
      linkCount: links.length,
      formCount: forms.length,
    },
    technical: {
      https: url.protocol === 'https:',
      status,
      contentType: clean(headers['content-type'], 120),
      xFrameOptions: clean(headers['x-frame-options'], 120),
      contentSecurityPolicy: Boolean(headers['content-security-policy']),
      strictTransportSecurity: Boolean(headers['strict-transport-security']),
      tls: tls ? { authorised: tls.authorised === true, validTo: clean(tls.validTo, 100) } : null,
    },
    contentHash: createHash('sha256').update(bodyText.toLowerCase()).digest('hex'),
  };
}

function upperCase(value) {
  return clean(value, 40).toUpperCase();
}

const POSTCODE_PATTERN = /\b(?:GIR ?0AA|(?:(?:[A-PR-UWYZ][0-9]{1,2})|(?:[A-PR-UWYZ][A-HK-Y][0-9]{1,2})|(?:[A-PR-UWYZ][0-9][A-HJKPSTUW])|(?:[A-PR-UWYZ][A-HK-Y][0-9][ABEHMNPRVWXY])) ?[0-9][ABD-HJLNP-UW-Z]{2})\b/gi;

// UK postcodes in document order, upper-cased and de-duplicated.
export function extractPostcodes(text) {
  return unique((String(text || '').match(POSTCODE_PATTERN) || []).map((value) => upperCase(value)));
}

// Lower is sooner: the most important patient task first, shallow pages first.
export function linkPriority(link) {
  const depthPenalty = new URL(link.url).pathname.split('/').filter(Boolean).length;
  return topicRank(link.kind) * 5 + Math.min(20, depthPenalty);
}

export function prioritizedSameSiteLinks(page, rootUrl) {
  return page.links
    .filter((link) => link.sameSite && link.crawlable && isSameWebsite(link.url, rootUrl))
    .sort((left, right) => linkPriority(left) - linkPriority(right) || left.url.localeCompare(right.url));
}
