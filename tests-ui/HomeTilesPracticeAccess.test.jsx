import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import HomeTiles from '../src/components/ui/HomeTiles.jsx';
import PracticeAccessInspector from '../src/components/practice-access/PracticeAccessInspector.jsx';
import { inspectPracticeWebsite } from '../src/utils/practiceAccessClient.js';

vi.mock('../src/firebase/config', () => ({ trackEvent: vi.fn() }));
vi.mock('../src/utils/localToolAnalytics', () => ({
  LOCAL_TOOL_IDS: { PRACTICE_ACCESS: 'practice_access' },
  trackLocalToolEvent: vi.fn(),
}));
vi.mock('../src/utils/practiceAccessAnalytics', async importOriginal => ({
  ...await importOriginal(),
  trackPracticeAccessEvent: vi.fn(),
}));
vi.mock('../src/utils/practiceAccessClient', async importOriginal => ({
  ...await importOriginal(),
  inspectPracticeWebsite: vi.fn(),
}));

const openInspector = async (user) => {
  const onSelectTool = vi.fn();
  const { rerender } = render(<HomeTiles disclaimerAccepted onSelectTool={onSelectTool} />);
  const card = screen.getByRole('button', { name: /Practice Website Inspector/ });
  expect(card.textContent).toMatch(/50 usability standards/);
  expect(screen.queryByRole('textbox')).toBeNull();
  await user.click(card);
  expect(onSelectTool).toHaveBeenCalledExactlyOnceWith({ dataSource: 'practice-access', mainTab: 'inspector' });
  rerender(<PracticeAccessInspector />);
  expect(inspectPracticeWebsite).not.toHaveBeenCalled();
};

describe('Practice Website Inspector from home', () => {
  it('has a labelled URL field, reassurance and an associated validation error', async () => {
    const user = userEvent.setup();
    await openInspector(user);
    expect(screen.getByRole('heading', { name: 'Practice Website Inspector' })).toBeTruthy();
    expect(screen.getByText(/only checks publicly available website pages/i)).toBeTruthy();

    const input = screen.getByRole('textbox', { name: 'Enter your GP practice website' });
    expect(input.getAttribute('inputmode')).toBe('url');
    await user.click(screen.getByRole('button', { name: 'Inspect website' }));

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toMatch(/enter your GP practice website/i);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toContain(alert.id);
  });

  it('submits a trimmed public URL by keyboard from the dedicated tool', async () => {
    const user = userEvent.setup();
    await openInspector(user);
    inspectPracticeWebsite.mockReturnValueOnce(new Promise(() => {}));
    const input = screen.getByRole('textbox', { name: 'Enter your GP practice website' });

    await user.type(input, '  examplepractice.nhs.uk  ');
    await user.keyboard('{Enter}');

    expect(inspectPracticeWebsite).toHaveBeenCalledOnce();
    expect(inspectPracticeWebsite.mock.calls[0][0].url).toBe('examplepractice.nhs.uk');
  });
});
