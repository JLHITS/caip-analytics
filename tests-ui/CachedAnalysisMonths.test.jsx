import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import CachedAnalysisMonths from '../src/components/admin/CachedAnalysisMonths.jsx';

const mocks = vi.hoisted(() => ({ adminFetch: vi.fn() }));
vi.mock('../src/firebase/adminAuth.js', () => ({ adminFetch: mocks.adminFetch }));

const reply = (data, ok = true) => Promise.resolve({ ok, status: ok ? 200 : 400, json: async () => data });

const SUMMARY = {
  latestDataMonth: 'October 2026',
  total: 7,
  months: [
    { month: 'October 2026', count: 4, scheduled: 0, archived: 0, firstGeneratedAt: Date.UTC(2026, 11, 2), lastGeneratedAt: Date.UTC(2026, 11, 3) },
    { month: 'September 2026', count: 3, scheduled: 0, archived: 0, firstGeneratedAt: Date.UTC(2026, 10, 4), lastGeneratedAt: Date.UTC(2026, 10, 20) },
  ],
  comparison: { month: 'September 2026', archived: 0 },
};

describe('CachedAnalysisMonths', () => {
  beforeEach(() => mocks.adminFetch.mockReset());

  it('lists the months and suggests archiving last month to switch on comparisons', async () => {
    mocks.adminFetch.mockReturnValue(reply(SUMMARY));
    render(<CachedAnalysisMonths />);

    const rows = await screen.findAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(within(rows[1]).getByText('October 2026')).toBeDefined();
    expect(within(rows[1]).getByText('Live data')).toBeDefined();
    expect(within(rows[2]).getByText('September 2026')).toBeDefined();
    expect(screen.getByText(/none of September 2026 is archived yet/)).toBeDefined();
    expect(mocks.adminFetch).toHaveBeenCalledWith('/api/caip-admin?view=cached-months', undefined);
  });

  it('archives one month only after a second click, then reloads the page’s list', async () => {
    const user = userEvent.setup();
    const onChanged = vi.fn();
    mocks.adminFetch.mockImplementation((url, options) => (options?.method === 'POST'
      ? reply({ result: { month: 'September 2026', archived: 3, cleared: 3 } })
      : reply(SUMMARY)));
    render(<CachedAnalysisMonths onChanged={onChanged} />);

    const september = (await screen.findAllByRole('row'))[2];
    await user.click(within(september).getByRole('button', { name: 'Archive' }));
    expect(mocks.adminFetch.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(0);

    await user.click(within(september).getByRole('button', { name: 'Confirm: archive 3' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/Archived 3 September 2026 analyses/));
    const post = mocks.adminFetch.mock.calls.find(([, options]) => options?.method === 'POST');
    expect(JSON.parse(post[1].body)).toEqual({ action: 'archive-month', month: 'September 2026' });
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('deletes a month and shows the server’s error when it fails', async () => {
    const user = userEvent.setup();
    mocks.adminFetch.mockImplementation((url, options) => (options?.method === 'POST'
      ? reply({ error: 'month must look like "September 2026".' }, false)
      : reply(SUMMARY)));
    render(<CachedAnalysisMonths />);

    const october = (await screen.findAllByRole('row'))[1];
    await user.click(within(october).getByRole('button', { name: 'Delete' }));
    expect(within(october).getByText(/These practices will need a new October 2026 analysis/)).toBeDefined();
    await user.click(within(october).getByRole('button', { name: 'Confirm: delete 4' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/month must look like/));
  });
});
