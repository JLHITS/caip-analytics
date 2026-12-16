import { trackEvent } from '../firebase/config';

const ENDPOINT = '/api/practice-access-events';
const VISITOR_ID_KEY = 'caip-practice-access-visitor-id-v1';
const SESSION_ID_KEY = 'caip-practice-access-session-id-v1';
const memoryIdentity = new Map();

export const PRACTICE_ACCESS_FEEDBACK_STATE_KEY = 'caip-practice-access-feedback-v1';

export const PRACTICE_ACCESS_EVENT_TYPES = Object.freeze({
  TOOL_OPENED: 'tool_opened',
  INSPECTION_STARTED: 'inspection_started',
  INSPECTION_COMPLETED: 'inspection_completed',
  INSPECTION_FAILED: 'inspection_failed',
  INSPECTION_CANCELLED: 'inspection_cancelled',
  VALIDATION_FAILED: 'validation_failed',
  SELF_VERIFICATION_USED: 'self_verification_used',
  REPORT_VIEWED: 'report_viewed',
  REPORT_ENGAGED: 'report_engaged',
  SCROLL_DEPTH: 'scroll_depth',
  SECTION_VIEWED: 'section_viewed',
  EXPORT_USED: 'export_used',
  NEW_INSPECTION_STARTED: 'new_inspection_started',
  FEEDBACK_PROMPT_SHOWN: 'feedback_prompt_shown',
  FEEDBACK_DISMISSED: 'feedback_dismissed',
});

const EVENT_TYPES = new Set(Object.values(PRACTICE_ACCESS_EVENT_TYPES));

function createId(prefix) {
  const random = globalThis.crypto?.randomUUID?.()
    || `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
  return `${prefix}_${random.replace(/[^A-Za-z0-9_-]/g, '')}`.slice(0, 100);
}

function storageId(storage, key, prefix) {
  let existing = '';
  try {
    existing = storage?.getItem(key) || '';
  } catch {
    // Fall through to the in-memory identity below.
  }

  if (/^[A-Za-z0-9_-]{8,100}$/.test(existing)) {
    memoryIdentity.set(key, existing);
    return existing;
  }

  // Keep one stable identity for the lifetime of this page even when storage
  // is blocked, full, or implemented as a no-op. This is particularly
  // important for the two-stage rating + optional-comment feedback flow: both
  // requests must retain the same anonymous browser identity.
  const id = memoryIdentity.get(key) || createId(prefix);
  memoryIdentity.set(key, id);
  try {
    storage?.setItem(key, id);
  } catch {
    // A page-lifetime random ID is sufficient and avoids fingerprinting.
  }
  return id;
}

const browserStorage = (name) => {
  try {
    return globalThis[name];
  } catch {
    return null;
  }
};

export function getPracticeAccessAnalyticsIdentity() {
  return {
    visitorId: storageId(browserStorage('localStorage'), VISITOR_ID_KEY, 'visitor'),
    sessionId: storageId(browserStorage('sessionStorage'), SESSION_ID_KEY, 'session'),
  };
}

export function createPracticeAccessFeedbackId() {
  return createId('feedback');
}

function reportContext(report = {}) {
  const practice = report?.validation?.practice || {};
  let domain = '';
  try {
    domain = new URL(report.normalizedUrl || report.submittedUrl || '').hostname.toLowerCase();
  } catch {
    domain = '';
  }

  return {
    inspectionId: String(report.inspectionId || report.reportId || '').slice(0, 100),
    odsCode: String(practice.odsCode || practice.organisationCode || '').slice(0, 20),
    practiceName: String(practice.name || practice.organisationName || '').slice(0, 300),
    domain,
    status: String(report.status || '').slice(0, 64),
    overallScore: report.overallScore,
    scoreBand: String(report.scoreBand || '').slice(0, 50),
    cached: Boolean(report.cached),
    ruleSetVersion: String(report.ruleSetVersion || '').slice(0, 32),
    pagesAttempted: report.pages?.attempted,
    pagesSucceeded: report.pages?.succeeded,
    findingsCount: Array.isArray(report.findings) ? report.findings.length : undefined,
    priorityActionsCount: Array.isArray(report.priorityActions) ? report.priorityActions.length : undefined,
  };
}

const compact = (value) => Object.fromEntries(Object.entries(value).filter(([, item]) => (
  item !== undefined && item !== null && item !== ''
)));

async function post(payload, { keepalive = false } = {}) {
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    keepalive,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Practice Website Inspector analytics could not be recorded.');
  return data;
}

/**
 * Record a privacy-safe Practice Website Inspector interaction. This deliberately uses a
 * random browser ID, not an account, IP address, full URL or browser fingerprint.
 * Calls are best-effort so analytics can never interrupt an inspection.
 */
export function trackPracticeAccessEvent(eventType, details = {}) {
  if (!EVENT_TYPES.has(eventType)) return Promise.resolve(false);
  const { report, ...eventDetails } = details || {};
  const identity = getPracticeAccessAnalyticsIdentity();
  const payload = compact({
    type: 'event',
    eventId: createId('event'),
    eventType,
    ...identity,
    ...reportContext(report),
    ...eventDetails,
  });

  trackEvent('practice_access_action', {
    event_type: eventType,
    ...(payload.status ? { report_status: payload.status } : {}),
    ...(payload.exportFormat ? { export_format: payload.exportFormat } : {}),
    ...(Number.isFinite(Number(payload.scrollDepth)) ? { scroll_depth: Number(payload.scrollDepth) } : {}),
  });

  return post(payload, { keepalive: true }).then(() => true).catch(() => false);
}

/**
 * Record a click on the Simple Surgery block shown after a report. This is a
 * Google Analytics event only: the block sits outside the inspection, so it is
 * deliberately kept out of the practice-access event store and its reporting.
 */
export function trackSimpleSurgeryClick({ destination = '', scoreBand = '' } = {}) {
  trackEvent('simple_surgery_click', {
    destination: String(destination).slice(0, 32),
    source: 'practice_access_report',
    ...(scoreBand ? { score_band: String(scoreBand).slice(0, 50) } : {}),
  });
}

/**
 * Upsert one feedback response. The first call may contain only the rating;
 * a later call with the same feedbackId adds optional text to that response.
 * The server sends an email only when text first becomes non-empty.
 */
export async function submitPracticeAccessFeedback({
  feedbackId,
  inspectionId,
  usefulness,
  feedback = '',
  report,
} = {}) {
  const identity = getPracticeAccessAnalyticsIdentity();
  const payload = compact({
    type: 'feedback',
    feedbackId,
    usefulness,
    feedback: String(feedback || '').trim().slice(0, 4_000),
    ...identity,
    ...reportContext(report),
    ...(inspectionId ? { inspectionId } : {}),
  });
  const result = await post(payload, { keepalive: true });

  trackEvent('practice_access_feedback', {
    usefulness,
    has_text: Boolean(payload.feedback),
  });
  return result;
}
