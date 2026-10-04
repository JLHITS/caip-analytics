import { createHash } from 'node:crypto';
import * as cheerio from 'cheerio';
import { normalizeDiscoveredUrl, isSameWebsite } from './urlSafety.js';

const MAX_TEXT_CHARS = 120_000;
const MAX_LINKS = 250;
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

const ROUTE_PATTERNS = Object.freeze({
  appointments: /\b(?:book|make|request|cancel|change)\b.{0,35}\bappointment|\bappointments?\b/i,
  telephone: /\b(?:call|phone|telephone|ring)\s+(?:(?:the|our|your)\s+)?(?:practice|surgery|reception|us)\b|\b(?:telephone|phone)(?: number)?\b|\b(?:call|phone|telephone|ring)(?: us)?(?: on)?\s+(?:\+44|0\d)|\btel:/i,
  reception: /\breception(?:ist)?\b|\bfront desk\b/i,
  walkIn: /\bwalk[ -]?in\b|\bin person\b|\bvisit (?:the )?(?:practice|surgery|reception)\b/i,
  onlineConsultation: /\bonline consult|\beconsult\b|\bklinikk\b|\baccu?rx\b|\bpatchs\b|\bcontact us online\b/i,
  nhsApp: /\bnhs app\b/i,
  prescriptions: /\brepeat prescription|\border.{0,20}\bmedicine|\bprescriptions?\b/i,
  registration: /\bregister(?:ing|ed)?\b|\bnew patients?\b|\bjoin (?:the|our) practice\b/i,
  catchment: /\bcatchment\b|\bpractice boundary\b|\barea (?:we )?cover\b|\bout of area\b/i,
  urgent: /\burgent\b|\bemergency\b|\bcall 999\b|\bnhs 111\b|\bout[ -]?of[ -]?hours\b/i,
  homeVisit: /\bhome visits?\b/i,
  testResults: /\btest results?\b/i,
  referrals: /\breferrals?\b|\brefer(?:red|ral)?\b/i,
  certificates: /\bsick (?:note|certificate)\b|\bfit note\b|\bmedical certificate\b/i,
  vaccinations: /\bvaccin(?:e|es|ation|ations)\b|\bimmuni[sz](?:e|ed|ation|ations)\b/i,
  complaints: /\bcomplaints?\b|\bfeedback\b/i,
  openingHours: /\bopening (?:hours|times)\b|\bwhen we are open\b/i,
  accessibility: /\baccessibility statement\b|\baccessible\b/i,
  languageHelp: /\binterpreter\b|\btranslation\b|\btranslate\b|\bother languages?\b|\benglish is not your first language\b/i,
  digitalHelp: /\bdigital help\b|\bhelp (?:to|with) (?:use|using)\b|\bnot (?:online|use the internet)\b|\boffline\b/i,
  privacy: /\bprivacy (?:notice|policy)\b|\bdata protection\b/i,
  cookies: /\bcookie (?:notice|policy|settings)\b/i,
});

const PRIORITY_TERMS = [
  'appointment', 'contact', 'opening', 'urgent', 'out of hours', 'register', 'new patient',
  'prescription', 'online', 'accessibility', 'home visit', 'test result', 'referral', 'complaint',
];

function visibleText($) {
  $('script,style,template,noscript,iframe,object,embed,svg,canvas').remove();
  $('[hidden],[aria-hidden="true"]').remove();
  const roots = $('body').length ? $('body').toArray() : $.root().toArray();
  // Cheerio's `.text()` concatenates adjacent block/inline elements without a
  // separator (for example `AppointmentsRepeat Prescriptions`). Joining text
  // nodes explicitly preserves word boundaries needed by deterministic rules.
  return spacedNodeText(roots, MAX_TEXT_CHARS);
}

function contextualMatches(text, pattern, max = 4) {
  const source = String(text || '');
  const global = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
  const results = [];
  for (const match of source.matchAll(global)) {
    const start = Math.max(0, match.index - 80);
    const end = Math.min(source.length, match.index + match[0].length + 120);
    results.push(clean(source.slice(start, end), 260));
    if (results.length >= max) break;
  }
  return unique(results);
}

function classifyLink(label, url) {
  const value = `${label} ${url.pathname}`.toLowerCase();
  for (const term of PRIORITY_TERMS) {
    if (value.includes(term)) return term.replace(/\s+/g, '_');
  }
  return 'other';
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

  const links = [];
  $('a[href]').slice(0, MAX_LINKS * 2).each((_, element) => {
    if (links.length >= MAX_LINKS) return false;
    const label = spacedNodeText([element], 240)
      || clean($(element).attr('aria-label') || $(element).attr('title'), 240);
    const discovered = normalizeDiscoveredUrl($(element).attr('href'), url, { forCrawl: false });
    if (!discovered) return undefined;
    const crawlUrl = normalizeDiscoveredUrl(discovered.toString(), url, { forCrawl: true });
    links.push({
      url: discovered.toString(),
      crawlable: Boolean(crawlUrl),
      label,
      sameSite: isSameWebsite(url, discovered),
      kind: classifyLink(label, discovered),
    });
    return undefined;
  });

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
  const paragraphs = $('p').map((_, element) => spacedNodeText([element], 5_000)).get().filter(Boolean);
  const words = bodyText.match(/[\p{L}\p{N}'’-]+/gu) || [];
  const sentences = bodyText.split(/[.!?]+(?:\s|$)/).map((value) => value.trim()).filter(Boolean);
  const postcodes = extractPostcodes(bodyText).slice(0, 20);
  const phones = unique((bodyText.match(/(?:\+44\s?\d|\b0\d)(?:[\s().-]*\d){8,11}\b/g) || [])
    .map((value) => clean(value, 40)).slice(0, 20));
  const publishedOdsCodes = unique([...bodyText.matchAll(/\bODS(?: code)?\s*[:#-]?\s*([A-Z0-9]{3,10})\b/gi)]
    .map((match) => upperCase(match[1])).slice(0, 10));
  const signals = Object.fromEntries(Object.entries(ROUTE_PATTERNS).map(([key, pattern]) => [key, pattern.test(bodyText)]));
  const snippets = Object.fromEntries(Object.entries(ROUTE_PATTERNS).map(([key, pattern]) => [key, contextualMatches(bodyText, pattern)]));

  const openingTimeSnippets = contextualMatches(bodyText, /\b(?:mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b.{0,100}\b(?:[01]?\d|2[0-3])[:.]\d{2}\b/i, 8);
  const coreHoursMentioned = openingTimeSnippets.some((snippet) => (
    /\b(?:08[:.]?00|8[:.]?00|8am)\b/i.test(snippet)
    && /\b(?:18[:.]?30|6[:.]?30\s*pm)\b/i.test(snippet)
  ));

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
    snippets,
    openingTimeSnippets,
    coreHoursMentioned,
    text: bodyText,
    textLower: lowerText,
    metrics: {
      wordCount: words.length,
      sentenceCount: sentences.length,
      averageSentenceWords: sentences.length ? Math.round((words.length / sentences.length) * 10) / 10 : 0,
      longParagraphs: paragraphs.filter((paragraph) => paragraph.split(/\s+/).length > 120).length,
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

export function linkPriority(link) {
  const index = PRIORITY_TERMS.findIndex((term) => link.kind === term.replace(/\s+/g, '_'));
  const depthPenalty = new URL(link.url).pathname.split('/').filter(Boolean).length;
  return (index < 0 ? 100 : index * 5) + Math.min(20, depthPenalty);
}

export function prioritizedSameSiteLinks(page, rootUrl) {
  return page.links
    .filter((link) => link.sameSite && link.crawlable && isSameWebsite(link.url, rootUrl))
    .sort((left, right) => linkPriority(left) - linkPriority(right) || left.url.localeCompare(right.url));
}

export { ROUTE_PATTERNS };
