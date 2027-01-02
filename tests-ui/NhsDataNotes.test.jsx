import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import NhsDataNotes from '../src/components/ui/NhsDataNotes.jsx';

const NOTES = [
  { id: 1, title: 'Fewer registered patients', summary: 'The total has declined.', detail: '' },
  { id: 2, title: 'Incomplete data', summary: 'Two systems sent part of their data.', detail: 'A later release corrected the total.' },
  { id: 3, title: 'Incomplete coverage', summary: 'One supplier has a problem.', detail: 'It has not been named.' },
];

describe('NHS England data notes strip', () => {
  it('shows each note with its title and summary', () => {
    render(<NhsDataNotes notes={NOTES} />);
    const strip = screen.getByTestId('nhs-data-notes');
    expect(within(strip).getByText('Fewer registered patients.')).toBeTruthy();
    expect(strip.textContent).toMatch(/The total has declined/);
    expect(within(strip).getAllByRole('button', { name: 'More' })).toHaveLength(2);
  });

  it('keeps the longer explanation behind a toggle so the strip stays small', async () => {
    const user = userEvent.setup();
    render(<NhsDataNotes notes={NOTES} />);
    const strip = screen.getByTestId('nhs-data-notes');
    const note = within(strip).getByText('Incomplete data.').closest('li');
    expect(strip.textContent).not.toMatch(/corrected the total/);

    await user.click(within(note).getByRole('button', { name: 'More' }));
    expect(strip.textContent).toMatch(/A later release corrected the total/);
    // Each note expands on its own.
    expect(strip.textContent).not.toMatch(/It has not been named/);

    await user.click(within(note).getByRole('button', { name: 'Less' }));
    expect(strip.textContent).not.toMatch(/corrected the total/);
  });

  it('renders nothing when there are no notes', () => {
    const { container } = render(<NhsDataNotes notes={[]} />);
    expect(container.innerHTML).toBe('');
  });
});
