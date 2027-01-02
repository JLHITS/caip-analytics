import { trackEvent } from '../firebase/config';
import { LOCAL_TOOL_IDS, isLocalToolAction, safeToken } from '../constants/localTools.js';
import { recordToolUse } from './usage';

export { LOCAL_TOOL_IDS };

const SAFE_GA_PARAM_KEYS = new Set([
  'file_count',
  'row_count',
  'duplicates_removed',
  'export_format',
  'share_type',
  'type',
]);
const EVENT_NAME_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;

const safeGaParams = (params) => Object.fromEntries(
  Object.entries(params || {}).filter(([key, value]) => (
    SAFE_GA_PARAM_KEYS.has(key)
    && (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
  )),
);

/**
 * Record one privacy-safe local-tool action in both Google Analytics and CAIP's
 * own count, which the admin dashboard shows.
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
  if (!isLocalToolAction(tool, action)) {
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

  recordToolUse({
    tool,
    action,
    surface: normalizedSurface,
    source: normalizedSource,
    system: normalizedSystem,
  });

  return true;
}
