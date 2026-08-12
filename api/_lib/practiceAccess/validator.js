import { OdsUnavailableError } from './errors.js';
import { canonicalWebsiteHost, normalizeSubmittedUrl } from './urlSafety.js';
import { normalizeOdsCode } from './ods.js';

const GENERIC_NAME_WORDS = new Set([
  'and', 'at', 'centre', 'center', 'health', 'medical', 'nhs', 'practice', 'surgery', 'the', 'gp', 'group',
]);

const clean = (value, max = 500) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const digits = (value) => clean(value).replace(/\D/g, '');
const postcodeKey = (value) => clean(value).toUpperCase().replace(/\s/g, '');

export function nameTokens(value) {
  return new Set(clean(value).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
    .filter((word) => word.length >= 3 && !GENERIC_NAME_WORDS.has(word)));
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

export function scorePracticeEvidence({ page, websiteUrl, organisation }) {
  const pagePostcodes = new Set((page?.postcodes || []).map(postcodeKey));
  const pagePhones = (page?.phones || []).map(digits).filter((value) => value.length >= 6);
  const pageCodes = new Set((page?.publishedOdsCodes || []).map(normalizeOdsCode).filter(Boolean));
  const exactDomain = (organisation?.websites || []).some((authoritative) => authoritativeWebsiteMatch(websiteUrl, authoritative));
  const exactCode = organisation?.odsCode && pageCodes.has(organisation.odsCode);
  const exactPostcode = pagePostcodes.has(postcodeKey(organisation?.address?.postcode));
  const phoneMatch = (organisation?.telephoneKeys || []).some((odsPhone) => pagePhones.some((pagePhone) => (
    pagePhone.endsWith(odsPhone) || odsPhone.endsWith(pagePhone)
  )));
  const pageName = pageIdentityName(page);
  const similarity = nameSimilarity(pageName, organisation?.name);
  const pageNameTokens = nameTokens(pageName);
  const organisationNameTokens = nameTokens(organisation?.name);
  const sharedNameTokens = [...pageNameTokens].filter((token) => organisationNameTokens.has(token)).length;
  const nameEvidenceEligible = pageNameTokens.size >= 2 && organisationNameTokens.size >= 2;
  const strongNameMatch = nameEvidenceEligible && similarity >= 0.75 && sharedNameTokens >= 2;

  const evidence = [];
  let score = 0;
  if (exactDomain) {
    score += 8;
    evidence.push('The website domain exactly matches the authoritative ODS contact address and its path constraint.');
  }
  if (exactCode) {
    score += 7;
    evidence.push(`The inspected public page publishes ODS code ${organisation.odsCode}.`);
  }
  if (exactPostcode) {
    score += 4;
    evidence.push(`The inspected public page and ODS record share postcode ${organisation.address.postcode}.`);
  }
  if (phoneMatch) {
    score += 4;
    evidence.push('A published telephone number matches the ODS record.');
  }
  if (strongNameMatch) {
    score += 3;
    evidence.push('The practice name strongly matches the ODS record.');
  } else if (nameEvidenceEligible && similarity >= 0.45 && sharedNameTokens >= 1) {
    score += 1;
    evidence.push('The practice name partially matches the ODS record.');
  }
  return {
    score,
    evidence,
    exactDomain,
    exactCode,
    exactPostcode,
    phoneMatch,
    nameSimilarity: similarity,
    sharedNameTokens,
    nameEvidenceEligible,
    strongNameMatch,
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
  };
}

function evaluateCandidate(page, websiteUrl, organisation, {
  suppliedCode = false,
  uniqueExactPostcodeCandidate = false,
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
  const match = scorePracticeEvidence({ page, websiteUrl, organisation });
  const serviceSignalCount = [
    'appointments', 'registration', 'prescriptions', 'onlineConsultation', 'urgent',
    'homeVisit', 'testResults', 'referrals',
  ].filter((key) => page?.signals?.[key]).length;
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
  const independentStrongMatch = match.exactPostcode || match.phoneMatch || match.strongNameMatch;
  let trustedNhsPostcodeMatch = false;
  try {
    const host = canonicalWebsiteHost(normalizeSubmittedUrl(websiteUrl).hostname);
    trustedNhsPostcodeMatch = host.endsWith('.nhs.uk')
      && uniqueExactPostcodeCandidate
      && match.exactPostcode
      && match.sharedNameTokens >= 1
      && serviceSignalCount >= 2;
  } catch {
    trustedNhsPostcodeMatch = false;
  }
  if (
    (match.score >= 7 || (suppliedCode && match.score >= 5))
    && independentStrongMatch
    && serviceSignalCount >= 2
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
  if (trustedNhsPostcodeMatch) {
    return {
      state: 'likely',
      label: 'Likely GP practice',
      reason: 'A restricted NHS website, its practice branding and a unique active ODS postcode match identify this practice.',
      evidence: [
        ...match.evidence,
        'The inspected .nhs.uk website shares distinctive practice branding with the only active ODS candidate at the published postcode.',
      ],
      practice: publicPractice(organisation),
      confidenceScore: Math.max(5, match.score),
    };
  }
  return unable(
    'There was not enough public evidence to link this website safely to the active ODS record.',
    { evidence: match.evidence, practice: organisation },
  );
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

    const publishedCode = (page?.publishedOdsCodes || []).map(normalizeOdsCode).find(Boolean);
    if (suppliedCode || publishedCode) {
      let organisation = await odsClient.getOrganisation(suppliedCode || publishedCode, { signal });
      organisation = await verifyBranchParent(organisation, odsClient, signal);
      return evaluateCandidate(page, websiteUrl, organisation, { suppliedCode: Boolean(suppliedCode) });
    }

    const inferredName = clean((page?.headings || []).find((heading) => heading.level === 1)?.text || page?.title, 120);
    let candidates = [];
    for (const postcode of (page?.postcodes || []).slice(0, 2)) {
      candidates = await odsClient.search({ postcode, signal });
      if (candidates.length) break;
    }
    if (!candidates.length && inferredName.length >= 4) {
      candidates = await odsClient.search({ name: inferredName, signal });
    }
    if (!candidates.length) {
      return unable('No plausible active GP practice record could be found from the homepage details.');
    }

    const rankedSummaries = candidates.sort((left, right) => {
      const leftPostcode = (page?.postcodes || []).map(postcodeKey).includes(postcodeKey(left.postcode)) ? 2 : 0;
      const rightPostcode = (page?.postcodes || []).map(postcodeKey).includes(postcodeKey(right.postcode)) ? 2 : 0;
      return (rightPostcode + nameSimilarity(inferredName, right.name))
        - (leftPostcode + nameSimilarity(inferredName, left.name));
    });

    const evaluated = [];
    for (const summary of rankedSummaries.slice(0, 3)) {
      let organisation = await odsClient.getOrganisation(summary.odsCode, { signal });
      if (!organisation) continue;
      organisation = await verifyBranchParent(organisation, odsClient, signal);
      const summaryPostcode = postcodeKey(summary.postcode);
      const uniqueExactPostcodeCandidate = Boolean(
        summaryPostcode
        && (page?.postcodes || []).some((postcode) => postcodeKey(postcode) === summaryPostcode)
        && candidates.filter((candidate) => postcodeKey(candidate.postcode) === summaryPostcode).length === 1
      );
      const validation = evaluateCandidate(page, websiteUrl, organisation, { uniqueExactPostcodeCandidate });
      evaluated.push(validation);
      if (validation.state === 'verified') return validation;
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
