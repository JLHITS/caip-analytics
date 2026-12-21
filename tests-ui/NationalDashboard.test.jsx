import React, { useEffect } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import NationalDemandCapacity from '../src/components/NationalDemandCapacity';
import NationalDashboard from '../src/components/national/NationalDashboard';

const practice = {
  odsCode: 'A12345', gpName: 'Example Practice', listSize: 4000,
  pcnName: 'Example PCN', pcnCode: 'U12345', totalAppointments: 1000,
  staffBreakdown: { gpAppointments: 650, otherStaffAppointments: 350 },
  appointmentModes: { faceToFace: 700, telephone: 300, homeVisit: 0, video: 0, unknown: 0 },
  appointmentStatus: { attended: 975, dna: 25, dnaPct: 2.5, unknownStatus: 0 },
};

function LoadedSource({ onLoadingChange }) {
  useEffect(() => { onLoadingChange(false); }, [onLoadingChange]);
  return null;
}

vi.mock('../src/components/NationalTelephony', () => ({ default: LoadedSource }));
vi.mock('../src/components/NationalWorkforce', () => ({ default: LoadedSource }));
vi.mock('../src/components/NationalOnlineConsultations', () => ({ default: LoadedSource }));
vi.mock('react-chartjs-2', () => ({ Line: () => null, Bar: () => null, Doughnut: () => null }));
vi.mock('../src/firebase/config', () => ({
  trackEvent: vi.fn(), trackTabView: vi.fn(), trackPracticeLookup: vi.fn(), trackNationalAIAnalysis: vi.fn(),
}));
vi.mock('../src/utils/caipAnalysisStorage', () => ({
  checkAnalysisStatus: async () => ({ exists: false }), loadArchivedAnalysis: async () => null,
  ENTIRE_TIMEFRAME_ANALYSIS_KEY: 'full', PROMPT_VERSION: 'test', saveAnalysis: vi.fn(),
}));
vi.mock('../src/utils/caipSchedule', () => ({ isSchedulableCode: () => false, fetchPracticeScheduleStatus: vi.fn() }));
vi.mock('../src/data/nationalDataRepository', () => ({
  getAppointmentSnapshot: async () => ({ practices: [practice] }),
  getPracticeAppointmentSeries: async ({ months }) => ({
    series: months.map(label => ({ status: 'ok', label, record: practice })),
  }),
  getPcnAppointmentSeries: vi.fn(),
}));

const button = name => screen.getByRole('button', { name });

describe('national dashboard', () => {
  it('allows the empty dashboard prompt to focus practice search', async () => {
    render(<NationalDemandCapacity />);
    const field = await screen.findByRole('textbox', { name: 'Search practices and PCNs' });
    fireEvent.click(button('Focus practice search'));
    expect(document.activeElement).toBe(field);
  });

  it('starts in Old view, retains the selection and date range, and resets on a fresh visit', async () => {
    const { unmount } = render(<NationalDemandCapacity initialOdsCode={practice.odsCode} />);
    const old = await screen.findByRole('button', { name: 'Old view' });
    expect(old.getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('heading', { name: 'National position' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Date range'), { target: { value: 'last3' } });
    fireEvent.click(button('New view'));
    await screen.findByRole('heading', { name: 'National position' });
    expect(screen.getByRole('heading', { name: practice.gpName })).toBeTruthy();
    expect(screen.getByRole('slider').getAttribute('aria-valuemax')).toBe('2');
    expect(button('New view').getAttribute('aria-pressed')).toBe('true');
    const nav = screen.getByRole('navigation', { name: 'National data' });
    fireEvent.click(within(nav).getByRole('button', { name: /Appointments/ }));
    fireEvent.click(button('Full data and tools'));
    expect(button(/Booking Waits/)).toBeTruthy();
    fireEvent.click(button('Back to charts'));
    expect(await screen.findByRole('heading', { name: 'Access by urgency' })).toBeTruthy();
    fireEvent.click(button('Old view'));
    expect(screen.getByLabelText('Date range').value).toBe('last3');
    fireEvent.click(button('New view'));
    unmount();
    render(<NationalDemandCapacity initialOdsCode={practice.odsCode} />);
    expect((await screen.findByRole('button', { name: 'Old view' })).getAttribute('aria-pressed')).toBe('true');
  });

  it('preserves gaps and zero values in the chart, table, and national measure selector', () => {
    const onOpenMetric = vi.fn();
    const metrics = {
      ...practice, hasTelephonyData: true, inboundCalls: 300, missedCalls: 0, missedCallPct: 0, gpApptPerDayPct: 1,
    };
    render(<NationalDashboard section="overview" month="October 2026" metrics={metrics}
      national={{ gpApptPerDayPct: [0.5, 1, 1.5, 2], missedCallPct: [0, 1, 2, 3] }}
      onOpenMetric={onOpenMetric} timeline={[
        { ...metrics, month: 'August 2026' },
        { isGap: true, month: 'September 2026' },
        { ...metrics, month: 'October 2026' },
      ]} />);
    expect(screen.getByText('25th percentile')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('National position measure'), { target: { value: 'missedCallPct' } });
    expect(screen.getByText('0th percentile')).toBeTruthy();
    const chart = screen.getByRole('slider');
    fireEvent.keyDown(chart, { key: 'ArrowLeft' });
    expect(chart.getAttribute('aria-valuetext')).toContain('September 2026, Appointments Unavailable');
    fireEvent.change(screen.getByLabelText('Chart units'), { target: { value: 'Per 1,000' } });
    fireEvent.click(button('Show data table'));
    const table = screen.getByRole('region', { name: 'Monthly data' });
    expect(within(table).getAllByText('250.0')).toHaveLength(2);
    expect(within(table).getByText('September 2026').closest('tr').textContent).toContain('———');
    fireEvent.click(button('Show all 19 measures'));
    fireEvent.click(button('Did not attend'));
    expect(onOpenMetric).toHaveBeenCalledWith('dnaPct');
  });
});
