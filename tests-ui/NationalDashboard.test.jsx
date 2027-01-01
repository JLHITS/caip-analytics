import React, { useEffect } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
vi.mock('../src/data/nationalMonths', () => ({
  loadNationalMonths: async () => ['July', 'August', 'September', 'October'].map(month => `${month} 2026`),
}));
vi.mock('../src/data/nationalDataRepository', () => ({
  getAppointmentSnapshot: async () => ({ practices: [practice] }),
  getPracticeAppointmentSeries: async ({ months }) => ({
    series: months.map(label => ({ status: 'ok', label, record: practice })),
  }),
  getPcnAppointmentSeries: vi.fn(),
}));

const button = name => screen.getByRole('button', { name });

describe('national dashboard', () => {
  beforeEach(() => localStorage.clear());

  it('allows the empty dashboard prompt to focus practice search', async () => {
    render(<NationalDemandCapacity />);
    const field = await screen.findByRole('textbox', { name: 'Search practices and PCNs' });
    expect(screen.getByRole('heading', { name: 'National Demand & Capacity' })).toBeTruthy();
    expect(screen.queryByText(/No appointment record/)).toBeNull();
    fireEvent.click(button('Focus practice search'));
    expect(document.activeElement).toBe(field);
  });

  it('opens the new view, and keeps the selection and date range when switching', async () => {
    render(<NationalDemandCapacity initialOdsCode={practice.odsCode} />);
    await screen.findByRole('heading', { name: 'National position' });
    expect(button('New view').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('heading', { name: practice.gpName })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Date range'), { target: { value: 'last3' } });
    await waitFor(() => expect(screen.getByRole('slider').getAttribute('aria-valuemax')).toBe('2'));
    const nav = screen.getByRole('navigation', { name: 'National data' });
    fireEvent.click(within(nav).getByRole('button', { name: /Appointments/ }));
    fireEvent.click(button('Full data and tools'));
    expect(button(/Booking Waits/)).toBeTruthy();
    fireEvent.click(button('Back to charts'));
    expect(await screen.findByRole('heading', { name: 'Access by urgency' })).toBeTruthy();
    fireEvent.click(button('Old view'));
    expect(screen.queryByRole('heading', { name: 'Access by urgency' })).toBeNull();
    expect(screen.getByLabelText('Date range').value).toBe('last3');
    fireEvent.click(button('New view'));
    expect(await screen.findByRole('heading', { name: 'National position' })).toBeTruthy();
  });

  it('remembers a chosen view on later visits, and saves nothing before that', async () => {
    const visit = () => render(<NationalDemandCapacity initialOdsCode={practice.odsCode} />);
    const pressed = async name => (await screen.findByRole('button', { name })).getAttribute('aria-pressed');
    const first = visit();
    expect(await pressed('New view')).toBe('true');
    expect(localStorage.getItem('caip-national-view')).toBeNull();
    fireEvent.click(button('Old view'));
    first.unmount();

    const second = visit();
    expect(await pressed('Old view')).toBe('true');
    expect(screen.queryByRole('heading', { name: 'National position' })).toBeNull();
    // Choosing another practice must not undo the choice.
    fireEvent.click(button('Clear selection'));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Search practices and PCNs' }), { target: { value: practice.odsCode } });
    fireEvent.click((await screen.findAllByText(practice.gpName))[0]);
    expect(await pressed('Old view')).toBe('true');
    fireEvent.click(button('New view'));
    second.unmount();

    visit();
    expect(await pressed('New view')).toBe('true');
  });

  it('shows a PCN’s reported calls with their coverage, and every practice behind them', () => {
    const member = (odsCode, gpName, listSize, calls) => ({
      ...practice, odsCode, gpName, listSize, sameDayPct: 40, gpApptPerDayPct: 1, workforce: null,
      gpWte: 0, telephony: calls ? { inboundCalls: calls } : null, hasTelephonyData: Boolean(calls),
      inboundCalls: calls, answeredCalls: calls * 0.8, missedCalls: calls * 0.1, missedCallPct: calls ? 10 : null,
      oc: { suppliers: ['TPP'] }, hasOCData: true, ocSubmissions: 50, ocClinicalSubmissions: 25,
    });
    const members = [member('A', 'Alder Surgery', 1000, 300), member('B', 'Birch Surgery', 3000, 900), member('C', 'Cedar Surgery', 2000, 0)];
    const metrics = {
      ...practice, isPcnAggregate: true, memberCount: 3, listSize: 6000, sameDayPct: 40,
      hasTelephonyData: false, inboundCalls: 1200, answeredCalls: 960, missedCalls: 120, missedCallPct: null,
      telephony: { isPcnAggregate: true, practicesWithData: 2, memberOdsCodes: ['A', 'B'], listSize: 4000 },
      hasOCData: true, ocSubmissions: 150, ocClinicalSubmissions: 75,
      oc: { isPcnAggregate: true, practicesWithData: 3, memberOdsCodes: ['A', 'B', 'C'], listSize: 6000 },
    };
    const onOpenPractice = vi.fn();
    const { rerender } = render(<NationalDashboard section="telephony" month="October 2026" metrics={metrics} members={members}
      national={{ missedCallPct: [5, 10, 15] }} timeline={[]} onOpenPractice={onOpenPractice} />);

    expect(screen.getByRole('note').textContent).toMatch(/Telephony covers 2 of 3 practices.*Cedar Surgery/);
    expect(screen.getByLabelText('October 2026 headline figures').textContent).toMatch(/1,200.*2 of 3 practices/);
    const table = within(screen.getByRole('region', { name: 'Practice breakdown' }));
    const names = () => table.getAllByRole('button', { name: /Surgery/ }).map(item => item.textContent);
    expect(names()).toEqual(['Birch Surgery', 'Cedar Surgery', 'Alder Surgery']);
    expect(table.getByText('Whole PCN').closest('tr').textContent).toContain('300.0');
    expect(table.getByText('Cedar Surgery').closest('tr').textContent).toMatch(/No telephony figures—/);

    // The practice with no figure stays last in either direction.
    fireEvent.click(table.getByRole('button', { name: 'Inbound calls' }));
    expect(names()).toEqual(['Birch Surgery', 'Alder Surgery', 'Cedar Surgery']);
    fireEvent.click(table.getByRole('button', { name: 'Inbound calls' }));
    expect(names()).toEqual(['Alder Surgery', 'Birch Surgery', 'Cedar Surgery']);
    fireEvent.click(table.getByRole('button', { name: 'Alder Surgery' }));
    expect(onOpenPractice).toHaveBeenCalledWith('A');

    rerender(<NationalDashboard section="workforce" month="October 2026" metrics={metrics} members={members} national={{}} timeline={[]} />);
    expect(screen.getByText('Cedar Surgery').closest('tr').textContent).toBe('Cedar SurgeryNo workforce figures2,000—————');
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
