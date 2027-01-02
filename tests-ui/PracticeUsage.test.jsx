import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ callPrivateApi: vi.fn(), downloadText: vi.fn() }));
vi.mock('../src/utils/account', () => ({ callPrivateApi: mocks.callPrivateApi }));
vi.mock('../src/components/admin/portal/format', async (original) => ({ ...await original(), downloadText: mocks.downloadText }));
import PracticeUsage from '../src/components/admin/sections/PracticeUsage';

const PRACTICES = [
  { odsCode: 'A12345', practiceName: 'Oak Surgery', pcnName: 'North PCN', icbName: 'North ICB', lastUsedAt: '2026-09-28T10:05:00Z' },
  { odsCode: 'B12345', practiceName: null, pcnName: null, icbName: null, lastUsedAt: null },
];
const names = () => screen.getAllByRole('rowheader').map((cell) => cell.textContent);

beforeEach(() => {
  mocks.downloadText.mockReset();
  mocks.callPrivateApi.mockReset().mockResolvedValue({ practices: PRACTICES });
});

describe('Practice usage', () => {
  it('lists every practice, and finds one by name, code, PCN or ICB', async () => {
    const user = userEvent.setup();
    render(<PracticeUsage />);
    expect(await screen.findByText('2 practices recorded')).toBeTruthy();
    const row = within(screen.getByRole('row', { name: /Oak Surgery/ }));
    expect(row.getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['A12345', 'North PCN', 'North ICB', '28 Sept 2026, 11:05']);
    expect(names()).toEqual(['Oak Surgery', 'Unknown']);

    const search = screen.getByRole('searchbox', { name: 'Find a practice' });
    for (const [text, found] of [['OAK', ['Oak Surgery']], ['b12', ['Unknown']], ['north icb', ['Oak Surgery']]]) {
      await user.clear(search);
      await user.type(search, text);
      expect(names()).toEqual(found);
    }
    expect(screen.getByText('1 of 2 practices')).toBeTruthy();
    await user.type(search, 'zzz');
    expect(screen.getByText('No practice matches.')).toBeTruthy();
  });

  it('exports them all in the same layout as ever, whatever is searched for', async () => {
    const user = userEvent.setup();
    render(<PracticeUsage />);
    await user.type(await screen.findByRole('searchbox'), 'oak');
    await user.click(screen.getByRole('button', { name: 'Export all as .txt' }));
    expect(mocks.downloadText).toHaveBeenCalledWith('caip-practice-usage.txt', [
      'Practice Name\tODS Code\tPCN\tICB\tLast Used',
      'Oak Surgery\tA12345\tNorth PCN\tNorth ICB\t28 Sept 2026, 11:05',
      'Unknown\tB12345\t\t\t–',
    ].join('\n'));
  });

  it('draws the 200 most recent until all are asked for', async () => {
    const user = userEvent.setup();
    mocks.callPrivateApi.mockResolvedValue({
      practices: Array.from({ length: 205 }, (_, index) => ({ ...PRACTICES[0], odsCode: `A${10000 + index}` })),
    });
    render(<PracticeUsage />);
    expect(await screen.findAllByRole('rowheader')).toHaveLength(200);
    await user.click(screen.getByRole('button', { name: 'Show all 205' }));
    expect(screen.getAllByRole('rowheader')).toHaveLength(205);
  });
});
