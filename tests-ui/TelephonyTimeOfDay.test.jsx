import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-chartjs-2', () => ({
  Line: () => <div data-testid="chart-line" />,
  Bar: () => <div data-testid="chart-bar" />,
}));

const TelephonyTimeOfDay = (await import('../src/components/telephony/TelephonyTimeOfDay.jsx')).default;

const tod = (overrides = {}) => ({
  totalInbound: 9269,
  totalAnswered: 5308,
  totalWithin2MinPct: 0.532,
  coreInbound: 8652,
  coreAnswered: 5291,
  coreWithin2MinPct: 0.531,
  peakInbound: 2437,
  peakAnswered: 1567,
  peakWithin2MinPct: 0.539,
  ...overrides,
});

const practice = (odsCode, gpName, timeOfDayData, extra = {}) => ({
  odsCode,
  gpName,
  pcnCode: 'U89554',
  pcnName: 'A1 NETWORK PCN',
  icbCode: 'QUE',
  timeOfDayData,
  ...extra,
});

const selected = practice('D81004', 'ALCONBURY SURGERY', tod());
const practices = [
  selected,
  practice('D81045', 'BUCKDEN SURGERY', tod({ peakAnswered: 732, peakInbound: 943, peakWithin2MinPct: 0.858, coreWithin2MinPct: 0.862 })),
  practice('D81038', 'KIMBOLTON MEDICAL CENTRE', tod({ peakAnswered: 917, peakInbound: 1138, peakWithin2MinPct: 0.805 })),
  practice('Z99999', 'ELSEWHERE SURGERY', tod({ peakWithin2MinPct: 0.2 }), { pcnCode: 'U00000', icbCode: 'QXX' }),
];

const national = {
  timeOfDay: {
    totalInbound: 27160966,
    totalAnswered: 15675776,
    totalWithin2MinPct: 0.616,
    coreInbound: 25039293,
    coreAnswered: 15388103,
    coreWithin2MinPct: 0.616,
    peakInbound: 6801853,
    peakAnswered: 3848503,
    peakWithin2MinPct: 0.575,
  },
};

const renderTab = (props = {}) => render(
  <TelephonyTimeOfDay
    practice={selected}
    practices={practices}
    national={national}
    month="August 2026"
    previousMonth="July 2026"
    previousPractice={{ odsCode: 'D81004', timeOfDayData: tod({ peakWithin2MinPct: 0.5, coreWithin2MinPct: 0.55 }) }}
    history={[]}
    {...props}
  />,
);

describe('Telephony time-of-day tab', () => {
  it('compares 8am–10am with core hours for the practice and England', () => {
    renderTab();

    expect(screen.getAllByText('Core hours: answered within 2 min').length).toBeGreaterThan(0);
    expect(screen.getAllByText('53.1%').length).toBeGreaterThan(0);
    expect(screen.getAllByText('53.9%').length).toBeGreaterThan(0);
    // England figures sit beside the practice's.
    expect(screen.getByText('England: 61.6%')).toBeTruthy();
    expect(screen.getByText('England: 57.5%')).toBeTruthy();
    // 1,567 of 2,437 calls answered at 8am-10am.
    expect(screen.getAllByText('64.3%').length).toBeGreaterThan(0);
    expect(screen.getByText('1,567 of 2,437 calls answered')).toBeTruthy();
  });

  it('shows the month-on-month change in percentage points', () => {
    renderTab();
    // 53.9% vs 50.0% in July, and 53.1% vs 55.0%.
    expect(screen.getByText('+3.9 pts vs July')).toBeTruthy();
    expect(screen.getByText('−1.9 pts vs July')).toBeTruthy();
  });

  it('explains the morning gap in plain English', () => {
    renderTab();
    expect(screen.getByText(/0\.8 points higher than/)).toBeTruthy();
    expect(screen.getByText(/Across England mornings are 4\.1 points lower/)).toBeTruthy();
  });

  it('ranks the practice nationally, in its ICB and in its PCN', () => {
    renderTab();
    const rankings = screen.getByText('Rankings for August 2026').closest('div');
    expect(rankings).toBeTruthy();
    // 8am-10am within 2 minutes: Buckden (85.8%) and Kimbolton (80.5%) are ahead.
    expect(screen.getAllByText(/#3 of 4 in England/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/#3 of 3 in PCN/).length).toBeGreaterThan(0);
  });

  it('lists PCN peers with the selected practice highlighted', () => {
    renderTab();
    const table = screen.getByText('A1 NETWORK PCN at 8am–10am').closest('div.overflow-hidden, div');
    expect(table).toBeTruthy();
    const row = screen.getAllByText('ALCONBURY SURGERY').find((node) => node.closest('tr'));
    expect(row.closest('tr').className).toMatch(/bg-blue-50/);
    expect(screen.queryAllByText('ELSEWHERE SURGERY').filter((node) => node.closest('tr'))).toHaveLength(0);
  });

  it('explains when the month predates the time-of-day publication', () => {
    renderTab({ practice: practice('D81004', 'ALCONBURY SURGERY', undefined), month: 'May 2026' });
    const message = screen.getByText('Time-of-day data not available').closest('div');
    expect(within(message).getByText(/from June 2026 onwards/)).toBeTruthy();
  });
});
