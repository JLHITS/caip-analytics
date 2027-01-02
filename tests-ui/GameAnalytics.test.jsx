import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Chart } from 'chart.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { summarisePlays } from '../src/games/surgery-runner-3d/playStats';

const callPrivateApi = vi.hoisted(() => vi.fn());
vi.mock('../src/utils/account', () => ({ callPrivateApi }));
vi.mock('react-chartjs-2', () => ({
  Bar: ({ data, 'aria-label': label }) => <div role="img" aria-label={label} data-chart={JSON.stringify(data)} />,
}));
import GameAnalytics from '../src/components/admin/GameAnalytics';

const play = (extra) => ({ level: '1-1', outcome: 'cleared', score: 5000, seconds: 60, deaths: 0, lostTo: '', newVisit: false, ...extra });

const figures = {
  daily: [{ day: '2026-12-21', '3d': 1, classic: 0 }, { day: '2026-12-22', '3d': 1, classic: 1 }],
  '3d': {
    ...summarisePlays([play({ newVisit: true }), play({ outcome: 'burnout', deaths: 2, level: '1-1H', lostTo: 'fall,phone' })]),
    limit: 2000,
    board: [{ id: 'a', name: 'ADA', score: 42000, levels: 6 }],
  },
  classic: {
    plays: 1000, bestScore: 99, averageScore: 12, averagePatients: 14, powerHours: 3, comboRuns: 2, limit: 1000,
    causes: [{ name: 'FAX', count: 1 }],
    board: [{ id: 'b', name: 'BOB', score: 99, days: 1 }],
  },
};

beforeEach(() => callPrivateApi.mockReset().mockResolvedValue(figures));

describe('Game analytics', () => {
  it('shows Surgery Runner 3D first and charts both games together', async () => {
    render(<GameAnalytics />);
    const table = within(await screen.findByRole('region', { name: 'Level by level figures' }));
    expect(callPrivateApi).toHaveBeenCalledWith('/api/admin/games');
    expect(screen.getByRole('button', { name: 'Surgery Runner 3D' }).getAttribute('aria-pressed')).toBe('true');
    const row = within(table.getByRole('row', { name: /Morning Surgery/ }));
    expect(row.getAllByRole('cell').map((c) => c.textContent)).toEqual(['2', '50%', '1.0']);
    expect(row.getByRole('rowheader').textContent).toContain('1 hard');
    expect(screen.getByText('1 in hard mode')).toBeTruthy();
    expect(screen.getByText('ADA')).toBeTruthy();
    expect(screen.getByText('a long drop')).toBeTruthy();

    const chart = JSON.parse(screen.getByRole('img', { name: 'Plays per day for each game' }).getAttribute('data-chart'));
    expect(chart.labels).toEqual(['12-21', '12-22']);
    expect(chart.datasets.map((d) => [d.label, d.data])).toEqual([
      ['Surgery Runner 3D', [1, 1]],
      ['Surgery Runner Classic', [0, 1]],
    ]);
  });

  // /admin loads without the main app, which is where the other charts are set up.
  it('sets up the chart parts it needs', () => {
    expect(Chart.registry.getScale('category')).toBeTruthy();
    expect(Chart.registry.getScale('linear')).toBeTruthy();
    expect(Chart.registry.getElement('bar')).toBeTruthy();
    expect(Chart.registry.getPlugin('legend')).toBeTruthy();
  });

  it('still has the classic figures', async () => {
    const user = userEvent.setup();
    render(<GameAnalytics />);
    await user.click(await screen.findByRole('button', { name: 'Surgery Runner Classic' }));
    expect(screen.getByText('BOB')).toBeTruthy();
    expect(screen.getByText('FAX')).toBeTruthy();
    expect(screen.getByText('recent 1,000')).toBeTruthy();
    expect(screen.queryByText('ADA')).toBeNull();
  });

  it('keeps the figures on show when a refresh fails, and recovers', async () => {
    const user = userEvent.setup();
    callPrivateApi.mockRejectedValueOnce(new Error('The figures could not be loaded.'));
    render(<GameAnalytics />);
    expect((await screen.findByRole('alert')).textContent).toContain('The figures could not be loaded.');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('ADA')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();

    callPrivateApi.mockRejectedValueOnce(new Error('The figures could not be loaded.'));
    await user.click(screen.getByRole('button', { name: 'Refresh' }));
    await screen.findByRole('alert');
    expect(screen.getByText('ADA')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });
});
