import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import NationalMaintenanceSplash from '../src/components/ui/NationalMaintenanceSplash.jsx';
import HomeTiles from '../src/components/ui/HomeTiles.jsx';

vi.mock('../src/firebase/config', () => ({ trackEvent: vi.fn() }));

// The splash opens the monthly CAIP Analysis sign-up, unlocked so the person picks their practice.
vi.mock('../src/components/modals/CaipScheduleModal.jsx', () => ({
  default: ({ isOpen, odsCode }) => (
    isOpen ? <div data-testid="subscribe-modal">{odsCode || 'choose a practice'}</div> : null
  ),
}));

const renderSplash = (overrides = {}) => {
  const props = {
    onGoHome: vi.fn(),
    onSelectTool: vi.fn(),
    ...overrides,
  };
  render(<NationalMaintenanceSplash {...props} />);
  return props;
};

describe('National maintenance splash', () => {
  it('explains that the national tool is offline for a data refresh', () => {
    renderSplash();

    expect(screen.getByRole('heading', { level: 1 }).textContent)
      .toMatch(/National Demand & Capacity is being refreshed/i);
    expect(screen.getByText(/latest NHS England data\s+release/i)).toBeTruthy();
    expect(screen.getByText('Temporarily offline')).toBeTruthy();
  });

  it('opens the subscribe flow tagged to the splash', async () => {
    const user = userEvent.setup();
    renderSplash();

    await user.click(screen.getByRole('button', { name: /email me when it's back/i }));

    expect(screen.getByTestId('subscribe-modal').textContent).toBe('choose a practice');
  });

  it('routes back to the practice inspector and the local tools', async () => {
    const user = userEvent.setup();
    const { onSelectTool, onGoHome } = renderSplash();

    await user.click(screen.getByRole('button', { name: /Practice Website Inspector/i }));
    expect(onSelectTool).toHaveBeenCalledWith({ dataSource: 'practice-access', mainTab: 'inspector' });

    await user.click(screen.getByRole('button', { name: /Triage Analysis/i }));
    expect(onSelectTool).toHaveBeenCalledWith({ dataSource: 'local', mainTab: 'triage' });

    await user.click(screen.getByRole('button', { name: /GSF Report/i }));
    expect(onSelectTool).toHaveBeenCalledWith({ dataSource: 'local', mainTab: 'gsf' });

    await user.click(screen.getByRole('button', { name: /Back to all tools/i }));
    expect(onGoHome).toHaveBeenCalled();
  });
});

describe('Home hero tile during maintenance', () => {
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

  it('advertises the tool normally when maintenance is off', () => {
    renderHome();

    expect(screen.getByRole('heading', { level: 1, name: 'Demand & Capacity' })).toBeTruthy();
    expect(screen.queryByText('Under maintenance')).toBeNull();
    expect(screen.getByRole('button', { name: 'Open dashboard' })).toBeTruthy();
    expect(screen.getByText(/tailored AI analysis/i)).toBeTruthy();
  });

  it('flags maintenance and still leads to the splash', async () => {
    const user = userEvent.setup();
    const { onSelectTool } = renderHome({ nationalMaintenance: true });

    expect(screen.getByText('Under maintenance')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open dashboard' })).toBeNull();
    expect(screen.queryByText(/tailored AI analysis/i)).toBeNull();
    expect(screen.getByRole('button', { name: /Practice Website Inspector/i })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: /View maintenance details/i }));
    expect(onSelectTool).toHaveBeenCalledWith({ dataSource: 'national', mainTab: 'demand-capacity' });
  });
});
