import { CRITERIA } from '../src/utils/practiceWebsite/criteria.js';

const POSITIVE = { rating: 'well', passfail: 'pass', advisory: 'found' };

/** A complete inspection report. `findings` overrides individual checks by id. */
export const buildReport = ({ findings = {}, ...overrides } = {}) => ({
  inspectionId: 'inspection-ui-1',
  status: 'complete',
  submittedUrl: 'https://examplepractice.nhs.uk/',
  normalizedUrl: 'https://examplepractice.nhs.uk/',
  inspectedAt: '2026-08-05T11:30:00.000Z',
  toolVersion: '2.0.0',
  ruleSetVersion: '2.0.0',
  validation: {
    state: 'verified',
    label: 'Verified GP practice',
    practice: { name: 'Example Medical Practice', odsCode: 'A12345', postcode: 'NG1 1AA' },
  },
  pages: { attempted: 2, succeeded: 2, items: [{ url: 'https://examplepractice.nhs.uk/', status: 200 }] },
  priorityActions: [],
  limitations: ['Only public pages were read.'],
  findings: CRITERIA.map((criterion) => ({
    id: criterion.id,
    version: '2.0.0',
    checkName: criterion.title,
    category: criterion.category,
    section: criterion.section,
    importance: criterion.importance,
    owner: criterion.owner,
    status: POSITIVE[criterion.scale],
    evidence: `Evidence for ${criterion.id}.`,
    pageUrl: 'https://examplepractice.nhs.uk/',
    provisional: false,
    ...findings[criterion.id],
  })),
  ...overrides,
});
