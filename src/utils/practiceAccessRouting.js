export const normalizeRoutePath = (value) => (
  String(value || '/').trim().replace(/\/+$/, '') || '/'
);

export const PRACTICE_WEBSITE_INSPECTOR_PATH = '/practice-website-inspector';
// The addresses used before the tool was renamed keep working.
const INSPECTOR_PATHS = new Set([PRACTICE_WEBSITE_INSPECTOR_PATH, '/practice-access', '/access-inspector']);

export const isPracticeAccessRoute = (value) => INSPECTOR_PATHS.has(normalizeRoutePath(value).toLowerCase());

export const canEnterPracticeAccessRoute = (value, disclaimerAccepted) => (
  isPracticeAccessRoute(value) && disclaimerAccepted === true
);
