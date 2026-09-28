import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const loadOnlineConsultationsDataSet = vi.fn();

vi.mock('../src/data/supplementalDataRepository', () => ({
  loadOnlineConsultationsDataSet: (...args) => loadOnlineConsultationsDataSet(...args),
}));

vi.mock('../src/firebase/config', () => ({
  trackEvent: vi.fn(),
}));

vi.mock('react-chartjs-2', () => ({
  Line: () => <div data-testid="chart-line" />,
  Bar: () => <div data-testid="chart-bar" />,
  Doughnut: () => <div data-testid="chart-doughnut" />,
}));

const NationalOnlineConsultations = (
  await import('../src/components/NationalOnlineConsultations.jsx')
).default;

const practice = (overrides = {}) => {
  const base = {
    odsCode: 'M83094',
    gpName: 'BROOK MEDICAL CENTRE',
    pcnCode: 'U36512',
    pcnName: 'WHITFIELD PCN',
    subICBCode: '05W',
    subICBName: 'NHS STAFFORDSHIRE AND STOKE-ON-TRENT ICB - 05W',
    icbCode: 'QNC',
    icbName: 'NHS STAFFORDSHIRE AND STOKE-ON-TRENT INTEGRATED CARE BOARD',
    regionCode: 'Y60',
    regionName: 'MIDLANDS',
    suppliers: ['CONTINUUM HEALTH LIMITED'],
    submissions: 2203,
    clinicalSubmissions: 1561,
    adminSubmissions: 642,
    otherSubmissions: 0,
    listSize: 14483,
    ratePer1000: 152.1,
    participation: 1,
    clinicalPct: 0.71,
    adminPct: 0.29,
    otherPct: 0,
    clinicalPer1000: 107.8,
    adminPer1000: 44.3,
    otherPer1000: 0,
    ...overrides,
  };
  return base;
};

const national = {
  totalSubmissions: 9451207,
  clinicalSubmissions: 6146149,
  adminSubmissions: 2478723,
  otherSubmissions: 826335,
  totalPatients: 63400772,
  participatingPractices: 6116,
  avgSubmissionsPerPractice: 1545.3,
  avgRatePer1000: 149.1,
  clinicalPct: 0.65,
  adminPct: 0.26,
  otherPct: 0.09,
};

const month = (label, dataKind, practices) => ({
  dataMonth: label,
  dataKind,
  practices,
  national,
  populationMap: Object.fromEntries(practices.map(p => [p.odsCode, p.listSize])),
});

const neighbour = practice({
  odsCode: 'M83061',
  gpName: 'MILLRISE MEDICAL PRACTICE',
  suppliers: ['ACCURX LIMITED'],
  submissions: 931,
  clinicalSubmissions: 700,
  adminSubmissions: 231,
  listSize: 8000,
  ratePer1000: 116.3,
});

const MONTH_SUBMISSIONS = {
  'May 2026': { submissions: 5422, ratePer1000: 372.7 },
  'June 2026': { submissions: 4497, ratePer1000: 309.5 },
  'July 2026': { submissions: 2203, ratePer1000: 152.1 },
};

// The repository returns exactly one full snapshot — the requested month — and
// compact trend records for the rest of the history.
const dataSet = (selectedMonth) => {
  const dataByMonth = {};
  Object.entries(MONTH_SUBMISSIONS).forEach(([label, values]) => {
    dataByMonth[label] = month(
      label,
      label === selectedMonth ? 'snapshot' : 'trend',
      [practice(values), neighbour],
    );
  });
  return {
    dataByMonth,
    months: Object.keys(MONTH_SUBMISSIONS),
    latest: 'July 2026',
    selectedMonth,
    selectedMonthPublished: true,
    snapshotMonth: selectedMonth,
    gaps: [],
    partial: false,
  };
};

const renderPanel = (props = {}) => render(
  <NationalOnlineConsultations
    sharedPractice={{ odsCode: 'M83094', gpName: 'BROOK MEDICAL CENTRE' }}
    setSharedPractice={vi.fn()}
    sharedBookmarks={[]}
    updateSharedBookmarks={vi.fn()}
    sharedUsageStats={{ totalChecks: 0, recentPractices: [] }}
    recordPracticeUsage={vi.fn()}
    hideSearch
    parentSelectedMonth="July 2026"
    parentCompareMode
    parentTimeRangeMonths={['May 2026', 'June 2026', 'July 2026']}
    {...props}
  />,
);

describe('National online consultations panel', () => {
  beforeEach(() => {
    loadOnlineConsultationsDataSet.mockImplementation(
      async ({ selectedMonth } = {}) => dataSet(selectedMonth || 'July 2026'),
    );
  });

  it('states the month the headline figures describe and the month they are compared with', async () => {
    renderPanel();

    const scope = await screen.findByTestId('oc-month-scope');
    expect(scope.textContent).toMatch(/These figures are for July 2026/);
    expect(scope.textContent).toMatch(/compared with June 2026/);

    // The tiles themselves carry the month, because the embedded dashboard hides
    // the month selector and only exposes a date-range filter.
    const total = screen.getByText('Total Submissions').closest('div');
    expect(within(total).getByText('July 2026')).toBeTruthy();
    expect(within(total).getByText('vs June 2026')).toBeTruthy();
  });

  it('follows the end of the parent date range rather than staying on the latest month', async () => {
    const { rerender } = renderPanel();
    await screen.findByTestId('oc-month-scope');
    const totalTile = () => screen.getByText('Total Submissions').closest('div');
    expect(within(totalTile()).getByText('2,203')).toBeTruthy();

    rerender(
      <NationalOnlineConsultations
        sharedPractice={{ odsCode: 'M83094', gpName: 'BROOK MEDICAL CENTRE' }}
        setSharedPractice={vi.fn()}
        sharedBookmarks={[]}
        updateSharedBookmarks={vi.fn()}
        sharedUsageStats={{ totalChecks: 0, recentPractices: [] }}
        recordPracticeUsage={vi.fn()}
        hideSearch
        parentSelectedMonth="June 2026"
        parentCompareMode
        parentTimeRangeMonths={['May 2026', 'June 2026']}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('oc-month-scope').textContent)
        .toMatch(/These figures are for June 2026/);
    });
    expect(within(totalTile()).getByText('4,497')).toBeTruthy();
    expect(loadOnlineConsultationsDataSet).toHaveBeenCalledWith(
      expect.objectContaining({ selectedMonth: 'June 2026' }),
    );
  });

  it('totals the whole selected date range, so the range filter changes something', async () => {
    const { rerender } = renderPanel();

    const summary = await screen.findByTestId('oc-range-summary');
    // 5422 + 4497 + 2203 across May, June and July 2026.
    expect(within(summary).getByText('12,122')).toBeTruthy();
    expect(within(summary).getByText('May 2026 – July 2026')).toBeTruthy();
    expect(within(summary).getByText('across 3 months')).toBeTruthy();

    rerender(
      <NationalOnlineConsultations
        sharedPractice={{ odsCode: 'M83094', gpName: 'BROOK MEDICAL CENTRE' }}
        setSharedPractice={vi.fn()}
        sharedBookmarks={[]}
        updateSharedBookmarks={vi.fn()}
        sharedUsageStats={{ totalChecks: 0, recentPractices: [] }}
        recordPracticeUsage={vi.fn()}
        hideSearch
        parentSelectedMonth="July 2026"
        parentCompareMode
        parentTimeRangeMonths={['June 2026', 'July 2026']}
      />,
    );

    await waitFor(() => {
      expect(within(screen.getByTestId('oc-range-summary')).getByText('6,700')).toBeTruthy();
    });
    expect(within(screen.getByTestId('oc-range-summary')).getByText('across 2 months')).toBeTruthy();
  });

  it('rebuilds the range rate from summed counts rather than averaging published rates', async () => {
    renderPanel();

    const summary = await screen.findByTestId('oc-range-summary');
    // 12,122 submissions over 3 x 14,483 registered patients = 279.0 per 1000 per
    // month. Averaging the three published rates would give 278.1.
    expect(within(summary).getByText('279.0')).toBeTruthy();
  });

  it('says which months of the range are missing rather than silently dropping them', async () => {
    loadOnlineConsultationsDataSet.mockImplementation(async ({ selectedMonth } = {}) => {
      const set = dataSet(selectedMonth || 'July 2026');
      set.dataByMonth['June 2026'] = month('June 2026', 'trend', [neighbour]);
      return set;
    });

    renderPanel();

    const summary = await screen.findByTestId('oc-range-summary');
    expect(summary.textContent).toMatch(/1 month in this range is not included/);
    expect(summary.textContent).toMatch(/June 2026/);
    expect(within(summary).getByText('7,625')).toBeTruthy();
  });

  it('says when the range reaches back before online consultation data starts', async () => {
    renderPanel({
      parentTimeRangeMonths: ['January 2026', 'February 2026', 'March 2026', 'April 2026', 'May 2026', 'June 2026', 'July 2026'],
    });

    const summary = await screen.findByTestId('oc-range-summary');
    // Only May, June and July 2026 are published in this fixture.
    expect(summary.textContent).toMatch(/published from May 2026 onwards/);
    expect(summary.textContent).toMatch(/4 earlier months in your selected range are not counted/);
  });

  it('attributes the figures to NHS England and names the reporting supplier', async () => {
    renderPanel();

    const note = await screen.findByTestId('oc-source-note');
    expect(note.textContent).toMatch(/NHS England/);
    expect(note.textContent).toMatch(/Submissions via Online Consultation Systems in General Practice/);
    expect(note.textContent).toMatch(/CONTINUUM HEALTH LIMITED/);
  });

  it('explains why the published figures can differ from the practice’s own system', async () => {
    const user = userEvent.setup();
    renderPanel();

    const note = await screen.findByTestId('oc-source-note');
    await user.click(within(note).getByText(/Why might this not match your own system/i));

    expect(note.textContent).toMatch(/Aborted, incomplete or otherwise unsuccessful submissions are excluded/);
    expect(within(note).getByRole('link', { name: /data quality notes/i }).getAttribute('href'))
      .toMatch(/^https:\/\/digital\.nhs\.uk\//);
  });

  it('warns when the practice is not recorded as participating in the collection', async () => {
    loadOnlineConsultationsDataSet.mockImplementation(async () => {
      const set = dataSet('July 2026');
      set.dataByMonth['July 2026'] = month('July 2026', 'snapshot', [
        practice({ participation: 0, submissions: 0, ratePer1000: 0, clinicalSubmissions: 0, adminSubmissions: 0 }),
        neighbour,
      ]);
      return set;
    });

    renderPanel();

    const note = await screen.findByTestId('oc-source-note');
    expect(note.textContent).toMatch(/did not record this practice as participating in the July 2026 collection/);
  });

  it('flags months NHS England published as incomplete', async () => {
    loadOnlineConsultationsDataSet.mockImplementation(async () => {
      const set = dataSet('April 2026');
      set.dataByMonth['April 2026'] = month('April 2026', 'snapshot', [practice(), neighbour]);
      set.months = ['May 2026', 'June 2026', 'July 2026', 'April 2026'];
      return set;
    });

    renderPanel({ parentSelectedMonth: 'April 2026', parentTimeRangeMonths: ['April 2026'] });

    // The dashboard shows the month's notes above every tab; the practice's own
    // source note repeats the incomplete-collection warning beside its figures.
    const note = await screen.findByTestId('oc-source-note');
    expect(note.textContent).toMatch(/Incomplete data for April 2026/);
    expect(note.textContent).toMatch(/partial submissions for April 2026 from EConsult, iPlato and Klinik/);
  });

  it('names the practice’s supplier when NHS England flagged it as incomplete', async () => {
    loadOnlineConsultationsDataSet.mockImplementation(async () => {
      const set = dataSet('August 2026');
      set.dataByMonth['August 2026'] = month('August 2026', 'snapshot', [
        practice({ suppliers: ['ECONSULT HEALTH LIMITED'] }),
        neighbour,
      ]);
      set.months = ['May 2026', 'June 2026', 'July 2026', 'August 2026'];
      return set;
    });

    renderPanel({ parentSelectedMonth: 'August 2026', parentTimeRangeMonths: ['August 2026'] });

    const note = await screen.findByTestId('oc-source-note');
    expect(note.textContent).toMatch(/Incomplete data submissions for August/);
    expect(note.textContent).toMatch(/This practice's supplier \(ECONSULT HEALTH LIMITED\) sent NHS England incomplete data for August 2026/);
  });

  it('explains a zero when the supplier sent no data for a participating practice', async () => {
    loadOnlineConsultationsDataSet.mockImplementation(async () => {
      const set = dataSet('July 2026');
      set.dataByMonth['July 2026'] = month('July 2026', 'snapshot', [
        practice({ suppliers: ['No Data'], submissions: 0, clinicalSubmissions: 0, adminSubmissions: 0, ratePer1000: 0 }),
        neighbour,
      ]);
      return set;
    });

    renderPanel();

    const note = await screen.findByTestId('oc-source-note');
    expect(note.textContent).toMatch(/received no online consultation data from this practice's supplier for July 2026/);
  });
});
