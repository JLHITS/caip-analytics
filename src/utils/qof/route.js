import { normalizeRoutePath } from '../practiceAccessRouting.js';

export const QOF_PATH = '/qof-compass';
export const QOF_VIEWS = Object.freeze(['overview', 'achievement', 'prevalence', 'income', 'pcn', 'team']);

/**
 * /qof-compass, /qof-compass/A81001 or /qof-compass/A81001/prevalence.
 * /qof works too. Returns null for any other address.
 */
export function parseQofRoute(path) {
  const [, root, odsCode, view, ...rest] = normalizeRoutePath(path).split('/');
  if (!['qof-compass', 'qof'].includes(String(root).toLowerCase()) || rest.length > 0) return null;
  const code = String(odsCode || '').toUpperCase();
  return {
    odsCode: /^[A-Z]\d{5}$/.test(code) ? code : null,
    view: QOF_VIEWS.includes(String(view).toLowerCase()) ? view.toLowerCase() : 'overview',
  };
}

export const isQofRoute = (path) => parseQofRoute(path) !== null;

export const qofPath = (odsCode, view = 'overview') => [
  QOF_PATH, ...(odsCode ? [odsCode, ...(view === 'overview' ? [] : [view])] : []),
].join('/');
