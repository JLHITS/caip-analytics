import { trackEvent } from '../firebase/config';
import { logToolUsageEvent } from './caipAnalysisStorage';

export const LOCAL_TOOL_IDS = Object.freeze({
  TRIAGE: 'triage',
  FOLLOW_UP: 'follow_up',
  GSF: 'gsf',
  DEMAND_CAPACITY: 'local_demand_capacity',
  PRACTICE_ACCESS: 'practice_access',
  QOF: 'qof_compass',
});

const VALID_TOOLS = new Set(Object.values(LOCAL_TOOL_IDS));
const VALID_ACTIONS = new Set([
  'opened',
  'analysis_completed',
  'report_exported',
  'dashboard_imported',
  'dashboard_shared',
  'ai_analysis_requested',
  'guide_opened',
  'rpt_downloaded',
]);
const SAFE_GA_PARAM_KEYS = new Set([
  'file_count',
  'row_count',
  'duplicates_removed',
  'export_format',
  'share_type',
  'type',
]);
const EVENT_NAME_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;
const SAFE_TOKEN_PATTERN = /^[a-z0-9_-]{1,40}$/;

const safeToken = (value) => {
  const token = String(value || '').trim().toLowerCase();
  return SAFE_TOKEN_PATTERN.test(token) ? token : '';
};

const safeGaParams = (params) => Object.fromEntries(
  Object.entries(params || {}).filter(([key, value]) => (
    SAFE_GA_PARAM_KEYS.has(key)
    && (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
  )),
);

/**
 * Record one privacy-safe local-tool action in both Google Analytics and the
 * append-only Firestore stream used by the in-app admin dashboard.
 *
 * This helper intentionally accepts only known tools/actions and a small
 * allow-list of aggregate GA parameters. File names, organisation codes,
 * patient identifiers and file contents cannot pass through it.
 */
export function trackLocalToolEvent({
  tool,
  action,
  eventName = 'local_tool_action',
  surface = '',
  source = '',
  system = '',
  params = {},
}) {
  if (!VALID_TOOLS.has(tool) || !VALID_ACTIONS.has(action)) {
    if (import.meta.env.DEV) {
      console.warn('[Local Tool Analytics] Ignored invalid event.', { tool, action });
    }
    return false;
  }

  const normalizedSurface = safeToken(surface);
  const normalizedSource = safeToken(source);
  const normalizedSystem = safeToken(system);
  const gaEventName = EVENT_NAME_PATTERN.test(eventName) ? eventName : 'local_tool_action';

  trackEvent(gaEventName, {
    tool,
    action,
    ...(normalizedSurface ? { surface: normalizedSurface } : {}),
    ...(normalizedSource ? { source: normalizedSource } : {}),
    ...(normalizedSystem ? { system: normalizedSystem } : {}),
    ...safeGaParams(params),
  });

  void logToolUsageEvent({
    tool,
    action,
    surface: normalizedSurface,
    source: normalizedSource,
    system: normalizedSystem,
  });

  return true;
}
