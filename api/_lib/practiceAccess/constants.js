export const TOOL_VERSION = '1.1.0';
// Bump whenever deterministic findings or headline-score eligibility changes.
// The version is part of the public report cache key, so corrected rules never
// reuse reports produced under earlier behaviour.
export const RULE_SET_VERSION = '1.3.1';

// Practice matching is deliberately permissive. ODS frequently holds no
// website contact for a genuine practice, and modern practice templates keep
// the postcode and telephone number off the homepage, so demanding one
// authoritative signal blocked a large share of real practices. Identity is
// therefore scored from several independent public signals, any two of which
// can support a `Likely GP practice` result. Raise these numbers to tighten
// matching; lower them to accept weaker evidence.
export const MATCH_WEIGHTS = Object.freeze({
  exactDomain: 8,
  publishedOdsCode: 7,
  exactPostcode: 4,
  telephone: 4,
  strongName: 4,
  distinctiveTokenName: 3,
  partialName: 2,
  domainName: 3,
  postcodeDistrict: 2,
  telephoneArea: 1,
  uniqueOdsCandidate: 2,
  restrictedNhsHost: 2,
});

export const MATCH_THRESHOLDS = Object.freeze({
  likely: 5,
  likelyWithSuppliedOdsCode: 4,
  strongNameSimilarity: 0.6,
  partialNameSimilarity: 0.34,
  distinctiveTokenLength: 5,
  // A `Likely` result always needs a direct identity link plus one further
  // independent signal, so a bare trust bonus can never verify anything.
  minEvidenceSignals: 2,
  minServiceSignals: 1,
});

// A user may self-verify a practice the automated matcher could not confirm.
// These records exist for administrator abuse review, so they are kept
// separately from the anonymous analytics store and expire on their own clock.
export const SELF_VERIFICATION = Object.freeze({
  collection: 'practiceAccessSelfVerifications',
  maxPracticeNameLength: 160,
  minPracticeNameLength: 3,
  maxRoleLength: 80,
  perIpLimit: 5,
  perIpWindowMs: 60 * 60_000,
  retentionMs: 180 * 24 * 60 * 60_000,
});

export const DEFAULT_LIMITS = Object.freeze({
  internalDeadlineMs: 150_000,
  requestTimeoutMs: 8_000,
  dnsTimeoutMs: 3_000,
  maxPages: 20,
  maxConcurrency: 3,
  maxHttpAttempts: 30,
  maxRedirects: 4,
  maxHtmlBytes: 1_000_000,
  maxExternalBytes: 96_000,
  maxOdsBytes: 750_000,
  maxReportBytes: 500_000,
  maxAccessibilityPages: 5,
  maxExternalChecks: 10,
  maxCrawlDepth: 2,
});

export const CATEGORY_DEFINITIONS = Object.freeze([
  { id: 'identity_trust', label: 'Identity and trust', weight: 12 },
  { id: 'access_routes', label: 'Access routes', weight: 15 },
  { id: 'online_services', label: 'Online services', weight: 12 },
  { id: 'registration', label: 'Registration', weight: 10 },
  { id: 'urgent_out_of_hours', label: 'Urgent and out-of-hours information', weight: 14 },
  { id: 'common_patient_tasks', label: 'Common patient tasks', weight: 10 },
  { id: 'digital_inclusion', label: 'Digital inclusion', weight: 9 },
  { id: 'accessibility_usability', label: 'Accessibility and usability', weight: 8 },
  { id: 'technical_health', label: 'Technical health', weight: 6 },
  { id: 'content_quality', label: 'Content quality', weight: 4 },
]);

export const DISCLAIMER =
  'This automated report is intended to support local review and improvement. It is not an official compliance assessment. Some website content, external systems and time-dependent services may require manual checking.';

export const USER_AGENT =
  'CAIP-Practice-Access-Inspector/1.0 (+https://caip.app; public pages only; no form submission)';

export const ODS_BASE_URL = 'https://directory.spineservices.nhs.uk/ORD/2-0-0';

export const CORE_HOURS = Object.freeze({
  timezone: 'Europe/London',
  weekdays: [1, 2, 3, 4, 5],
  startMinutes: 8 * 60,
  endMinutes: 18 * 60 + 30,
  label: 'Monday to Friday, 08:00 to 18:30 Europe/London (bank holidays require manual review)',
});
