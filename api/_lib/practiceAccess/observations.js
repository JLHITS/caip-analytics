import { hasPhoneNumber, squash } from './siteModel.js';
import { wordCount } from './pageStructure.js';
import {
  NATIONAL_REGISTRATION_HOSTS,
  ONLINE_CONSULTATION_SUPPLIERS,
  PATIENT_PORTAL_HOSTS,
  hostOf,
} from './topics.js';

// Facts and ratings that several criteria share. Two principles keep every
// rating honest:
//   1. Missing content is a finding. If the site was readable and the content is
//      not there, the rating is Inadequate or Fail, not "unknown".
//   2. If the inspector could not read enough to know, it says so and hands the
//      check to a person. It never guesses in either direction.

export const result = (status, evidence, page = null, extra = {}) => ({
  status, evidence, pageUrl: page?.url || null, ...extra,
});
export const well = (...args) => result('well', ...args);
export const adequate = (...args) => result('adequate', ...args);
export const inadequate = (...args) => result('inadequate', ...args);
export const pass = (...args) => result('pass', ...args);
export const fail = (...args) => result('fail', ...args);
export const found = (...args) => result('found', ...args);
export const toCheck = (...args) => result('to_check', ...args);
export const notApplicable = (...args) => result('not_applicable', ...args);

export const list = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
export const count = (number, singular, plural = `${singular}s`) => `${number} ${number === 1 ? singular : plural}`;
export const quote = (value, max = 160) => `“${squash(value, max)}”`;
export const capital = (value) => value.charAt(0).toUpperCase() + value.slice(1);
export const unique = (values) => [...new Set(values.filter(Boolean))];

/** Something was not found. Decide whether that means missing or unread. */
export function missing(site, topics, evidence, status = 'inadequate') {
  if (!site.readable.ok) return toCheck(`${site.readable.reason} ${evidence}`, site.home);
  const unread = topics.length ? site.unreadLink(topics) : null;
  if (unread) {
    const reason = unread.document ? 'opens a document, which the inspector does not read'
      : unread.sameSite ? 'was not among the pages read' : 'leads to another website, which was not read';
    return toCheck(`The answer may be behind the link ${quote(unread.label, 80)}. It ${reason}.`, { url: unread.url });
  }
  return result(status, evidence, site.home);
}

// ---- Links and forms --------------------------------------------------------

export const JARGON = new RegExp([
  '\\bonline consultations?\\b', '\\be-?consult(?:ation)?s?\\b', '\\bdigital triage\\b', '\\btotal triage\\b', '\\bcare navigation\\b',
  ...ONLINE_CONSULTATION_SUPPLIERS.map((supplier) => supplier.text.source),
].join('|'), 'i');
export const RESPONSE_TIME = /\b(?:within|by the end of|up to)\b.{0,25}\b(?:hours?|days?)\b|\bby (?:midday|the next)\b|\b(?:same|next) (?:working |business )?day\b|\b(?:we|the (?:practice|surgery|team)|someone|a (?:doctor|gp|clinician|member))\b.{0,40}\b(?:reply|respond|contact you|get back|call you|be in touch)\b|\bhear (?:back )?from us\b/i;

export const isOnlineForm = (link) => Boolean(link.supplier) || (
  link.topics.includes('online_consultation') && !/\bregist|\bprivacy|\bcookie|\bprescription/i.test(link.label)
);
export const isPatientPortal = (link) => PATIENT_PORTAL_HOSTS.test(hostOf(link.url)) || /\/nhs-app(?:\/|$)/i.test(link.url);
export const isOnlineRoute = (link) => isOnlineForm(link) || isPatientPortal(link);
export const isNationalRegistration = (link) => NATIONAL_REGISTRATION_HOSTS.test(hostOf(link.url));
export const isNhsPage = (link, path = /./) => /^(?:www\.)?nhs\.uk$/i.test(hostOf(link.url)) && path.test(new URL(link.url).pathname);
export const pageHasForm = (page) => (page?.forms || []).some((form) => form.fieldCount >= 4 && !form.passwordField);

export function checkState(check) {
  if (check.state === 'reachable' || check.reachable === true) return 'works';
  if (check.state === 'unreachable' || (check.state == null && check.reachable === false)) return 'broken';
  return 'unknown';
}

export function onlineForms(site) {
  const links = site.links.filter(isOnlineForm);
  const checks = site.externalChecks.filter((check) => check.kind === 'online_consultation');
  return {
    links,
    checks,
    suppliers: unique(links.map((link) => link.supplier)),
    broken: checks.filter((check) => checkState(check) === 'broken'),
  };
}

// ---- Opening hours and contact details --------------------------------------

export const DAY_FULL = /\b(?:mon|tues|wednes|thurs|fri|satur|sun)days?\b/i;
export const DAY_SHORT = /\b(?:mon|tues?|wed|thur?s?|fri|sat|sun)\b/i;
export const TIME_12 = /\b(?:1[0-2]|0?[1-9])(?:[:.][0-5]\d)?\s?(?:am|pm|a\.m|p\.m)\b|\b(?:midday|noon)\b/i;
export const TIME_24 = /\b(?:[01]?\d|2[0-3])[:.][0-5]\d\b(?!\s?(?:am|pm|a\.m|p\.m))/i;
export const ANY_TIME = new RegExp(`${TIME_12.source}|${TIME_24.source}`, 'i');
export const TIME_RANGE_TO = new RegExp(`(?:${TIME_12.source}|${TIME_24.source})[\\s.]*(?:to|until|till)\\s`, 'i');
const namesDay = (text) => DAY_FULL.test(text) || DAY_SHORT.test(text);

/** Lines that give opening hours, joining a day to times laid out beside it. */
export function openingHours(page) {
  const blocks = (page?.blocks || []).filter((block) => block.region !== 'nav' && block.words <= 120);
  const lines = [];
  blocks.forEach((block, index) => {
    if (!namesDay(block.text)) return;
    if (ANY_TIME.test(block.text)) {
      lines.push(block.text);
      return;
    }
    const following = blocks.slice(index + 1, index + 4).map((item) => item.text);
    if (block.words <= 6 && following.length && ANY_TIME.test(following[0])) {
      const until = following.findIndex(namesDay);
      lines.push([block.text, ...following.slice(0, until < 0 ? 3 : until)].join(' '));
    }
  });
  return lines;
}

export function hoursPages(site) {
  return unique([...site.topicPages('opening_hours'), ...site.topicPages('contact'), site.home, ...site.pages])
    .map((page) => ({ page, lines: openingHours(page) }))
    .filter((item) => item.lines.length);
}

export const REQUIRED_CONTACT = ['opening times', 'address', 'phone number', 'out-of-hours details'];

export function bestContactPage(site) {
  return unique([...site.topicPages('contact'), ...site.topicPages('opening_hours')]).map((page) => {
    const text = page.text || '';
    const facts = {
      'opening times': openingHours(page).length > 0,
      address: Boolean(page.postcodes?.length),
      'phone number': Boolean(page.phones?.length),
      'out-of-hours details': /\bout[ -]?of[ -]?hours\b|\bwhen (?:we are|the (?:surgery|practice) is|we're) closed\b|\b111\b/i.test(text),
      'travel or parking': /\b(?:parking|car park|bus(?:es)?|tram|train|public transport|directions|how to find us)\b/i.test(text),
      'building access': /\b(?:wheelchair|step[ -]?free|ramps?|disabled|hearing loop|accessible (?:toilet|parking|entrance)|lift access|automatic doors?)\b/i.test(text),
    };
    return { page, facts, absent: Object.keys(facts).filter((name) => !facts[name]) };
  }).sort((left, right) => left.absent.length - right.absent.length)[0] || null;
}

const ACCESS_FEATURES = Object.freeze([
  ['access for disabled people', /\bdisabled (?:access|facilities)\b|\b(?:access|facilities|adapted|suitable)\b.{0,50}\b(?:disabled|(?:physical )?disabilit(?:y|ies))\b/i],
  ['disabled parking', /\b(?:disabled|accessible|blue badge)(?: \w+)? (?:parking|bays?|spaces?)\b|\bparking\b.{0,60}\b(?:disabled|blue badge)\b/i],
  ['step-free entry', /\b(?:step[ -]?free|ramps?|level access|automatic doors?|wheelchair)\b/i],
  ['accessible toilets', /\b(?:disabled|accessible|wheelchair)(?: \w+)? toilets?\b|\btoilets?\b.{0,40}\b(?:disabled|wheelchair|accessible)\b/i],
  ['hearing loops', /\b(?:hearing|induction) loops?\b|\bhard of hearing\b|\bdeaf\b/i],
  ['lifts', /\b(?:a|the|passenger|by) lifts?\b|\blift (?:access|to|is|available)\b/i],
  ['assistance dogs', /\b(?:guide|assistance|hearing) dogs?\b/i],
  ['sight loss', /\b(?:large print|braille|visual(?:ly)? impair\w*|partially sighted|sight loss)\b/i],
  ['learning disabilities', /\blearning (?:disabilit(?:y|ies)|difficult(?:y|ies))\b/i],
]);

// A website's accessibility statement talks about the site, not the building.
export function buildingAccess(site) {
  const pages = site.pages.filter((page) => !/\bwcag\b|web content accessibility/i.test(page.text || ''));
  const features = ACCESS_FEATURES.map(([name, pattern]) => ({ name, hit: site.says(pages, pattern) }))
    .filter((feature) => feature.hit);
  return { names: features.map((feature) => feature.name), page: features[0]?.hit.page || null };
}

// ---- Staff ------------------------------------------------------------------

const QUALIFICATIONS = /\b(?:MB\s?(?:BS|ChB|BCh)|BM\s?BS|MBBCh|MRCGP|FRCGP|MRCP|DRCOG|DFSRH|DCH|BSc|MSc|RGN|RMN|RN|NMC|GMC|MPharm|MRPharmS|PgDip|PGCert|DipHE|MCSP|HCPC|MD|PhD)\b/;
const STAFF_NAME = /\b(?:Drs?|Doctor|Nurse|Sister|Mr|Mrs|Ms|Miss|Prof(?:essor)?)\.? (?:[A-Z][\p{L}'’-]+|[A-Z]\b)(?: [A-Z][\p{L}'’-]+)?/gu;
const GENDER = /\((?:male|female|m|f)\)|\bgender\b|\b(?:male|female)\b|\b(?:he\/him|she\/her|they\/them)\b/i;

export function staffDetails(site) {
  const listed = site.topicPages('staff');
  const pages = listed.length ? listed : site.pages.filter((page) => (
    unique((page.text || '').match(STAFF_NAME) || []).length >= 4
  ));
  const text = pages.map((page) => page.text || '').join('\n');
  return {
    page: pages[0] || null,
    names: unique(text.match(STAFF_NAME) || []).length,
    qualifications: QUALIFICATIONS.test(text),
    gender: GENDER.test(text),
  };
}

// ---- Accessibility statement ------------------------------------------------

export function accessibilityStatement(site) {
  const describesSite = (item) => /\bwcag\b|web content accessibility/i.test(item.text || '');
  const page = site.contentPages.find((item) => (
    /\baccessib/i.test(`${item.title} ${(item.headings || []).slice(0, 3).map((heading) => heading.text).join(' ')} ${new URL(item.url).pathname.replace(/[-_/]/g, ' ')}`)
    && (describesSite(item) || /\baccessibility statement\b/i.test(item.text || ''))
  )) || site.contentPages.find((item) => describesSite(item) && /\baccessibility statement\b/i.test(item.text || '')) || null;
  if (!page) return { page: null, absent: [] };
  const text = page.text || '';
  const parts = {
    'the compliance level': /\bwcag\b|\b(?:fully|partially|not) compliant\b|\bconforms?\b/i.test(text),
    'known problems': /\bnot (?:fully )?accessible\b|\bnon[ -]?(?:accessible|compliance|compliant)\b|\bknown (?:issues|problems|limitations)\b|\b(?:may|might) not be\b|\bnot compatible\b/i.test(text),
    'other formats': /\b(?:alternative|different|accessible|other) formats?\b|\blarge print\b|\beasy read\b|\baudio\b|\bbraille\b/i.test(text),
    'who to contact': /\b(?:contact|email|phone|call|report)\b/i.test(text),
    'how to take a complaint further': /\bequality advisory\b|\beass\b|\benforcement\b|\behrc\b|equality and human rights/i.test(text),
    'when it was tested': /\b(?:tested|last reviewed|reviewed on|prepared on|last updated|evaluat(?:ed|ion)|audit(?:ed)?)\b/i.test(text),
  };
  return { page, absent: Object.keys(parts).filter((name) => !parts[name]) };
}

// ---- Test results -----------------------------------------------------------

/** Whether a page is news or a staff profile, where old dates are expected. */
export const isDatedPage = (site, page) => /\/(?:news|blog|category|articles?|posts?|events?|newsletters?|archive|20\d\d)(?:\/|-|$)/i.test(new URL(page.url).pathname)
  || site.topicScore(page, 'staff') >= 2 || site.topicScore(page, 'newsletter') >= 2;

/** Pages, or failing that headed sections, about getting test results. */
export function resultsPlaces(site) {
  const places = site.topicPages('test_results').map((page) => ({
    page,
    text: [...site.mainBlocks(page).map((block) => block.text), ...(page.sections || []).map((section) => section.heading)].join('\n'),
    links: site.bodyLinks(page, () => true),
  }));
  return places.length ? places : site.sections(site.pages, /\b(?:test|blood|x-?ray)s?\b.{0,20}\bresults?\b|^results$/i)
    .filter((section) => wordCount(section.text) >= 8);
}

export const mentionsPhone = (text) => hasPhoneNumber(text) || /\b(?:call|calling|phone|phoning|telephone|ring)\b/i.test(text);

export const NOMINATE = /\bnominat\w*\b.{0,60}\b(?:pharmac|chemist)\w*|\b(?:pharmac|chemist)\w*\b.{0,60}\bnominat|\b(?:choose|change|choice of)\b.{0,30}\b(?:pharmac|chemist)\w*/i;
export const UPDATE_DETAILS = /\b(?:chang|updat|mov)\w*\b.{0,40}\b(?:address|contact details|personal details|phone number|your details)\b/i;

// ---- Ratings used by more than one criterion --------------------------------

/** "Covered with a way to act", "only mentioned" or "missing". */
export function rateContent(site, {
  topics, pages, info, action, lacking, name,
}) {
  const places = pages?.length ? pages : site.contentPages;
  const said = site.says(places, info) || site.says(site.contentPages, info);
  if (!said) return missing(site, topics, `Nothing about ${name} was found.`);
  return action(said.page, places)
    ? well(`${capital(name)} is explained: ${quote(said.quote)}`, said.page)
    : adequate(`${capital(name)} is mentioned, but ${lacking}: ${quote(said.quote)}`, said.page);
}

/** A compliance row that NHS England says a rated item already covers. */
export const inherit = (id) => (site, ratings) => {
  const source = ratings[id];
  const page = { url: source.pageUrl };
  if (source.status === 'to_check') return toCheck(source.evidence, page);
  return source.status === 'inadequate' ? fail(source.evidence, page) : pass(source.evidence, page);
};

/** Passes when the site says something, or has a page whose link says it. */
export const mentions = (pattern, topics, passText, failText, except = null) => (site) => {
  const hit = site.says(site.contentPages, pattern, { except });
  if (hit) return pass(`${passText}: ${quote(hit.quote)}`, hit.page);
  const link = site.links.find((item) => !item.document && pattern.test(item.label));
  if (link) return pass(`${passText}: a link called ${quote(link.label, 80)}.`, link.page);
  return missing(site, topics, failText, 'fail');
};
