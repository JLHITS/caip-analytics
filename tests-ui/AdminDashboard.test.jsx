import React from 'react';
import { render, screen, within, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  usage: vi.fn(),
  analyses: vi.fn(),
  practices: vi.fn(),
  lifetime: vi.fn(),
  adminFetch: vi.fn(),
}));
vi.mock('../src/utils/caipAnalysisStorage', () => ({
  listUsageEvents: mocks.usage,
  listAnalysisEvents: mocks.analyses,
  listPracticeUsage: mocks.practices,
  getLifetimeStats: mocks.lifetime,
}));
vi.mock('../src/firebase/adminAuth.js', () => ({ adminFetch: mocks.adminFetch }));
vi.mock('react-chartjs-2', () => ({
  Bar: ({ data, 'aria-label': label }) => (
    <div role="img" aria-label={label} data-chart={JSON.stringify(data)} />
  ),
}));
import AdminDashboard from '../src/components/admin/AdminDashboard';

const chart = () =>
  JSON.parse(
    screen
      .getByRole('img', { name: 'Data look-ups and AI analyses over time' })
      .getAttribute('data-chart'),
  );
const september = (data) =>
  data.datasets.map((series) => series.data[data.labels.indexOf('Sep 2026')]);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-09-28T14:00:00Z'));
  mocks.usage.mockResolvedValue([
    { id: 'old', odsCode: 'A1', createdAt: new Date('2025-11-01T12:00:00Z') },
    { id: 'a', odsCode: 'A1', createdAt: new Date('2026-09-01T12:00:00Z') },
    { id: 'b', odsCode: 'A2', createdAt: new Date('2026-09-10T12:00:00Z') },
    {
      id: 'local',
      eventType: 'local_tool',
      tool: 'gsf',
      action: 'opened',
      createdAt: new Date('2026-09-10T12:00:00Z'),
    },
    {
      id: 'old-local',
      eventType: 'local_tool',
      tool: 'gsf',
      action: 'opened',
      createdAt: new Date('2025-12-10T12:00:00Z'),
    },
  ]);
  mocks.analyses.mockResolvedValue([
    { id: 'analysis', odsCode: 'A1', createdAt: new Date('2026-09-20T12:00:00Z') },
  ]);
  mocks.practices.mockResolvedValue([
    {
      odsCode: 'A1',
      gpName: 'Oak Surgery',
      icbName: 'North ICB',
      pcnName: 'North PCN',
      count: 900,
      lastUsed: new Date('2026-09-28'),
    },
    {
      odsCode: 'A2',
      gpName: 'Pine Surgery',
      icbName: 'South ICB',
      pcnName: 'South PCN',
      count: 600,
      lastUsed: new Date('2026-09-28'),
    },
  ]);
  mocks.lifetime.mockResolvedValue({ totalChecks: 1500, totalAnalyses: 200 });
  mocks.adminFetch.mockResolvedValue({
    ok: true,
    json: async () => ({
      events: [
        {
          eventId: 'older-inspection',
          eventType: 'inspection_started',
          createdAt: '2025-12-01T12:00:00Z',
          visitorId: 'v1',
        },
        {
          eventId: 'newer-inspection',
          eventType: 'inspection_started',
          createdAt: '2026-09-01T12:00:00Z',
          visitorId: 'v2',
        },
      ],
      feedback: [],
      selfVerifications: [],
    }),
  });
});
afterEach(() => vi.useRealTimers());

async function mount() {
  render(<AdminDashboard />);
  await screen.findByRole('heading', { name: 'Activity over time' });
  return userEvent.setup();
}

describe('Admin dashboard reporting', () => {
  it('keeps September stable between default, six months and twelve months, with all twelve labels', async () => {
    const user = await mount();
    expect(september(chart())).toEqual([2, 1]);
    await user.click(screen.getByRole('button', { name: '6 months', exact: true }));
    expect(chart().labels).toHaveLength(6);
    expect(september(chart())).toEqual([2, 1]);
    await user.click(screen.getByRole('button', { name: '12 months', exact: true }));
    expect(chart().labels).toHaveLength(12);
    expect(chart().labels[0]).toBe('Oct 2025');
    expect(september(chart())).toEqual([2, 1]);
    expect(
      within(screen.getByRole('region', { name: 'Lifetime national usage' })).getByText('1,500'),
    ).toBeTruthy();
    expect(mocks.usage).toHaveBeenCalledWith({ strict: true });
  });

  it('applies organisation filters to chart, KPIs and breakdown and resets the PCN when changing ICB', async () => {
    const user = await mount();
    await user.selectOptions(screen.getByLabelText('ICB', { selector: 'select' }), 'North ICB');
    await user.selectOptions(screen.getByLabelText('PCN', { selector: 'select' }), 'North PCN');
    expect(september(chart())).toEqual([1, 1]);
    const table = within(
      screen.getByRole('region', { name: 'Organisation activity breakdown' }),
    ).getByRole('table');
    expect(within(table).queryByText('South ICB')).toBeNull();
    await user.selectOptions(screen.getByLabelText('ICB', { selector: 'select' }), 'South ICB');
    expect(screen.getByLabelText('PCN', { selector: 'select' }).value).toBe('');
    expect(september(chart())).toEqual([1, 0]);
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(september(chart())).toEqual([2, 1]);
  });

  it('rejects reversed custom dates and includes events on the selected end date', async () => {
    const user = await mount();
    await user.click(screen.getByRole('button', { name: 'Custom', exact: true }));
    expect(screen.getByRole('alert').textContent).toContain('Choose a valid start date');
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2026-09-20' } });
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2026-09-10' } });
    expect(screen.getByRole('alert').textContent).toContain('on or after');
    expect(
      screen.queryByRole('img', { name: 'Data look-ups and AI analyses over time' }),
    ).toBeNull();
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2026-09-01' } });
    expect(chart().datasets[0].data.reduce((sum, value) => sum + value, 0)).toBe(2);
    expect(chart().labels).toHaveLength(10);
  });

  it('shares the period with local tools and the Inspector without national organisation filters leaking', async () => {
    const user = await mount();
    await user.selectOptions(screen.getByLabelText('ICB', { selector: 'select' }), 'North ICB');
    await user.click(screen.getByRole('button', { name: '6 months', exact: true }));
    await user.click(screen.getByRole('button', { name: /Local tools/ }));
    const local = screen.getByRole('region', { name: 'Local tool activity' });
    const row = within(local).getByRole('row', { name: /GSF Report/ });
    expect(within(row).getAllByRole('cell')[0].textContent).toBe('1');
    await user.click(screen.getByRole('button', { name: /^Practice Website Inspector/ }));
    await screen.findByText(
      'Uses the dashboard reporting period. National organisation filters do not apply to inspector events.',
    );
    await waitFor(() => expect(mocks.adminFetch).toHaveBeenCalled());
    expect(screen.queryByLabelText('Practice Access analytics timeframe')).toBeNull();
    await waitFor(() =>
      expect(screen.getByText('Started').closest('div.rounded-xl').textContent).toContain('1'),
    );
    await user.click(screen.getByRole('button', { name: 'All time', exact: true }));
    expect(screen.getByText('Started').closest('div.rounded-xl').textContent).toContain('2');
  });

  it('keeps the last successful snapshot on refresh errors instead of showing false zeroes', async () => {
    const user = await mount();
    mocks.usage.mockRejectedValueOnce(new Error('permission-denied'));
    await user.click(screen.getByRole('button', { name: 'Refresh dashboard' }));
    expect((await screen.findByRole('alert')).textContent).toContain('last successful snapshot');
    expect(september(chart())).toEqual([2, 1]);
    expect(screen.getByRole('button', { name: 'Refresh dashboard' }).disabled).toBe(false);
  });

  it('shows an initial loading failure without inventing empty lifetime or activity totals', async () => {
    mocks.analyses.mockRejectedValueOnce(new Error('offline'));
    render(<AdminDashboard />);
    expect((await screen.findByRole('alert')).textContent).toContain('could not be loaded');
    expect(screen.queryByRole('region', { name: 'Lifetime national usage' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Activity over time' })).toBeNull();
  });
});
