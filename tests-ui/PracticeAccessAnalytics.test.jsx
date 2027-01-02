import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ callPrivateApi: vi.fn() }));
vi.mock('../src/utils/account', () => mocks);
import PracticeAccessAnalytics from '../src/components/admin/PracticeAccessAnalytics';

const SEPTEMBER = { start: '2026-09-01', end: '2026-09-28', valid: true, allTime: false };
const ALL_TIME = { start: '2025-11-01', end: '2026-09-28', valid: true, allTime: true };
const at = '2026-09-28T10:05:00Z';
const who = { visitorId: 'visitor_abcdefghijkl', sessionId: 'session_abcdefghijkl' };
const orchard = { practiceName: 'Orchard Surgery', odsCode: 'C82040', domain: 'www.orchardsurgery.nhs.uk' };
const noDetail = { source: null, status: null, section: null, exportFormat: null, scrollDepth: null, durationSeconds: null };
const selfVerified = {
  createdAt: at, declaredPracticeName: 'Hill Practice', declaredOdsCode: 'Z12345', domain: 'hillpractice.nhs.uk', website: null,
  automatedState: 'unable', automatedReason: 'Two practices share this website.', ipAddress: '198.51.100.25', outcome: 'complete',
  overallScore: 71.5, fromAddress: 2, total: 2,
};

/** As api/practice-access-events.js answers. */
const FIGURES = {
  totals: {
    visitors: 1_240, sessions: 1_600, started: 40, completed: 30, stopped: 6, engaged: 12, averageSeconds: 95, exports: 9, dismissed: 4,
    useful: 3, notUseful: 1,
  },
  breakdowns: {
    events: [{ key: 'inspection_started', count: 40 }, { key: 'something_new', count: 1 }],
    sections: Array.from({ length: 9 }, (_, index) => ({ key: `section_${index + 1}`, count: 20 - index })),
    scrolls: [{ key: '25', count: 7 }, { key: '100', count: 8 }],
    exports: [{ key: 'pdf', count: 9 }],
    stops: [{ key: 'practice_not_verified', count: 6 }],
    outcomes: [],
    sources: [{ key: 'live', count: 21 }, { key: 'cached', count: 9 }],
  },
  practices: [
    { key: 'domain:orchardsurgery.nhs.uk', ...orchard, visitors: 20, completed: 30, stopped: 2, averageScore: 81, lastAt: at, total: 140 },
    { key: 'domain:lake.nhs.uk', practiceName: null, odsCode: null, domain: 'lake.nhs.uk', visitors: 1, completed: 0, stopped: 1, averageScore: null, lastAt: at, total: 140 },
  ],
  feedback: [
    { id: 'f1', createdAt: at, usefulness: 'useful', comment: 'Clear.\nThank you.', ...orchard, visitorId: who.visitorId, emailStatus: 'sent', total: 2 },
    { id: 'f2', createdAt: at, usefulness: 'not_useful', comment: null, practiceName: null, domain: null, odsCode: null, visitorId: who.visitorId, emailStatus: 'not_requested', total: 2 },
  ],
  selfVerifications: [
    { id: 's1', ...selfVerified },
    { id: 's2', ...selfVerified, ipAddress: null, outcome: 'failed:request_timeout', overallScore: null },
  ],
  events: [
    { id: 'e1', type: 'scroll_depth', createdAt: at, ...orchard, ...who, ...noDetail, status: 'complete', scrollDepth: 0 },
    { id: 'e2', type: 'tool_opened', createdAt: at, practiceName: null, domain: null, odsCode: null, ...who, ...noDetail },
  ],
};
const NOTHING = {
  totals: Object.fromEntries(Object.keys(FIGURES.totals).map((name) => [name, 0])),
  breakdowns: Object.fromEntries(Object.keys(FIGURES.breakdowns).map((list) => [list, []])),
  practices: [], feedback: [], selfVerifications: [], events: [],
};

beforeEach(() => mocks.callPrivateApi.mockReset().mockResolvedValue(FIGURES));

const asked = () => mocks.callPrivateApi.mock.calls.map(([address]) => address);
const STAT = { selector: '.admin-stat-label span' };
const stat = async (label) => (await screen.findByText(label, STAT)).closest('.admin-stat').textContent;
const list = (title) => [...screen.getByRole('heading', { name: title }).parentElement.querySelectorAll('dl > div')]
  .map((item) => [item.querySelector('dt').textContent, item.querySelector('dd').textContent]);
const rowsOf = (table) => within(screen.getByRole('region', { name: table })).getAllByRole('row').slice(1)
  .map((row) => [...row.children].map((cell) => cell.textContent));

describe('Practice Website Inspector analytics', () => {
  it('shows the totals, and what they are made of', async () => {
    render(<PracticeAccessAnalytics dateRange={SEPTEMBER} refreshKey={1} />);
    expect(screen.getByRole('status').textContent).toContain('Loading');
    expect(await stat('Browsers')).toBe('Browsers1,2401,600 sessions');
    expect(await stat('Completed')).toContain('3075% completion');
    expect(await stat('Engaged')).toContain('1295s average');

    expect(list('Interactions')).toEqual([['Inspection started', '40'], ['something_new', '1']]);
    expect(list('Sections viewed')).toHaveLength(8);
    expect(list('Scroll milestones')).toEqual([['25%', '7'], ['100%', '8']]);
    expect(list('Export formats')).toEqual([['PDF', '9']]);
    expect(list('Stops by reason')).toEqual([['Practice not verified', '6']]);
    expect(list('Live and cached')).toEqual([['Live inspections', '21'], ['Cached reports', '9']]);
    expect(screen.getByRole('heading', { name: 'Report outcomes' }).parentElement.textContent).toContain('No data yet');
  });

  it('lists the practices, feedback, self-verified inspections and latest interactions', async () => {
    render(<PracticeAccessAnalytics dateRange={SEPTEMBER} refreshKey={1} />);
    await stat('Browsers');
    const time = '28 Sept 2026, 11:05';
    expect(rowsOf('Inspected practices and websites')).toEqual([
      ['Orchard SurgeryC82040 · www.orchardsurgery.nhs.uk', '20', '30', '2', '81', time],
      ['lake.nhs.uk', '1', '0', '1', '–', time],
    ]);
    expect(screen.getByText('The most inspected 2 of 140 are shown.')).toBeTruthy();

    expect(rowsOf('Inspector feedback')).toEqual([
      ['Useful', 'Clear.\nThank you.', 'Orchard SurgeryBrowser visitor_abcd…', time, 'Sent'],
      ['Not useful', 'Rating only', 'Not recordedBrowser visitor_abcd…', time, 'Not requested'],
    ]);
    expect(screen.getByText('75% useful · 4 dismissed')).toBeTruthy();

    expect(rowsOf('Self-verified inspections')).toEqual([
      [time, 'Hill PracticeODS Z12345', 'hillpractice.nhs.uk', 'Two practices share this website.', '198.51.100.252 in this period', 'CompleteScore 71.5'],
      [time, 'Hill PracticeODS Z12345', 'hillpractice.nhs.uk', 'Two practices share this website.', '–', 'Failed: request timeout'],
    ]);
    expect(rowsOf('Recent inspector interactions')).toEqual([
      [time, 'Scroll milestone', 'Orchard SurgeryC82040 · www.orchardsurgery.nhs.uk', 'Browser visitor_abcd…Session session_abcd…', 'status complete · scroll 0%'],
      [time, 'Tool opened', 'Not yet resolved', 'Browser visitor_abcd…Session session_abcd…', '–'],
    ]);
  });

  it('asks for the reporting period, and again when the dashboard is refreshed', async () => {
    const { rerender } = render(<PracticeAccessAnalytics dateRange={SEPTEMBER} refreshKey={1} />);
    await stat('Browsers');
    // The dashboard draws itself again for its own reasons too.
    rerender(<PracticeAccessAnalytics dateRange={{ ...SEPTEMBER }} refreshKey={1} />);
    expect(asked()).toEqual(['/api/practice-access-events?from=2026-09-01&to=2026-09-28']);

    rerender(<PracticeAccessAnalytics dateRange={SEPTEMBER} refreshKey={2} />);
    rerender(<PracticeAccessAnalytics dateRange={ALL_TIME} refreshKey={2} />);
    await waitFor(() => expect(asked().slice(1)).toEqual([
      '/api/practice-access-events?from=2026-09-01&to=2026-09-28', '/api/practice-access-events?to=2026-09-28',
    ]));
    expect(await stat('Browsers')).toContain('1,240');
  });

  it('keeps figures that could not be refreshed, but never shows those of another period', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<PracticeAccessAnalytics dateRange={SEPTEMBER} refreshKey={1} />);
    await stat('Browsers');
    mocks.callPrivateApi.mockRejectedValue(new Error('The inspector’s activity could not be read. Please try again.'));
    rerender(<PracticeAccessAnalytics dateRange={SEPTEMBER} refreshKey={2} />);
    expect((await screen.findByRole('alert')).textContent).toContain('could not be read');
    expect(await stat('Browsers')).toContain('1,240');

    rerender(<PracticeAccessAnalytics dateRange={ALL_TIME} refreshKey={2} />);
    await waitFor(() => expect(screen.queryByText('Browsers', STAT)).toBeNull());
    mocks.callPrivateApi.mockResolvedValue(FIGURES);
    await user.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await stat('Browsers')).toContain('1,240');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('is plain about a period in which nothing happened', async () => {
    mocks.callPrivateApi.mockResolvedValue(NOTHING);
    render(<PracticeAccessAnalytics dateRange={SEPTEMBER} refreshKey={1} />);
    expect(await stat('Completed')).toContain('– completion');
    for (const text of [
      'No inspected websites in this period.', 'No feedback in this period.', 'No self-verified inspections in this period.',
      'No interactions in this period.', '– useful · 0 dismissed', '0 in this period',
    ]) expect(screen.getByText(text)).toBeTruthy();
    expect(screen.getAllByText('No data yet')).toHaveLength(7);
  });
});
