import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import NhsDataNotes from '../src/components/ui/NhsDataNotes.jsx';
import { getNhsDataNotes } from '../src/constants/nhsDataNotes.js';

describe('NHS England data notes strip', () => {
  it('shows each note for the month with its title and summary', () => {
    render(<NhsDataNotes notes={getNhsDataNotes({ months: ['August 2026'], datasets: ['online-consultations'] })} />);

    const strip = screen.getByTestId('nhs-data-notes');
    expect(within(strip).getByText('Reduction in total number of registered patients.')).toBeTruthy();
    expect(strip.textContent).toMatch(/declined by 198,600 in August 2026/);
    expect(within(strip).getByText('Incomplete data submissions for August.')).toBeTruthy();
    expect(strip.textContent).toMatch(/EConsult, EvergreenLife, iPlato, Rapid Health and Silicon Practice/);
  });

  it('keeps the longer explanation behind a toggle so the strip stays small', async () => {
    const user = userEvent.setup();
    render(<NhsDataNotes notes={getNhsDataNotes({ months: ['August 2026'], datasets: ['online-consultations'] })} />);

    const strip = screen.getByTestId('nhs-data-notes');
    const augustNote = within(strip).getByText('Incomplete data submissions for August.').closest('li');
    expect(strip.textContent).not.toMatch(/refreshed the national time series/);

    await user.click(within(augustNote).getByRole('button', { name: 'More' }));
    expect(strip.textContent).toMatch(/August now totals 8,177,451 submissions from 5,940 practices/);
    expect(strip.textContent).toMatch(/August practice figures shown here remain those from the original August release/);
    // Each note expands on its own.
    expect(strip.textContent).not.toMatch(/NHSE has not named the supplier/);

    await user.click(within(augustNote).getByRole('button', { name: 'Less' }));
    expect(strip.textContent).not.toMatch(/refreshed the national time series/);
  });

  it('renders nothing when the month has no notes', () => {
    const { container } = render(<NhsDataNotes notes={getNhsDataNotes({ months: ['June 2026'] })} />);
    expect(container.innerHTML).toBe('');
  });
});
