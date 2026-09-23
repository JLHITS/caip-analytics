import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/firebase/config', () => ({
  trackEvent: vi.fn(),
}));

vi.mock('../src/utils/localToolAnalytics', () => ({
  LOCAL_TOOL_IDS: { GSF: 'gsf' },
  trackLocalToolEvent: vi.fn(),
}));

vi.mock('jspdf', () => ({ default: vi.fn() }));
vi.mock('html2canvas', () => ({ default: vi.fn() }));

const GSFReport = (await import('../src/components/GSFReport.jsx')).default;

const REPORT = '*GSF Register All Patients (To Run)* - 2020 Version 1';

const toCsv = (rows) => rows.map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');

async function upload(rows) {
  const user = userEvent.setup();
  const { container } = render(<GSFReport />);
  const file = new File([toCsv(rows)], 'gsf.csv', { type: 'text/csv' });
  await user.upload(container.querySelector('input[type="file"]'), file);
  await screen.findByText('GSF Report Dashboard');
  return user;
}

describe('GSFReport', () => {
  it('shows codes from a SystmOne breakdown in the patient list', async () => {
    const headers = ['NHS Number', 'First Name', 'Surname', `${REPORT}: Read code`, `${REPORT}: Event date`,
      'Date of Death', 'Registration Status', 'GSF Info - Patient carer: Relationship',
      'QOF Palliative Care Register: Strategic Reporting ID', 'QOF - Cancer: Strategic Reporting ID',
      'GSF Info - ReSPECT Letter Scanned: Strategic Reporting ID'];
    const person = (code, date) => ['9990001111', 'Ann', 'Example', code, date, '', 'Current', 'Wife', '88', '88', '88'];
    const user = await upload([
      headers,
      person('Gold standards framework prognostic indicator stage C (yellow) - weeks prognosis (XaZbD)', '12/03/2026'),
      person('Not for attempted CPR (cardiopulmonary resuscitation) (XaZ9c)', '12/03/2026'),
      person('Preferred place of death: home (XaJ3g)', '12/03/2026'),
    ]);

    expect(screen.getByText('Data check')).toBeTruthy();
    expect(screen.getByText(/All expected columns found/)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: /Patient List/ }));
    const row = screen.getByText('Example, Ann').closest('tr');
    expect(within(row).getByText('A')).toBeTruthy();
    expect(within(row).getByText('DNACPR')).toBeTruthy();
    expect(within(row).getByText('Home')).toBeTruthy();
  });

  it('marks columns missing from the export instead of showing crosses', async () => {
    const user = await upload([
      ['NHS Number', 'Surname', 'Registration Status'],
      ['2223334444', 'Example', 'Current'],
    ]);

    expect(screen.getByText(/No "Read code" column was found/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Patient List/ }));
    const row = screen.getByText('Example').closest('tr');
    expect(within(row).getAllByTitle('Not included in this export').length).toBeGreaterThanOrEqual(10);
  });

  it('opens the code reference from the upload screen', async () => {
    const user = userEvent.setup();
    render(<GSFReport />);
    await user.click(screen.getByRole('button', { name: /Which codes does the report use/ }));
    expect(screen.getByText('Codes used by the GSF Report')).toBeTruthy();
    expect(screen.getAllByText('XaZbE').length).toBeGreaterThan(0);
    expect(screen.getByText(/letter type ID 288466/, { selector: 'li' })).toBeTruthy();
  });
});
