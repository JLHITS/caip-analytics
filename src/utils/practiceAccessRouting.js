export const normalizeRoutePath = (value) => (
  String(value || '/').trim().replace(/\/+$/, '') || '/'
);

export const isPracticeAccessRoute = (value) => {
  const path = normalizeRoutePath(value).toLowerCase();
  return path === '/practice-access' || path === '/access-inspector';
};

export const canEnterPracticeAccessRoute = (value, disclaimerAccepted) => (
  isPracticeAccessRoute(value) && disclaimerAccepted === true
);
