/**
 * Monthly scheduled CAIP Analyses: the browser side of /api/caip-schedule.
 *
 * A person enters their NHS email, receives a 6-digit code and confirms it.
 * Everyone who subscribes to the same practice shares one monthly analysis.
 */

const ENDPOINT = '/api/caip-schedule';
const FALLBACK_ERROR = 'Something went wrong. Please check your connection and try again.';

// A practice's ODS code (A81002) or a PCN's dashboard code (PCN-U00351); the
// same rule as the server's.
const SCHEDULABLE_CODE = /^(?:[A-Z][0-9]{5}|PCN-U[0-9]{5})$/;

/** Whether a monthly analysis can be set up for this practice or PCN code. */
export const isSchedulableCode = code => SCHEDULABLE_CODE.test(String(code || ''));

async function postJson(body) {
  let response;
  try {
    response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(FALLBACK_ERROR);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || FALLBACK_ERROR);
    error.reason = data.reason || null;
    throw error;
  }
  return data;
}

export const requestScheduleCode = ({ email, odsCode, practiceName }) => (
  postJson({ action: 'request-code', email, odsCode, practiceName })
);

export const confirmScheduleCode = ({ email, odsCode, code }) => (
  postJson({ action: 'confirm', email, odsCode, code })
);

export const confirmScheduleUnsubscribe = token => postJson({ action: 'unsubscribe', token });

/**
 * Whether a practice has a monthly schedule and how this month's analysis is
 * progressing. Resolves to null when the status can't be read, so the page
 * simply leaves the schedule details out.
 */
export async function fetchPracticeScheduleStatus(odsCode, { signal } = {}) {
  try {
    const response = await fetch(`${ENDPOINT}?odsCode=${encodeURIComponent(odsCode)}`, { signal });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

/** What the person is told about their first analysis after confirming. */
export const FIRST_ANALYSIS_MESSAGES = Object.freeze({
  'sent-now': 'This month’s analysis was already ready, so it’s on its way to your inbox now.',
  'in-progress': 'This month’s analysis is being prepared and will be emailed to you within a few hours.',
  'next-release': 'Your first email arrives after NHS England’s next monthly data release. You can still generate this month’s analysis on this page now.',
});

/** How each OpenAI completion window is described to administrators. */
export const COMPLETION_WINDOW_LABELS = Object.freeze({
  soonest: 'Soonest (standard price)',
  '2h': '2 hours (30% off)',
  '8h': '8 hours (40% off)',
});
