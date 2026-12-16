import { MATCH_THRESHOLDS, MATCH_WEIGHTS, SELF_VERIFICATION } from './constants.js';
import { OdsUnavailableError } from './errors.js';
import { canonicalWebsiteHost, normalizeSubmittedUrl } from './urlSafety.js';
import { normalizeOdsCode } from './ods.js';
import { extractPostcodes } from './pageParser.js';

// Each discovery search and candidate lookup spends the inspection's shared
// request budget, so discovery is bounded well below it.
const MAX_POSTCODE_SEARCHES = 3;
const MAX_NAME_SEARCHES = 2;
const MAX_CANDIDATE_LOOKUPS = 6;

// Words that carry no practice identity. Page-chrome words ("welcome to our
// website") are included because they otherwise dilute the Dice similarity of
// an obvious heading match.
const GENERIC_NAME_WORDS = new Set([
  'and', 'at', 'centre', 'center', 'health', 'medical', 'nhs', 'practice', 'surgery', 'the', 'gp', 'group',
  'welcome', 'home', 'our', 'your', 'website', 'patients', 'patient', 'online', 'services', 'service',
  'information', 'doctors', 'partnership',
]);

// Host labels that describe the registry rather than the practice.
const REGISTRY_HOST_LABELS = new Set([
  'www', 'nhs', 'uk', 'co', 'org', 'com', 'net', 'gov', 'ac', 'scot', 'wales', 'cymru',
]);

const clean = (value, max = 500) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const digits = (value) => clean(value).replace(/\D/g, '');
const postcodeKey = (value) => clean(value).toUpperCase().replace(/\s/g, '');

export function nameTokens(value) {
  return new Set(clean(value).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
    .filter((word) => word.length >= 3 && !GENERIC_NAME_WORDS.has(word)));
}

function distinctiveTokens(value) {
  return [...nameTokens(value)].filter((token) => token.length >= MATCH_THRESHOLDS.distinctiveTokenLength);
}

// "NG1 1AA" -> "NG1". A shared postcode district is weak on its own but is
// meaningful corroboration for a practice whose full postcode only appears on
// a subpage the validator has not opened.
export function postcodeDistrict(value) {
  const match = /^([A-Z]{1,2}\d[A-Z\d]?)\d[A-Z]{2}$/.exec(postcodeKey(value));
  return match ? match[1] : '';
}

// UK numbers vary in area-code length, so compare a fixed leading run of
// digits. This separates 0115 from 0161 without claiming an exact match.
export function telephoneArea(value) {
  const national = digits(value).replace(/^44/, '0');
  return national.length >= 8 ? national.slice(0, 5) : '';
}

// The registrable part of the host, with registry labels removed:
// "www.orchardsurgery.nhs.uk" -> "orchardsurgery".
export function websiteNameSlug(websiteUrl) {
  try {
    return normalizeSubmittedUrl(websiteUrl).hostname.toLowerCase().split('.')
      .filter((label) => label && !REGISTRY_HOST_LABELS.has(label))
      .join('')
      .replace(/[^a-z0-9]/g, '');
  } catch {
    return '';
  }
}

// Practices overwhelmingly name their domain after themselves, so this is
// strong evidence that is hard for an unrelated site to satisfy by accident.
export function domainNameMatch(websiteUrl, organisationName) {
  const slug = websiteNameSlug(websiteUrl);
  if (slug.length < MATCH_THRESHOLDS.distinctiveTokenLength) return false;
  return distinctiveTokens(organisationName).some((token) => slug.includes(token));
}

export function nameSimilarity(left, right) {
  const a = nameTokens(left);
  const b = nameTokens(right);
  if (!a.size || !b.size) return 0;
  const shared = [...a].filter((token) => b.has(token)).length;
  // Dice similarity penalises a short/generic name that merely happens to be
  // contained within a much longer organisation name. The previous
  // smaller-set denominator treated that containment as a perfect match.
  return (2 * shared) / (a.size + b.size);
}

function websiteHost(value) {
  try {
    return canonicalWebsiteHost(normalizeSubmittedUrl(value).hostname);
  } catch {
    return null;
  }
}

const SHARED_WEBSITE_HOSTS = new Set([
  'nhs.uk', 'www.nhs.uk', 'service.nhs.uk', 'www.service.nhs.uk',
  'facebook.com', 'www.facebook.com',
]);

// Only NHS organisations can hold an nhs.uk name, so a practice-specific
// nhs.uk host is a genuine trust signal. Shared national hosts are excluded
// because they say nothing about an individual practice.
export function restrictedNhsHost(websiteUrl) {
  try {
    const { hostname } = normalizeSubmittedUrl(websiteUrl);
    if (SHARED_WEBSITE_HOSTS.has(hostname.toLowerCase())) return false;
    return canonicalWebsiteHost(hostname).endsWith('.nhs.uk');
  } catch {
    return false;
  }
}

export function authoritativeWebsiteMatch(websiteUrl, odsWebsite) {
  try {
    const inspected = normalizeSubmittedUrl(websiteUrl);
    const authoritative = normalizeSubmittedUrl(odsWebsite);
    if (canonicalWebsiteHost(inspected.hostname) !== canonicalWebsiteHost(authoritative.hostname)) return false;
    const authoritativePath = authoritative.pathname.replace(/\/+$/, '') || '/';
    const inspectedPath = inspected.pathname.replace(/\/+$/, '') || '/';
    if (authoritativePath !== '/') {
      return inspectedPath === authoritativePath || inspectedPath.startsWith(`${authoritativePath}/`);
    }
    return !SHARED_WEBSITE_HOSTS.has(authoritative.hostname.toLowerCase());
  } catch {
    return false;
  }
}

// A page's <h1> is a deliberate identity statement. Lower-level headings are
// frequently sidebar widgets, calls-to-action or navigation ("Primary
// Sidebar", "Get support from your GP") that dilute the Dice similarity below
// even though the h1 alone would match strongly. Only fall back to the wider
// heading set when the page has no h1 to anchor on.
function pageIdentityName(page) {
  const headings = page?.headings || [];
  const identityHeadings = headings.filter((heading) => heading.level === 1);
  const relevant = (identityHeadings.length ? identityHeadings : headings).slice(0, 4);
  return `${page?.title || ''} ${relevant.map((heading) => heading.text).join(' ')}`;
}

// Postcodes in the title, description or h1 are the page's own address.
// Body postcodes also include car parks, clinics, hubs and neighbouring
// practices, and the practice's own address is usually last, in the footer.
export function identityPostcodes(page) {
  const h1 = (page?.headings || []).filter((heading) => heading.level === 1).map((heading) => heading.text);
  return extractPostcodes([page?.title, page?.description, ...h1].join(' '));
}

// Identity postcodes first, then body postcodes in document order.
export function pagePostcodes(page) {
  const seen = new Set();
  return [...identityPostcodes(page), ...(page?.postcodes || [])].filter((postcode) => {
    const key = postcodeKey(postcode);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const PRACTICE_NAME_WORD = /\b(?:surgery|medical|practice|health|clinic|doctors|partnership|group|centre|center)\b/i;
const TITLE_SEPARATOR = /\s+[|–—:»·-]\s+|\s*[|»·]\s*/;

// ODS name search matches a contiguous phrase, so greetings and a leading
// "The" must go: "Welcome To The Atherstone Surgery" finds nothing, while
// "Atherstone Surgery" finds THE ATHERSTONE SURGERY.
export function searchableName(value) {
  return clean(value, 120)
    .replace(/^(?:welcome|home(?:\s*page)?)\b[\s,:!-]*(?:to\s+)?/i, '')
    .replace(/^the\s+/i, '')
    .replace(/[\s!.,:;-]+$/, '')
    .trim();
}

// The h1 and each title segment are candidate practice names. Segments with
// digits are addresses; names with a practice word are tried first.
export function nameSearchQueries(page) {
  const h1 = (page?.headings || []).find((heading) => heading.level === 1)?.text;
  const seen = new Set();
  return [h1, ...clean(page?.title, 300).split(TITLE_SEPARATOR)]
    .map(searchableName)
    .filter((name) => name.length >= 4 && !/\d/.test(name) && nameTokens(name).size > 0)
    .sort((left, right) => Number(PRACTICE_NAME_WORD.test(right)) - Number(PRACTICE_NAME_WORD.test(left)))
    .filter((name) => {
      const key = name.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, MAX_NAME_SEARCHES);
}

// Whether the record shares a word with a name the page gives itself or with
// its domain. Unlike the scored name match, this is not diluted by a long
// title or by sidebar headings on a page without an h1, so it only fails
// when the page plainly names some other practice.
export function sharesStatedName(page, websiteUrl, organisation) {
  const statedTokens = new Set(nameSearchQueries(page).flatMap((name) => [...nameTokens(name)]));
  const slug = websiteNameSlug(websiteUrl);
  return [...nameTokens(organisation?.name)].some((token) => (
    statedTokens.has(token) || (token.length >= 4 && slug.includes(token))
  ));
}

function statesOwnName(page) {
  return nameSearchQueries(page).some((name) => nameTokens(name).size > 0);
}

// The words of a name with spelling, case and punctuation differences removed:
// "The Caen Medical Centre" and "CAEN MEDICAL CENTER" give the same key.
function exactNameKey(value) {
  return clean(value).toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, '')
    .split(/\s+/)
    .filter((word) => word && word !== 'the')
    .map((word) => (word === 'center' ? 'centre' : word))
    .join(' ');
}

// A page that calls itself exactly what the NHS record is called is a strong
// match however short the distinctive word is. Names made only of generic
// words ("The Surgery") identify nobody, so they are excluded.
export function exactNameMatch(page, organisation) {
  if (!nameTokens(organisation?.name).size) return false;
  const key = exactNameKey(organisation.name);
  return nameSearchQueries(page).some((name) => exactNameKey(name) === key);
}

export function scorePracticeEvidence({ page, websiteUrl, organisation, uniqueCandidate = false }) {
  const publishedPostcodes = pagePostcodes(page);
  const pagePostcodeKeys = new Set(publishedPostcodes.map(postcodeKey));
  const pageDistricts = new Set(publishedPostcodes.map(postcodeDistrict).filter(Boolean));
  const pagePhones = (page?.phones || []).map(digits).filter((value) => value.length >= 6);
  const pageCodes = new Set((page?.publishedOdsCodes || []).map(normalizeOdsCode).filter(Boolean));
  const exactDomain = (organisation?.websites || []).some((authoritative) => authoritativeWebsiteMatch(websiteUrl, authoritative));
  const exactCode = Boolean(organisation?.odsCode && pageCodes.has(organisation.odsCode));
  const exactPostcode = pagePostcodeKeys.has(postcodeKey(organisation?.address?.postcode));
  const organisationDistrict = postcodeDistrict(organisation?.address?.postcode);
  const districtMatch = !exactPostcode && Boolean(organisationDistrict) && pageDistricts.has(organisationDistrict);
  const phoneMatch = (organisation?.telephoneKeys || []).some((odsPhone) => pagePhones.some((pagePhone) => (
    pagePhone.endsWith(odsPhone) || odsPhone.endsWith(pagePhone)
  )));
  const organisationPhoneAreas = new Set((organisation?.telephoneKeys || []).map(telephoneArea).filter(Boolean));
  const phoneAreaMatch = !phoneMatch
    && (page?.phones || []).some((pagePhone) => organisationPhoneAreas.has(telephoneArea(pagePhone)));

  const pageName = pageIdentityName(page);
  const similarity = nameSimilarity(pageName, organisation?.name);
  const pageNameTokens = nameTokens(pageName);
  const organisationNameTokens = nameTokens(organisation?.name);
  const sharedNameTokens = [...pageNameTokens].filter((token) => organisationNameTokens.has(token)).length;
  const nameEvidenceEligible = pageNameTokens.size >= 1 && organisationNameTokens.size >= 1;
  const exactName = exactNameMatch(page, organisation);
  const strongNameMatch = exactName || (nameEvidenceEligible
    && similarity >= MATCH_THRESHOLDS.strongNameSimilarity
    && sharedNameTokens >= 2);
  // Many practice names reduce to a single distinctive word once generic
  // words are removed ("Hollybush Surgery"). Requiring two shared tokens made
  // name evidence unavailable to those practices entirely.
  const distinctiveTokenNameMatch = !strongNameMatch
    && nameEvidenceEligible
    && sharedNameTokens >= 1
    && similarity >= MATCH_THRESHOLDS.strongNameSimilarity
    && distinctiveTokens(organisation?.name).some((token) => pageNameTokens.has(token));
  const partialNameMatch = !strongNameMatch
    && !distinctiveTokenNameMatch
    && nameEvidenceEligible
    && sharedNameTokens >= 1
    && similarity >= MATCH_THRESHOLDS.partialNameSimilarity;
  const nameMatch = strongNameMatch || distinctiveTokenNameMatch || partialNameMatch;
  const domainName = domainNameMatch(websiteUrl, organisation?.name);
  const nhsHost = restrictedNhsHost(websiteUrl);

  const evidence = [];
  let score = 0;
  const award = (points, message) => {
    score += points;
    evidence.push(message);
  };

  if (exactDomain) {
    award(MATCH_WEIGHTS.exactDomain, 'The website domain exactly matches the authoritative ODS contact address and its path constraint.');
  }
  if (exactCode) {
    award(MATCH_WEIGHTS.publishedOdsCode, `The inspected public page publishes ODS code ${organisation.odsCode}.`);
  }
  if (exactPostcode) {
    award(MATCH_WEIGHTS.exactPostcode, `The inspected public page and ODS record share postcode ${organisation.address.postcode}.`);
  } else if (districtMatch) {
    award(MATCH_WEIGHTS.postcodeDistrict, `The inspected public page and ODS record share postcode district ${organisationDistrict}.`);
  }
  if (phoneMatch) {
    award(MATCH_WEIGHTS.telephone, 'A published telephone number matches the ODS record.');
  } else if (phoneAreaMatch) {
    award(MATCH_WEIGHTS.telephoneArea, 'A published telephone number shares the local area code of the ODS record.');
  }
  if (strongNameMatch) {
    award(MATCH_WEIGHTS.strongName, 'The practice name strongly matches the ODS record.');
  } else if (distinctiveTokenNameMatch) {
    award(MATCH_WEIGHTS.distinctiveTokenName, 'The page heading shares the distinctive practice name in the ODS record.');
  } else if (partialNameMatch) {
    award(MATCH_WEIGHTS.partialName, 'The practice name partially matches the ODS record.');
  }
  if (domainName) {
    award(MATCH_WEIGHTS.domainName, 'The website domain is named after the practice in the ODS record.');
  }
  if (uniqueCandidate) {
    award(MATCH_WEIGHTS.uniqueOdsCandidate, 'This is the only active GP practice record that plausibly matches the published details.');
  }
  if (nhsHost) {
    award(MATCH_WEIGHTS.restrictedNhsHost, 'The website uses a restricted nhs.uk domain, which only NHS organisations can hold.');
  }

  // A direct link ties this page to this record. Everything else only
  // corroborates, so at least one direct link is always required.
  const directIdentityLink = exactDomain || exactCode || exactPostcode || phoneMatch || nameMatch;
  const signalCount = [
    exactDomain, exactCode, exactPostcode, districtMatch, phoneMatch, phoneAreaMatch,
    nameMatch, domainName, uniqueCandidate,
  ].filter(Boolean).length;

  return {
    score,
    evidence,
    exactDomain,
    exactCode,
    exactPostcode,
    districtMatch,
    phoneMatch,
    phoneAreaMatch,
    nameSimilarity: similarity,
    sharedNameTokens,
    nameEvidenceEligible,
    exactNameMatch: exactName,
    strongNameMatch,
    distinctiveTokenNameMatch,
    partialNameMatch,
    nameMatch,
    domainNameMatch: domainName,
    restrictedNhsHost: nhsHost,
    uniqueCandidate,
    directIdentityLink,
    signalCount,
  };
}

function publicPractice(organisation) {
  if (!organisation) return null;
  return {
    name: organisation.name,
    odsCode: organisation.odsCode,
    status: organisation.status,
    active: String(organisation.status).toUpperCase() === 'ACTIVE',
    websiteDomain: (organisation.websites || []).map(websiteHost).find(Boolean) || '',
    address: {
      lines: organisation.address?.lines || [],
      town: organisation.address?.town || '',
      postcode: organisation.address?.postcode || '',
      country: organisation.address?.country || '',
    },
    telephone: organisation.telephones?.[0] || '',
    practiceType: organisation.isActiveBranch ? 'branch' : 'practice',
  };
}

function unable(reason, { evidence = [], practice = null } = {}) {
  return {
    state: 'unable',
    label: 'Unable to verify',
    reason,
    evidence,
    practice: publicPractice(practice),
    // Automated matching is best-effort. A person who knows the practice can
    // confirm it themselves, and that declaration is recorded for review.
    canSelfVerify: true,
  };
}

export function countServiceSignals(page) {
  return [
    'appointments', 'registration', 'prescriptions', 'onlineConsultation', 'urgent',
    'homeVisit', 'testResults', 'referrals',
  ].filter((key) => page?.signals?.[key]).length;
}

function evaluateCandidate(page, websiteUrl, organisation, {
  suppliedCode = false,
  uniqueCandidate = false,
  nameAmbiguous = false,
  sharedPostcode = false,
} = {}) {
  if (!organisation) return unable('No organisation matching that ODS code was found.');
  if (!organisation.isEngland) {
    return unable('The ODS record is not an NHS organisation located in England.', { practice: organisation });
  }
  if (!organisation.isActiveGpPractice && !organisation.isActiveBranch) {
    return unable('The ODS record is not an active GP practice or branch record.', { practice: organisation });
  }
  if (organisation.isActiveBranch && organisation.branchParentVerified !== true) {
    return unable('The active branch could not be linked to an active parent GP practice in ODS.', { practice: organisation });
  }
  const match = scorePracticeEvidence({ page, websiteUrl, organisation, uniqueCandidate });
  const serviceSignalCount = countServiceSignals(page);
  if (match.exactDomain) {
    return {
      state: 'verified',
      label: 'Verified GP practice',
      reason: 'Strong evidence links this website to the active ODS practice record.',
      evidence: match.evidence,
      practice: publicPractice(organisation),
      confidenceScore: match.score,
    };
  }
  // A page that publishes the ODS code is making a deliberate identity
  // statement. With any second signal agreeing, that is authoritative enough.
  if (match.exactCode && match.signalCount >= MATCH_THRESHOLDS.minEvidenceSignals) {
    return {
      state: 'verified',
      label: 'Verified GP practice',
      reason: 'The website publishes the ODS code of the active practice record and its other published details agree.',
      evidence: match.evidence,
      practice: publicPractice(organisation),
      confidenceScore: match.score,
    };
  }
  // Practice names repeat across the country ("Church Street Surgery"). With
  // nothing locating this website, choosing between equally named records
  // would be a guess, and a report attributed to the wrong practice is worse
  // than asking for the ODS code.
  const localityAgreement = match.exactCode || match.exactPostcode || match.districtMatch
    || match.phoneMatch || match.phoneAreaMatch;
  if (nameAmbiguous && !localityAgreement) {
    return unable(
      'Several active GP practices share this name and nothing on the website identifies which one it is. Add the practice ODS code to continue.',
      { evidence: match.evidence, practice: organisation },
    );
  }
  // The page names its practice and this record is a different one.
  // Homepages give postcodes for car parks, clinics, open days, hubs and
  // neighbouring practices, so a body postcode alone would attribute the
  // report to whichever practice happens to share it. The record must instead
  // be tied to the page by its telephone number, or by the address the page
  // gives as its own when no other practice shares that postcode.
  const namesAnotherPractice = !suppliedCode && !match.nameMatch && !match.domainNameMatch
    && statesOwnName(page) && !sharesStatedName(page, websiteUrl, organisation);
  const organisationPostcode = postcodeKey(organisation.address?.postcode);
  const ownAddressPostcode = match.exactPostcode && !sharedPostcode
    && identityPostcodes(page).some((postcode) => postcodeKey(postcode) === organisationPostcode);
  if (namesAnotherPractice && !match.exactCode && !match.phoneMatch && !ownAddressPostcode) {
    return unable(
      'The website names a different practice from the NHS records found for the details it publishes. Add the practice ODS code to continue.',
      { evidence: match.evidence },
    );
  }
  const threshold = suppliedCode
    ? MATCH_THRESHOLDS.likelyWithSuppliedOdsCode
    : MATCH_THRESHOLDS.likely;
  // The code a person types in is itself an independent identifier. When the
  // record it names has the website's full postcode or its exact name, two
  // separate sources agree, even if ODS lists the practice under a partner.
  const requiredSignals = suppliedCode && (match.exactPostcode || match.exactNameMatch)
    ? 1
    : MATCH_THRESHOLDS.minEvidenceSignals;
  if (
    match.score >= threshold
    && match.directIdentityLink
    && match.signalCount >= requiredSignals
    && serviceSignalCount >= MATCH_THRESHOLDS.minServiceSignals
  ) {
    return {
      state: 'likely',
      label: 'Likely GP practice',
      reason: 'Multiple public identifiers link this website to the active ODS practice record.',
      evidence: match.evidence,
      practice: publicPractice(organisation),
      confidenceScore: match.score,
    };
  }
  return unable(
    'There was not enough public evidence to link this website safely to the active ODS record.',
    { evidence: match.evidence, practice: organisation },
  );
}

/**
 * Replace a failed automated match with a user declaration. The report keeps
 * the automated outcome so a reader can always see that NHS organisation data
 * did not confirm the practice.
 */
export function selfDeclaredValidation({ declaration, validation, websiteUrl } = {}) {
  const practiceName = clean(declaration?.practiceName, SELF_VERIFICATION.maxPracticeNameLength);
  const odsCode = normalizeOdsCode(declaration?.odsCode) || '';
  const automatedPractice = validation?.practice || null;
  return {
    state: 'self_declared',
    label: 'Self-verified by user',
    reason: 'The person requesting this inspection confirmed that this is the official public website of their GP practice. NHS organisation data did not confirm the match automatically.',
    evidence: [
      ...(validation?.evidence || []),
      `Self-verified as “${practiceName}”${odsCode ? ` (ODS code ${odsCode} as supplied)` : ''}.`,
      'This declaration was recorded for administrator review.',
    ],
    practice: {
      name: practiceName,
      odsCode,
      status: 'Self-declared',
      active: null,
      websiteDomain: canonicalWebsiteHostOrEmpty(websiteUrl),
      address: automatedPractice?.address || { lines: [], town: '', postcode: '', country: '' },
      telephone: automatedPractice?.telephone || '',
      practiceType: 'practice',
    },
    selfDeclared: true,
    automatedState: validation?.state || 'unable',
    automatedReason: validation?.reason || '',
    confidenceScore: 0,
  };
}

function canonicalWebsiteHostOrEmpty(websiteUrl) {
  return websiteHost(websiteUrl) || '';
}

/**
 * Uniqueness is what keeps softer name matching safe. A practice name that
 * several active records answer to ("Church Street Surgery") must not be
 * accepted on name evidence alone, but a name or postcode that identifies
 * exactly one active candidate is real corroboration.
 */
function candidateAmbiguity(summary, candidates, page, inferredName) {
  const summaryPostcode = postcodeKey(summary?.postcode);
  const atPostcode = candidates.filter((candidate) => postcodeKey(candidate.postcode) === summaryPostcode).length;
  const uniquePostcode = Boolean(
    summaryPostcode
    && pagePostcodes(page).some((postcode) => postcodeKey(postcode) === summaryPostcode)
    && atPostcode === 1,
  );
  const comparable = candidates.filter((candidate) => (
    nameSimilarity(inferredName, candidate.name) >= MATCH_THRESHOLDS.strongNameSimilarity
  ));
  return {
    uniqueCandidate: uniquePostcode
      || (comparable.length === 1 && comparable[0]?.odsCode === summary?.odsCode),
    nameAmbiguous: comparable.length > 1,
    // Health centres house several practices under one postcode.
    sharedPostcode: atPostcode > 1,
  };
}

// Whether the page's own name or domain agrees with this record.
function namesAgree(page, websiteUrl, organisation) {
  const match = scorePracticeEvidence({ page, websiteUrl, organisation });
  return match.nameMatch || match.domainNameMatch || sharesStatedName(page, websiteUrl, organisation);
}

async function verifyBranchParent(organisation, odsClient, signal) {
  if (!organisation?.isActiveBranch) return organisation;
  const parentLink = (organisation.relationships || []).find((relationship) => (
    String(relationship.status).toUpperCase() === 'ACTIVE'
    && relationship.targetRoleId === 'RO177'
    && relationship.targetOdsCode
  ));
  if (!parentLink) return { ...organisation, branchParentVerified: false };
  const parent = await odsClient.getOrganisation(parentLink.targetOdsCode, { signal });
  return {
    ...organisation,
    branchParentVerified: Boolean(parent?.isActiveGpPractice && parent?.isEngland),
    parentPracticeOdsCode: parent?.odsCode || null,
  };
}

export async function validatePractice({ page, websiteUrl, odsCode, odsClient, signal, progress } = {}) {
  await progress?.({ id: 'validation', label: 'Verify practice', message: 'Checking public NHS organisation records.' });
  try {
    const suppliedCode = normalizeOdsCode(odsCode);
    if (odsCode && !suppliedCode) {
      return unable('Enter a valid ODS code using letters and numbers only.');
    }

    const evaluated = [];
    const publishedCode = (page?.publishedOdsCodes || []).map(normalizeOdsCode).find(Boolean);
    if (suppliedCode || publishedCode) {
      let organisation = await odsClient.getOrganisation(suppliedCode || publishedCode, { signal });
      organisation = await verifyBranchParent(organisation, odsClient, signal);
      const validation = evaluateCandidate(page, websiteUrl, organisation, { suppliedCode: Boolean(suppliedCode) });
      // A user-supplied code is an explicit instruction, so its verdict
      // stands. A code published on the page can be stale or belong to a PCN,
      // so a failure there falls through to ordinary discovery instead of
      // ending the inspection.
      if (suppliedCode || validation.state !== 'unable') return validation;
      evaluated.push(validation);
    }

    // The first h1 is often page chrome ("Home Page"), which cannot rank the
    // several practices that share a health centre postcode.
    const nameQueries = nameSearchQueries(page);
    const inferredName = nameQueries[0]
      || clean((page?.headings || []).find((heading) => heading.level === 1)?.text || page?.title, 120);
    const publishedPostcodeKeys = pagePostcodes(page).map(postcodeKey);
    const seenCandidates = new Set();
    let searchedAnything = false;
    let lookups = 0;

    // Discovery routes are tried in order of precision and stop as soon as one
    // identifies the practice. The page's own address is searched first, then
    // other postcodes, then the name. Falling through matters: a homepage
    // that publishes a branch, hub or car-park postcode must still reach the
    // route that names the practice.
    const searchRoutes = [
      ...pagePostcodes(page).slice(0, MAX_POSTCODE_SEARCHES).map((postcode) => ({ postcode })),
      ...nameQueries.map((name) => ({ name })),
    ];
    for (const route of searchRoutes) {
      if (lookups >= MAX_CANDIDATE_LOOKUPS) break;
      const candidates = (await odsClient.search({ ...route, signal }))
        .filter((candidate) => candidate.odsCode && !seenCandidates.has(candidate.odsCode));
      if (!candidates.length) continue;
      searchedAnything = true;
      candidates.forEach((candidate) => seenCandidates.add(candidate.odsCode));

      const rankedSummaries = [...candidates].sort((left, right) => {
        const leftPostcode = publishedPostcodeKeys.includes(postcodeKey(left.postcode)) ? 2 : 0;
        const rightPostcode = publishedPostcodeKeys.includes(postcodeKey(right.postcode)) ? 2 : 0;
        return (rightPostcode + nameSimilarity(inferredName, right.name))
          - (leftPostcode + nameSimilarity(inferredName, left.name));
      });

      let routeMatched = false;
      for (const summary of rankedSummaries.slice(0, 3)) {
        if (lookups >= MAX_CANDIDATE_LOOKUPS) break;
        lookups += 1;
        let organisation = await odsClient.getOrganisation(summary.odsCode, { signal });
        if (!organisation) continue;
        organisation = await verifyBranchParent(organisation, odsClient, signal);
        const validation = evaluateCandidate(page, websiteUrl, organisation, {
          ...candidateAmbiguity(summary, candidates, page, inferredName),
        });
        evaluated.push(validation);
        if (validation.state === 'verified') return validation;
        // A match the page's own name does not support (a telephone or
        // own-address match under an ODS legal name) is kept, but later
        // routes may still find the practice the page names, which then
        // outscores it.
        if (validation.state === 'likely' && namesAgree(page, websiteUrl, organisation)) routeMatched = true;
      }
      if (routeMatched) break;
    }

    if (!searchedAnything) {
      return evaluated[0]
        || unable('No plausible active GP practice record could be found from the homepage details.');
    }
    const likely = evaluated.filter((result) => result.state === 'likely')
      .sort((left, right) => (right.confidenceScore || 0) - (left.confidenceScore || 0))[0];
    return likely || evaluated[0] || unable('ODS candidates were found, but their records could not be checked.');
  } catch (error) {
    if (signal?.aborted) throw signal.reason || error;
    if (error?.name === 'AbortError' || error?.code === 'ABORT_ERR') throw error;
    if (error instanceof OdsUnavailableError) {
      return unable(error.publicMessage || error.message, { evidence: ['ODS verification was temporarily unavailable.'] });
    }
    return unable('Practice verification could not be completed safely.', {
      evidence: ['An unexpected verification step could not be completed.'],
    });
  } finally {
    await progress?.({ id: 'validation', label: 'Verify practice', message: 'Practice verification completed.', completed: 1, total: 1 });
  }
}
