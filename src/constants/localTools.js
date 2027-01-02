// The local tools, and what is counted in them. The browser and the server both
// check against these, so nothing else can be recorded.

export const LOCAL_TOOL_IDS = Object.freeze({
  TRIAGE: 'triage',
  FOLLOW_UP: 'follow_up',
  GSF: 'gsf',
  DEMAND_CAPACITY: 'local_demand_capacity',
  PRACTICE_ACCESS: 'practice_access',
  QOF: 'qof_compass',
});

const TOOLS = new Set(Object.values(LOCAL_TOOL_IDS));
const ACTIONS = new Set([
  'opened',
  'analysis_completed',
  'report_exported',
  'dashboard_imported',
  'dashboard_shared',
  'ai_analysis_requested',
  'guide_opened',
  'rpt_downloaded',
]);

export const isLocalToolAction = (tool, action) => TOOLS.has(tool) && ACTIONS.has(action);

/** A short label such as `main` or `upload`, or '' for anything else. */
export function safeToken(value) {
  const token = String(value || '').trim().toLowerCase();
  return /^[a-z0-9_-]{1,40}$/.test(token) ? token : '';
}
