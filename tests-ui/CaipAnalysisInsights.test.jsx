import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import NationalAnalysisReport from '../src/components/analysis/NationalAnalysisReport.jsx';
import AnalysisAtAGlance from '../src/components/analysis/AnalysisAtAGlance.jsx';
import CaipScheduleModal from '../src/components/modals/CaipScheduleModal.jsx';
import { compareAnalysisEvidence, summariseAnalysis } from '../src/utils/nationalAnalysisPresentation';

vi.mock('../src/utils/pracPopUtils', () => ({ getPracticeByODS: () => null }));
vi.mock('../src/components/ui/PracticeLookup', () => ({
  default: ({ onSelect }) => (
    <button type="button" onClick={() => onSelect({ odsCode: 'A81002', practiceName: 'Queens Park Medical Centre' })}>
      Pick Queens Park
    </button>
  ),
}));

afterEach(() => vi.unstubAllGlobals());

const TEXT = `**Overall:** Telephony is the main pressure point.

## Whats working well
- **DNA rate:** 4.25% is low.

## Room for improvement
- **Missed call rate:** 12.5% is high.

## Actions / Considerations
1. **Review the callback process.**`;

const metrics = { dnaPct: 4.25, missedCallPct: 12.5, listSize: 10000, hasTelephonyData: true, hasOCData: true };
const nationalArrays = { dnaPct: [1, 2, 5, 6], missedCallPct: [1, 4, 10, 15] };
const previous = [
  { key: 'dnaPct', value: 5.5, percentile: 75 },
  { key: 'missedCallPct', value: 9.25, percentile: 50 },
];
const current = [
  { key: 'dnaPct', value: 4.25, percentile: 50 },
  { key: 'missedCallPct', value: 12.5, percentile: 75 },
];

describe('CAIP Analysis report: figures lead back to the data', () => {
  it('shows what changed since last month and opens the tab behind each figure', async () => {
    const user = userEvent.setup();
    const onOpenMetric = vi.fn();
    const onOpenPrevious = vi.fn();
    render(
      <NationalAnalysisReport
        text={TEXT}
        practiceName="Example Practice"
        odsCode="A12345"
        analysisMonth="October 2026"
        metricMonth="October 2026"
        metrics={metrics}
        nationalArrays={nationalArrays}
        comparison={{ month: 'September 2026', rows: compareAnalysisEvidence(previous, current) }}
        onOpenMetric={onOpenMetric}
        onOpenPrevious={onOpenPrevious}
        previousMonth="September 2026"
      />,
    );

    const changes = screen.getByRole('region', { name: 'What changed since September 2026' });
    const table = within(changes).getByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(within(table).getByRole('columnheader', { name: 'September 2026' })).toBeTruthy();
    expect(within(table).getByText('9.25%')).toBeTruthy();
    expect(within(table).getByText('+3.25 pts')).toBeTruthy();

    await user.click(within(table).getByRole('button', { name: 'Missed call rate' }));
    expect(onOpenMetric).toHaveBeenLastCalledWith('missedCallPct');

    await user.click(within(changes).getByRole('button', { name: 'Read the September 2026 analysis' }));
    expect(onOpenPrevious).toHaveBeenCalledTimes(1);

    const figure = screen.getByRole('figure', { name: 'Did not attend (DNA) rate' });
    await user.click(within(figure).getByRole('button', { name: /See it in DNA rates/ }));
    expect(onOpenMetric).toHaveBeenLastCalledWith('dnaPct');
    expect(within(figure).getByText('Practice position')).toBeTruthy();
  });

  it('lays out an archived analysis with the figures it was written from', () => {
    render(
      <NationalAnalysisReport
        text={TEXT}
        practiceName="Example PCN"
        odsCode="PCN-U00001"
        entityType="pcn"
        analysisMonth="September 2026"
        metricMonth="September 2026"
        evidenceOverride={previous}
      />,
    );
    const figure = screen.getByRole('figure', { name: 'Missed call rate' });
    expect(within(figure).getByText('9.25')).toBeTruthy();
    expect(within(figure).getByText('PCN position')).toBeTruthy();
    expect(within(figure).queryByRole('button')).toBeNull();
    expect(screen.getByText(/Primary Care Network · pooled member practices/)).toBeTruthy();
    expect(screen.queryByRole('region', { name: /What changed/ })).toBeNull();
  });
});

describe('CAIP Analysis at a glance', () => {
  it('quotes the summary and first findings, shows the biggest moves, and opens the report', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const rows = compareAnalysisEvidence(previous, current);
    render(
      <AnalysisAtAGlance
        digest={summariseAnalysis(TEXT)}
        month="October 2026"
        selectedMonth="October 2026"
        changes={rows}
        previousMonth="September 2026"
        onOpen={onOpen}
      />,
    );
    expect(screen.getByRole('heading', { name: 'CAIP Analysis at a glance' })).toBeTruthy();
    expect(screen.getByText('Telephony is the main pressure point.')).toBeTruthy();
    // Each lead carries its whole finding as a title; the change chips repeat the figure names.
    expect(screen.getByTitle('DNA rate: 4.25% is low.').textContent).toBe('DNA rate');
    expect(screen.getByTitle('Missed call rate: 12.5% is high.').textContent).toBe('Missed call rate');
    expect(screen.getByText('Review the callback process')).toBeTruthy();
    expect(screen.getAllByText('Missed call rate')).toHaveLength(2);
    expect(screen.getByText('Biggest moves since September 2026:')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Read the full analysis/ }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});

describe('One monthly email, from anywhere', () => {
  it('asks for the practice first when opened outside a practice page', async () => {
    const user = userEvent.setup();
    const calls = [];
    vi.stubGlobal('fetch', vi.fn((url, options) => {
      calls.push(JSON.parse(options.body));
      return Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true, expiresInMinutes: 15 }) });
    }));
    render(<CaipScheduleModal isOpen onClose={() => {}} />);

    expect(screen.getByText(/Any CAIP.app news too/)).toBeTruthy();
    await user.type(screen.getByLabelText('NHS email address'), 'jo.bloggs@nhs.net');
    await user.click(screen.getByRole('button', { name: 'Email me a code' }));
    expect(screen.getByRole('alert').textContent).toMatch(/Choose your practice first/);
    expect(calls).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Pick Queens Park' }));
    expect(screen.getByRole('button', { name: 'Change' })).toBeTruthy();
    expect(screen.getAllByText('Queens Park Medical Centre').length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Email me a code' }));
    expect(calls[0]).toEqual({ action: 'request-code', email: 'jo.bloggs@nhs.net', odsCode: 'A81002', practiceName: 'Queens Park Medical Centre' });
    expect(await screen.findByText(/We’ve sent a 6-digit code to/)).toBeTruthy();
  });

  it('describes a PCN schedule as a PCN', () => {
    render(<CaipScheduleModal isOpen onClose={() => {}} odsCode="PCN-U00001" practiceName="Example PCN" />);
    expect(screen.getByText(/The PCN’s analysis is generated once and sent to everyone/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Pick Queens Park' })).toBeNull();
  });
});
