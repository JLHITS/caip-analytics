// Dashboards shared by link, and comparisons of them. They are kept by the
// server: see api/share.js.

import { callPrivateApi } from './account.js';

// Rate limiting constants
const RATE_LIMIT_KEY = 'caip_share_rate_limit';
const RATE_LIMIT_MAX = 15; // Maximum shares per time window
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000; // 1 hour in milliseconds

/** When this browser created its links of the last hour. */
function recentLinks() {
  try {
    const times = JSON.parse(localStorage.getItem(RATE_LIMIT_KEY)) || [];
    return times.filter((time) => Date.now() - time < RATE_LIMIT_WINDOW_MS);
  } catch {
    return [];
  }
}

function checkRateLimit(what) {
  const times = recentLinks();
  if (times.length < RATE_LIMIT_MAX) return;
  const minutes = Math.ceil((RATE_LIMIT_WINDOW_MS - (Date.now() - Math.min(...times))) / 60000);
  throw new Error(`Rate limit exceeded. Please wait ${minutes} minute${minutes > 1 ? 's' : ''} before creating another ${what}.`);
}

function countLink() {
  try {
    localStorage.setItem(RATE_LIMIT_KEY, JSON.stringify([...recentLinks(), Date.now()]));
  } catch {
    // Without storage, the server's own limit still applies.
  }
}

/** A dashboard as JSON, made smaller to send where the browser can do that. */
async function pack(dashboard) {
  const json = new Blob([JSON.stringify(dashboard)]);
  if (typeof CompressionStream === 'undefined') return json;
  return new Response(json.stream().pipeThrough(new CompressionStream('gzip'))).blob();
}

/**
 * Create a link that opens a dashboard.
 * @param {Object} dashboard - The data it is drawn from
 * @param {string} type - 'demand-capacity' or 'triage-slots'
 * @returns {Promise<{ shareUrl: string, shareId: string, expiresAt: Date }>}
 */
export async function shareDashboard(dashboard, type) {
  checkRateLimit('share link');
  const { id, expiresAt } = await callPrivateApi('/api/share', await pack({ ...dashboard, type })).catch((error) => {
    // Too much even to be sent, so the answer did not come from CAIP.
    if (error.status === 413 && !error.data) throw new Error('Dashboard too large. Maximum is 900KB. Use Excel export instead.');
    throw error;
  });
  countLink();
  return { shareId: id, shareUrl: `${window.location.origin}/shared/${id}`, expiresAt: new Date(expiresAt) };
}

const opened = new Map();

/**
 * Open a shared dashboard: its data and its `type`. Several parts of the page may
 * ask for the same one, which is fetched once and counts as one view.
 */
export function openSharedDashboard(shareId) {
  if (!opened.has(shareId)) {
    const request = callPrivateApi(`/api/share?id=${shareId}`);
    opened.set(shareId, request);
    request.catch(() => opened.delete(shareId));
  }
  return opened.get(shareId);
}

/**
 * Create a link that compares shared dashboards.
 * @returns {Promise<{ comparisonId: string, comparisonUrl: string, expiresAt: Date }>}
 */
export async function createComparisonSet(shareIds, name) {
  checkRateLimit('comparison');
  const { id, expiresAt } = await callPrivateApi('/api/share', { name, shareIds });
  countLink();
  return { comparisonId: id, comparisonUrl: `${window.location.origin}/compare/${id}`, expiresAt: new Date(expiresAt) };
}

/** Open a comparison: `{ name, shareIds, expiresAt }`. */
export async function loadComparisonSet(comparisonId) {
  const comparison = await callPrivateApi(`/api/share?comparison=${comparisonId}`);
  return { ...comparison, expiresAt: new Date(comparison.expiresAt) };
}

/** Open every dashboard in a comparison: `{ practices, errors }`. */
export async function loadComparisonPractices(shareIds) {
  const results = await Promise.allSettled(shareIds.map(openSharedDashboard));
  const practices = [];
  const errors = [];
  results.forEach(({ status, value, reason }, index) => {
    const shareId = shareIds[index];
    if (status === 'rejected') {
      errors.push({ shareId, error: reason.message, status: reason.message.includes('expired') ? 'expired' : 'error' });
      return;
    }
    practices.push({
      shareId,
      ...value,
      // Flatten config fields for easier access
      surgeryName: value.config?.surgeryName || 'Unknown',
      odsCode: value.config?.odsCode || '',
      population: value.config?.population,
    });
  });
  return { practices, errors };
}
