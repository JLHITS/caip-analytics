import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import InspectionProgress from '../src/components/practice-access/InspectionProgress.jsx';

const stages = [
  { id: 'validate', label: 'Validating practice', status: 'done' },
  {
    id: 'discover',
    label: 'Finding important pages',
    status: 'current',
    message: 'Checked two public pages.',
    completed: 2,
    total: 5,
  },
  { id: 'audit', label: 'Checking patient access', status: 'pending' },
];

describe('InspectionProgress', () => {
  it('announces the real current stage and exposes work-unit progress', () => {
    const { container } = render(<InspectionProgress stages={stages} onCancel={() => {}} />);

    const liveStatus = screen.getByRole('status');
    expect(liveStatus.textContent).toContain('Finding important pages');
    expect(liveStatus.textContent).toContain('Checked two public pages.');
    expect(liveStatus.closest('[aria-busy="true"]')).toBeNull();
    expect(screen.getByRole('list', { name: 'Inspection progress' })).toBeTruthy();

    const progressbar = screen.getByRole('progressbar', {
      name: 'Finding important pages progress',
    });
    expect(progressbar.getAttribute('aria-valuemin')).toBe('0');
    expect(progressbar.getAttribute('aria-valuemax')).toBe('5');
    expect(progressbar.getAttribute('aria-valuenow')).toBe('2');
    expect(container.querySelector('[aria-busy="true"]')).toBeTruthy();
    expect(screen.getByText('2 of 5')).toBeTruthy();
  });

  it('supports keyboard activation for cancel and return actions', async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    const onExit = vi.fn();
    render(<InspectionProgress stages={stages} onCancel={onCancel} onExit={onExit} />);

    const cancel = screen.getByRole('button', { name: 'Cancel inspection' });
    cancel.focus();
    await user.keyboard('{Enter}');
    expect(onCancel).toHaveBeenCalledOnce();

    const exit = screen.getByRole('button', { name: 'Return to tools' });
    exit.focus();
    await user.keyboard(' ');
    expect(onExit).toHaveBeenCalledOnce();
  });
});
