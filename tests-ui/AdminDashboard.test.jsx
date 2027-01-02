import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ callPrivateApi: vi.fn() }));
vi.mock('../src/utils/account', () => mocks);
vi.mock('react-chartjs-2', () => ({
  Bar: ({ data, 'aria-label': label }) => (
    <div role="img" aria-label={label} data-chart={JSON.stringify(data)} />
  ),
}));
import AdminDashboard from '../src/components/admin/AdminDashboard';

const OAK = { key: 'A1', odsCode: 'A1', practice: 'Oak Surgery', icb: 'North ICB', pcn: 'North PCN' };
const PINE = { key: 'A2', odsCode: 'A2', practice: 'Pine Surgery', icb: 'South ICB', pcn: 'South PCN' };
const EVENTS = [
  { ...OAK, day: '2025-11-01', checks: 1, analyses: 0 },
  { ...OAK, day: '2026-09-01', checks: 1, analyses: 0 },
  { ...PINE, day: '2026-09-10', checks: 1, analyses: 0 },
  { ...OAK, day: '2026-09-20', checks: 0, analyses: 1 },
];
const TOOL_DAYS = ['2025-12-10', '2026-09-10'];
const INSPECTION_DAYS = ['2025-12-01', '2026-09-01'];
const sum = (rows, name) => rows.reduce((total, row) => total + row[name], 0);

/** Answers as api/admin/usage.js and api/practice-access-events.js do, from the few events above. */
function serve(address) {
  const { pathname, searchParams } = new URL(address, 'http://localhost');
  const query = Object.fromEntries(searchParams);
  const inPeriod = (day) => (!query.from || day >= query.from) && day <= query.to;
  if (pathname === '/api/practice-access-events') {
    const lists = ['events', 'sections', 'scrolls', 'exports', 'stops', 'outcomes', 'sources'];
    return {
      totals: { started: INSPECTION_DAYS.filter(inPeriod).length },
      breakdowns: Object.fromEntries(lists.map((list) => [list, []])),
      practices: [], feedback: [], selfVerifications: [], events: [],
    };
  }
  if (query.show === 'overview') {
    return {
      lifetime: { checks: 1500, analyses: 200, practices: 2 },
      firstDays: { check: '2025-11-01', analysis: '2026-09-20', tool: '2025-12-10' },
      networks: [{ icb: 'South ICB', pcns: ['South PCN'] }, { icb: null, pcns: [] }, { icb: 'North ICB', pcns: ['North PCN'] }],
      alerts: [{ key: 'health:storage', level: 'warning', message: 'Storage: 800 MB of 1 GB used.', since: '2026-09-19T09:00:00.000Z' }],
      loadedAt: new Date().toISOString(),
    };
  }
  if (query.show === 'tools') {
    const count = TOOL_DAYS.filter(inPeriod).length;
    return { actions: count ? [{ tool: 'gsf', action: 'opened', surface: 'main', count, lastDay: '2026-09-10' }] : [] };
  }
  const matching = EVENTS.filter((event) => (!query.icb || event.icb === query.icb) && (!query.pcn || event.pcn === query.pcn)
    && `${event.practice} ${event.odsCode}`.toLowerCase().includes(query.practice.toLowerCase()));
  const byOrganisation = (rows) => [...Map.groupBy(rows, (event) => event[query.dimension])].map(([name, group]) => ({
    name, checks: sum(group, 'checks'), analyses: sum(group, 'analyses'), lastDay: group.at(-1).day,
    ...(query.dimension === 'practice' && { key: group[0].key, odsCode: group[0].odsCode }),
  }));
  if (query.show === 'lifetime') return { organisations: byOrganisation(matching).map((row) => ({ ...row, checks: row.checks + 900 })) };
  const rows = matching.filter((event) => inPeriod(event.day));
  return {
    totals: { checks: sum(rows, 'checks'), analyses: sum(rows, 'analyses'), practices: 2, pcns: 2, icbs: 2 },
    days: rows,
    organisations: byOrganisation(rows),
  };
}

const asked = (show) => mocks.callPrivateApi.mock.calls.map(([address]) => address).filter((address) => address.includes(`show=${show}`));
const activityChart = () => screen.queryByRole('img', { name: 'Data look-ups and AI analyses over time' });
const chart = () => JSON.parse(activityChart().getAttribute('data-chart'));
const september = (data = chart()) => data.datasets.map((series) => series.data[data.labels.indexOf('Sep 2026')]);
const select = (name) => screen.getByLabelText(name, { selector: 'select' });
const press = (user, name) => user.click(screen.getByRole('button', { name, exact: true }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-09-28T14:00:00Z'));
  mocks.callPrivateApi.mockReset().mockImplementation(async (address) => serve(address));
});
afterEach(() => vi.useRealTimers());

async function mount(go) {
  render(<AdminDashboard go={go} />);
  // Drawing the page for the first time can take over a second.
  await screen.findByRole('heading', { name: 'Activity over time' }, { timeout: 10_000 });
  return userEvent.setup();
}

describe('Admin dashboard reporting', () => {
  it('puts what needs attention first, with a way to deal with it', async () => {
    const go = vi.fn();
    const user = await mount(go);
    expect(screen.getByText('Storage: 800 MB of 1 GB used.')).toBeTruthy();
    await press(user, 'Open database health');
    expect(go).toHaveBeenCalledWith('database');
  });

  it('keeps September stable between default, six months and twelve months, with all twelve labels', async () => {
    const user = await mount();
    expect(september()).toEqual([2, 1]);
    expect(asked('activity')).toEqual(['/api/admin/usage?show=activity&dimension=icb&icb=&pcn=&practice=&to=2026-09-28']);
    await press(user, '6 months');
    await waitFor(() => expect(chart().labels).toHaveLength(6));
    expect(september()).toEqual([2, 1]);
    await press(user, '12 months');
    await waitFor(() => expect(chart().labels).toHaveLength(12));
    expect(chart().labels[0]).toBe('Oct 2025');
    expect(september()).toEqual([2, 1]);
    const lifetime = within(screen.getByRole('region', { name: 'Lifetime national usage' }));
    expect(lifetime.getByText('1,500')).toBeTruthy();
    expect(lifetime.getByText('ICBs reached').closest('.admin-stat').textContent).toContain('2');
  });

  it('applies organisation filters to chart, KPIs and breakdown and resets the PCN when changing ICB', async () => {
    const user = await mount();
    await user.selectOptions(select('ICB'), 'North ICB');
    expect([...select('PCN').options].map((option) => option.textContent)).toEqual(['All PCNs', 'North PCN']);
    await user.selectOptions(select('PCN'), 'North PCN');
    await waitFor(() => expect(september()).toEqual([1, 1]));
    const table = () => within(screen.getByRole('region', { name: 'Organisation activity breakdown' }));
    expect(table().queryByText('South ICB')).toBeNull();
    await user.selectOptions(select('ICB'), 'South ICB');
    expect(select('PCN').value).toBe('');
    await waitFor(() => expect(september()).toEqual([1, 0]));
    await press(user, 'Clear filters');
    await waitFor(() => expect(september()).toEqual([2, 1]));
    expect(table().getByText('South ICB')).toBeTruthy();
  });

  it('searches for a practice once the typing pauses, and keeps the filters while another view is open', async () => {
    const user = await mount();
    await user.type(screen.getByRole('searchbox', { name: 'Practice' }), ' oak ');
    await press(user, 'Practice');
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Organisation activity breakdown' })).getAllByRole('row')).toHaveLength(2));
    expect(screen.getByRole('rowheader', { name: /^Oak Surgery/ })).toBeTruthy();
    expect(asked('activity').some((address) => /practice=oa?&/.test(address))).toBe(false);

    await user.click(screen.getByRole('button', { name: /Local tools/ }));
    await user.click(screen.getByRole('button', { name: /^National usage/ }));
    await waitFor(() => expect(september()).toEqual([1, 1]));
    expect(screen.getByRole('searchbox', { name: 'Practice' }).value).toBe(' oak ');
  });

  it('groups the chart without asking the server again', async () => {
    const user = await mount();
    await user.selectOptions(select('Group by'), 'week');
    expect(chart().labels[0]).toBe('27 Oct 2025');
    expect(sum(chart().datasets[0].data.map((value) => ({ value: value || 0 })), 'value')).toBe(3);
    expect(asked('activity')).toHaveLength(1);
  });

  it('rejects reversed custom dates and includes events on the selected end date', async () => {
    const user = await mount();
    await press(user, 'Custom');
    expect(screen.getByRole('alert').textContent).toContain('Choose a valid start date');
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2026-09-20' } });
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2026-09-10' } });
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('on or after'));
    expect(activityChart()).toBeNull();
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2026-09-01' } });
    await waitFor(() => expect(activityChart()).toBeTruthy());
    expect(chart().datasets[0].data.reduce((total, value) => total + value, 0)).toBe(2);
    expect(chart().labels).toHaveLength(10);
  });

  it('shares the period with local tools and the Inspector without national organisation filters leaking', async () => {
    const user = await mount();
    await user.selectOptions(select('ICB'), 'North ICB');
    await press(user, '6 months');
    await user.click(screen.getByRole('button', { name: /Local tools/ }));
    const local = await screen.findByRole('region', { name: 'Local tool activity' });
    const row = within(local).getByRole('row', { name: /GSF Report/ });
    expect(within(row).getAllByRole('cell')[0].textContent).toBe('1');
    expect(asked('tools')).toEqual(['/api/admin/usage?show=tools&from=2026-04-01&to=2026-09-28']);
    await user.click(screen.getByRole('button', { name: /^Practice Website Inspector/ }));
    await screen.findByText(
      'Uses the dashboard reporting period. National organisation filters do not apply to inspector events.',
    );
    const started = () => screen.getByText('Started').closest('.admin-stat').textContent;
    await waitFor(() => expect(started()).toBe('Started1inspections'));
    await press(user, 'All time');
    await waitFor(() => expect(started()).toBe('Started2inspections'));
    expect(mocks.callPrivateApi.mock.calls.map(([address]) => address).filter((address) => address.includes('practice-access')))
      .toEqual(['/api/practice-access-events?from=2026-04-01&to=2026-09-28', '/api/practice-access-events?to=2026-09-28']);
  });

  it('loads the lifetime look-ups when they are opened, with the filters but not the period', async () => {
    const user = await mount();
    await press(user, '7 days');
    expect(asked('lifetime')).toEqual([]);
    const details = screen.getByText('Lifetime look-ups by ICB').closest('details');
    details.open = true;
    fireEvent(details, new Event('toggle'));
    const table = await screen.findByRole('region', { name: 'Lifetime look-ups by organisation' });
    expect(within(table).getByRole('row', { name: /North ICB/ }).textContent).toContain('902');
    await user.selectOptions(select('ICB'), 'South ICB');
    await waitFor(() => expect(within(table).queryByRole('row', { name: /North ICB/ })).toBeNull());
    expect(asked('lifetime').at(-1)).toBe('/api/admin/usage?show=lifetime&dimension=icb&icb=South+ICB&pcn=&practice=');
  });

  it('exports every organisation, with the period and filters they are for', async () => {
    const files = [];
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (blob) => { files.push(blob); return 'blob:'; }, revokeObjectURL: () => {} }));
    const user = await mount();
    await user.selectOptions(select('ICB'), 'North ICB');
    await press(user, 'Practice');
    await screen.findByRole('rowheader', { name: /^Oak Surgery/ });
    await waitFor(() => expect(screen.queryByText('Pine Surgery')).toBeNull());
    const names = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() { names.push(this.download); });
    await press(user, 'Export breakdown');
    expect(names).toEqual(['caip-usage-practice-all.txt']);
    const text = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.readAsText(files[0]);
    });
    expect(text.split('\n')).toEqual([
      'Recorded national activity\tAll recorded history · through 28 Sept 2026',
      'ICB filter\tNorth ICB',
      'PCN filter\tAll',
      'Practice filter\tAll',
      'Practice\tODS code\tData look-ups\tAI analyses\tTotal\tLast active (UK)',
      'Oak Surgery\tA1\t2\t1\t3\t20 Sept 2026',
    ]);
  });

  it('keeps the last successful snapshot on refresh errors instead of showing false zeroes', async () => {
    const user = await mount();
    mocks.callPrivateApi.mockRejectedValueOnce(new Error('The figures could not be loaded.'));
    await press(user, 'Refresh dashboard');
    expect((await screen.findByRole('alert')).textContent).toContain('last successful snapshot');
    expect(september()).toEqual([2, 1]);
    expect(screen.getByRole('button', { name: 'Refresh dashboard' }).disabled).toBe(false);
  });

  it('never passes off one period’s figures as another’s when they cannot be loaded', async () => {
    const user = await mount();
    mocks.callPrivateApi.mockRejectedValueOnce(new Error('The figures could not be loaded.'));
    await press(user, '7 days');
    expect((await screen.findByRole('alert')).textContent).toContain('The figures could not be loaded.');
    expect(activityChart()).toBeNull();
    await press(user, 'Try again');
    await waitFor(() => expect(chart().labels).toHaveLength(7));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows an initial loading failure without inventing empty lifetime or activity totals', async () => {
    mocks.callPrivateApi.mockRejectedValueOnce(new Error('We couldn’t reach CAIP. Check your connection and try again.'));
    render(<AdminDashboard />);
    expect((await screen.findByRole('alert')).textContent).toContain('couldn’t be loaded');
    expect(screen.queryByRole('region', { name: 'Lifetime national usage' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Activity over time' })).toBeNull();
  });
});
