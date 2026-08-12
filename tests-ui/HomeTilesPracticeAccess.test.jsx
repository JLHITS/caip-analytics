import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import HomeTiles from '../src/components/ui/HomeTiles.jsx';

const renderHome = (overrides = {}) => {
  const props = {
    onSelectTool: vi.fn(),
    disclaimerAccepted: true,
    onAcceptDisclaimer: vi.fn(),
    onLearnMore: vi.fn(),
    onOpenTestimonial: vi.fn(),
    ...overrides,
  };
  render(<HomeTiles {...props} />);
  return props;
};

describe('Practice Access Inspector home panel', () => {
  it('has a labelled URL field, reassurance and an associated validation error', async () => {
    const user = userEvent.setup();
    renderHome();

    const region = screen.getByRole('region', { name: 'Practice Access Inspector' });
    expect(region).toBeTruthy();
    expect(screen.getByText('Website access tool')).toBeTruthy();
    expect(screen.getByText(/only checks publicly available website pages/i)).toBeTruthy();

    const input = screen.getByRole('textbox', { name: 'Enter your GP practice website' });
    expect(input.getAttribute('type')).toBe('url');
    await user.click(screen.getByRole('button', { name: 'Run access inspection' }));

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toMatch(/enter your GP practice website/i);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toContain(alert.id);
  });

  it('opens the inspector with a trimmed public URL using keyboard form submission', async () => {
    const user = userEvent.setup();
    const props = renderHome();
    const input = screen.getByRole('textbox', { name: 'Enter your GP practice website' });

    await user.type(input, '  examplepractice.nhs.uk  ');
    await user.keyboard('{Enter}');

    expect(props.onSelectTool).toHaveBeenCalledTimes(1);
    expect(props.onSelectTool).toHaveBeenCalledWith({
      dataSource: 'practice-access',
      mainTab: 'inspector',
      initialUrl: 'examplepractice.nhs.uk',
    });
  });

  it('keeps the inspector unavailable until the shared disclaimer is accepted', () => {
    renderHome({ disclaimerAccepted: false });

    const input = screen.getByRole('textbox', { name: 'Enter your GP practice website' });
    const submit = screen.getByRole('button', { name: 'Run access inspection' });
    expect(input.disabled).toBe(true);
    expect(submit.disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'I understand' })).toBeTruthy();
  });

  it('uses a stacked mobile form with full-size accessible controls before the small breakpoint', () => {
    renderHome();

    const input = screen.getByRole('textbox', { name: 'Enter your GP practice website' });
    const submit = screen.getByRole('button', { name: 'Run access inspection' });
    const controls = input.parentElement;
    expect(controls.classList.contains('flex-col')).toBe(true);
    expect(controls.classList.contains('sm:flex-row')).toBe(true);
    expect(input.classList.contains('min-h-11')).toBe(true);
    expect(submit.classList.contains('min-h-11')).toBe(true);
  });
});
