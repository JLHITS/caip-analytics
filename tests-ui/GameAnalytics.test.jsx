import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Chart } from 'chart.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ classicPlays: vi.fn(), classicBoard: vi.fn(), plays3d: vi.fn(), board3d: vi.fn() }));
vi.mock('../src/utils/gameLeaderboard', () => ({ listRecentPlays: mocks.classicPlays, listTopScores: mocks.classicBoard }));
vi.mock('../src/games/surgery-runner-3d/ui/plays', () => ({ listRecentPlays: mocks.plays3d }));
vi.mock('../src/games/surgery-runner-3d/ui/leaderboard', () => ({ topScores: mocks.board3d }));
vi.mock('react-chartjs-2', () => ({
  Bar: ({ data, 'aria-label': label }) => <div role="img" aria-label={label} data-chart={JSON.stringify(data)} />,
}));
import GameAnalytics from '../src/components/admin/GameAnalytics';

const at = (day) => new Date(2026, 11, day, 12);
const play = (extra) => ({
  level: '1-1',
  outcome: 'cleared',
  score: 5000,
  seconds: 60,
  cards: 1,
  deaths: 0,
  lostTo: '',
  newVisit: false,
  createdAt: at(21),
  ...extra,
});

beforeEach(() => {
  mocks.plays3d.mockResolvedValue([
    play({ newVisit: true }),
    play({ outcome: 'burnout', deaths: 2, level: '1-1H', lostTo: 'fall,phone', createdAt: at(22) }),
  ]);
  mocks.board3d.mockResolvedValue([{ id: 'a', name: 'ADA', score: 42000, levels: 6 }]);
  mocks.classicPlays.mockResolvedValue([{ score: 12, days: 0, hitBy: 'Fax', createdAt: at(22) }]);
  mocks.classicBoard.mockResolvedValue([{ id: 'b', name: 'BOB', score: 99, days: 1 }]);
});

describe('Game analytics', () => {
  it('shows Surgery Runner 3D first and charts both games together', async () => {
    render(<GameAnalytics />);
    const table = within(await screen.findByRole('region', { name: 'Level by level figures' }));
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
    expect(screen.queryByText('ADA')).toBeNull();
  });

  it('keeps one game on show when the other cannot be read, and recovers on refresh', async () => {
    const user = userEvent.setup();
    mocks.plays3d.mockRejectedValueOnce(new Error('permission-denied'));
    render(<GameAnalytics />);
    expect((await screen.findByRole('alert')).textContent).toContain('firebase deploy --only firestore:rules');
    await user.click(screen.getByRole('button', { name: 'Surgery Runner Classic' }));
    expect(screen.getByText('BOB')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });
});
