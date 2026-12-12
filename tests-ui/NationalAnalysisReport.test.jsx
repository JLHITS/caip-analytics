import React from 'react';
import { render, screen, within, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import NationalAnalysisReport from '../src/components/analysis/NationalAnalysisReport';
import {
  buildAnalysisEvidence,
  matchAnalysisEvidence,
  parseAnalysisSections,
  restoreAnalysisEvidence,
} from '../src/utils/nationalAnalysisPresentation';

const metrics = {
  dnaPct: 4.25,
  missedCallPct: 12.5,
  urgentSameDayPct: 85,
  sameDayPct: 55,
  gpApptOrOCPerDayPct: 1.23,
  listSize: 10000,
  inboundCalls: 4000,
  hasTelephonyData: true,
  hasOCData: true,
};
const nationalArrays = {
  dnaPct: [1, 2, 5, 6],
  missedCallPct: [1, 4, 10, 15],
  urgentSameDayPct: [40, 60, 70, 90],
  sameDayPct: [30, 40, 60, 80],
  gpApptOrOCPerDayPct: [0.5, 1, 1.5, 2],
  inboundCallsPer1000: [100, 200, 300, 500],
  patientsPerGpWte: [1000, 1500, 2000, 2500],
};
const baseProps = {
  practiceName: 'Example Medical Practice',
  odsCode: 'A12345',
  analysisMonth: 'August 2026',
  metricMonth: 'August 2026',
  metrics,
  nationalArrays,
};

describe('national CAIP analysis presentation', () => {
  it('normalises plain, bold, numbered and hash section titles without changing their findings', () => {
    render(<NationalAnalysisReport {...baseProps} text={`**Whats working well**
- **DNA rate:** 4.25%, with *stable* attendance.

## Room for improvement
The missed call rate is 12.5%.

3. **Actions / Considerations:**
1. Review the callback process.
2. Keep the existing clinical interpretation.`} />);
    expect(screen.getByRole('heading', { name: 'Whats working well' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Room for improvement' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Actions / Considerations' })).toBeTruthy();
    expect(screen.getByText('stable').tagName).toBe('EM');
    expect(screen.getByText('DNA rate:').tagName).toBe('STRONG');
    expect(screen.getByText('Keep the existing clinical interpretation.')).toBeTruthy();
    const actions = screen.getByRole('region', { name: 'Actions / Considerations' });
    expect(within(actions).getByRole('list').tagName).toBe('OL');
    expect(within(actions).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByRole('navigation', { name: 'Analysis sections' }).querySelectorAll('a')).toHaveLength(3);
  });

  it('places each chart in its matching finding, and can repeat supporting figures in the action section', () => {
    render(<NationalAnalysisReport {...baseProps} text={`Whats working well
- DNA rate is 4.25%.
- Clinically urgent appointments are mostly seen on the same day.

Room for improvement
- Missed call rate is 12.5%.
- The missed call rate remains an access issue.

Actions / Considerations
- Reduce the missed call rate through review of the callback process.`} />);
    const dna = screen.getByText('DNA rate is 4.25%.').closest('.analysis-finding');
    expect(within(dna).getByRole('figure', { name: 'Did not attend (DNA) rate' })).toBeTruthy();
    expect(within(dna).queryByRole('figure', { name: 'Missed call rate' })).toBeNull();
    expect(screen.queryByRole('figure', { name: 'All appointments booked for the same day' })).toBeNull();
    expect(screen.getAllByRole('figure', { name: 'Missed call rate' })).toHaveLength(2);
    expect(screen.getAllByText('Related figure · August 2026')).toHaveLength(4);
    expect(screen.getByRole('img', { name: /DNA.*4.25%.*50th national percentile/ })).toBeTruthy();
  });

  it('groups related figures in one finding with individual, accessible links to their data', () => {
    const onOpenMetric = vi.fn();
    render(<NationalAnalysisReport {...baseProps} text="Compare inbound calls, the missed call rate and the DNA rate." onOpenMetric={onOpenMetric} />);
    const group = screen.getByRole('group', { name: 'Figures for this finding' });
    expect(within(group).getAllByRole('figure')).toHaveLength(3);
    const link = within(group).getByRole('button', { name: /Missed call rate.*See it in Telephony/ });
    fireEvent.click(link);
    expect(onOpenMetric).toHaveBeenCalledWith('missedCallPct');
    expect(within(group).getByRole('img', { name: /Missed call rate.*75th national percentile/ })).toBeTruthy();
  });

  it('preserves nested lists, wrapped paragraphs, tables and reference links', () => {
    render(<NationalAnalysisReport {...baseProps} text={`Whats working well
- **Attendance:** the DNA rate is 4.25%,
  and the finding continues on this line.
  - Retain this nested explanation.

Room for improvement
| Measure | Value |
| --- | --- |
| Calls | 42 |

Actions / Considerations
Read the [source][nhs].

[nhs]: https://www.nhs.uk`} />);
    expect(screen.getByText(/and the finding continues on this line/)).toBeTruthy();
    expect(screen.getByText('Retain this nested explanation.').closest('ul').parentElement.closest('li')).toBeTruthy();
    expect(screen.getAllByRole('figure')).toHaveLength(1);
    expect(screen.getByRole('table').textContent).toContain('Calls42');
    expect(screen.getByRole('link', { name: 'source' }).getAttribute('href')).toBe('https://www.nhs.uk');
  });

  it('does not turn a sentence containing section words into a heading or discard an unstructured response', () => {
    const text = 'Actions should address capacity.\n\nThe DNA rate is 4.25%.\n\nNo further metrics are available.';
    const { container } = render(<NationalAnalysisReport {...baseProps} text={text} />);
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(container.textContent).toContain('Actions should address capacity.');
    expect(container.textContent).toContain('No further metrics are available.');
    expect(screen.getByRole('figure')).toBeTruthy();
  });

  it('preserves code fences, headings within code, and subheadings', () => {
    const text = 'Whats working well\n### Attendance\nDNA rate is stable.\n\n```text\nRoom for improvement\n```\n\nActions / Considerations\nReview attendance.';
    expect(parseAnalysisSections(text)).toHaveLength(2);
    render(<NationalAnalysisReport {...baseProps} text={text} />);
    expect(screen.getByRole('heading', { name: 'Attendance' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Room for improvement' })).toBeNull();
    expect(screen.getByText('Room for improvement').closest('code')).toBeTruthy();
  });

  it('keeps Markdown subheadings inside the three curated sections', () => {
    const text = '## ✅ Whats working well\n## Attendance\nDNA rate is stable.\n\nRoom for improvement\n## Capacity\nRetain this finding.\n\nActions / Considerations\nReview access.';
    expect(parseAnalysisSections(text)).toHaveLength(3);
    render(<NationalAnalysisReport {...baseProps} text={text} />);
    const strengths = screen.getByRole('region', { name: 'Whats working well' });
    expect(within(strengths).getByRole('heading', { name: 'Attendance', level: 4 })).toBeTruthy();
    expect(screen.getByText('Retain this finding.')).toBeTruthy();
  });

  it('never executes generated HTML or unsafe URLs', () => {
    const { container } = render(<NationalAnalysisReport text={'Whats working well\n<script>alert(1)</script>\n\n[unsafe](javascript:alert%281%29)\n\n**Keep this finding.**'} />);
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('a[href^="javascript:"]')).toBeNull();
    expect(screen.getByText('Keep this finding.')).toBeTruthy();
  });

  it('hides charts from a different month while retaining the full saved report', () => {
    render(<NationalAnalysisReport {...baseProps} metricMonth="July 2026" text={'Whats working well\nDNA rate is 4.25%.'} />);
    expect(screen.queryByRole('figure')).toBeNull();
    expect(screen.getByText(/Related charts are hidden/)).toBeTruthy();
    expect(screen.getByText('DNA rate is 4.25%.')).toBeTruthy();
  });

  it('does not create unavailable or invalid charts, and retains a valid zero', () => {
    const evidence = buildAnalysisEvidence({ ...metrics, dnaPct: 0, missedCallPct: NaN, gpApptOrOCPerDayPct: Infinity }, nationalArrays);
    expect(evidence.find(m => m.key === 'dnaPct').value).toBe(0);
    expect(evidence.find(m => m.key === 'dnaPct').percentile).toBe(0);
    expect(evidence.find(m => m.key === 'missedCallPct')).toBeUndefined();
    expect(evidence.find(m => m.key === 'gpApptOrOCPerDayPct')).toBeUndefined();
    expect(buildAnalysisEvidence(metrics, {})).toEqual([]);
    expect(buildAnalysisEvidence(null, nationalArrays)).toEqual([]);
    expect(buildAnalysisEvidence({ ...metrics, hasTelephonyData: false }, nationalArrays).some(m => m.key === 'missedCallPct')).toBe(false);
  });

  it('uses the actual workforce measure without inverting its value or percentile', () => {
    const evidence = buildAnalysisEvidence(metrics, nationalArrays, { patientsPerGpWte: 2000 });
    const workforce = matchAnalysisEvidence('There are 2,000 patients per GP WTE.', evidence);
    expect(workforce).toHaveLength(1);
    expect(workforce[0].value).toBe(2000);
    expect(workforce[0].percentile).toBe(50);
    expect(matchAnalysisEvidence('Review staffing capacity, phone systems and clinical work.', evidence)).toEqual([]);
    expect(matchAnalysisEvidence('Urgent same-day appointments', evidence).map(m => m.key)).toEqual(['urgentSameDayPct']);
    expect(matchAnalysisEvidence('Non-urgent appointments within 14 days', evidence)).toEqual([]);
  });

  it('exposes copy, collapse and section navigation with accessible names', () => {
    const onCopy = vi.fn();
    const onToggleMinimized = vi.fn();
    const props = { ...baseProps, onCopy, onToggleMinimized, text: 'Whats working well\nA finding.\n\nActions / Considerations\nAn action.' };
    const { rerender } = render(<NationalAnalysisReport {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy analysis' }));
    expect(onCopy).toHaveBeenCalledOnce();
    const collapse = screen.getByRole('button', { name: 'Minimise' });
    expect(collapse.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(collapse);
    expect(onToggleMinimized).toHaveBeenCalledOnce();
    const link = screen.getByRole('link', { name: /Actions \/ Considerations/ });
    expect(document.getElementById(link.getAttribute('href').slice(1))).toBeTruthy();
    rerender(<NationalAnalysisReport {...props} isMinimized />);
    expect(screen.getByRole('button', { name: 'Expand' }).getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('offers to email the analysis only when an email handler is supplied', () => {
    const onEmail = vi.fn();
    const props = { ...baseProps, text: 'Whats working well\nA finding.' };
    const { rerender } = render(<NationalAnalysisReport {...props} />);
    expect(screen.queryByRole('button', { name: 'Email analysis' })).toBeNull();
    rerender(<NationalAnalysisReport {...props} onEmail={onEmail} />);
    fireEvent.click(screen.getByRole('button', { name: 'Email analysis' }));
    expect(onEmail).toHaveBeenCalledOnce();
  });

  it('rebuilds emailed figures only from known metric definitions', () => {
    const evidence = buildAnalysisEvidence(metrics, nationalArrays);
    const sent = evidence.map(({ key, value, percentile }) => ({ key, value, percentile }));
    const restored = restoreAnalysisEvidence([...sent, { key: 'injected', value: 1, percentile: 50 }]);
    expect(restored.map(m => m.key)).toEqual(evidence.map(m => m.key));
    expect(restored.find(m => m.key === 'dnaPct').label).toBe('Did not attend (DNA) rate');
    expect(restoreAnalysisEvidence([
      { key: 'dnaPct', value: '4', percentile: 50 },
      { key: 'missedCallPct', value: 12, percentile: null },
      { key: 'sameDayPct', value: 55, percentile: 140 },
    ])).toEqual([expect.objectContaining({ key: 'sameDayPct', percentile: 100 })]);
    expect(restoreAnalysisEvidence('not a list')).toEqual([]);
  });
});
