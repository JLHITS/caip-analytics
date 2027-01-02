import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import DatabaseHealth from '../src/components/admin/sections/DatabaseHealth';

const GB = 1024 ** 3;
const storage = { id: 'storage', name: 'Storage', status: 'ok', summary: '388 MB of 1 GB used.', used: 0.38 * GB, limit: GB, reading: '388 MB of 1 GB' };
const compute = {
  id: 'compute', name: 'Compute hours', status: 'warning', summary: '80 hours of 100 hours used this month.', advice: 'Move to the Launch plan.',
  used: 80, limit: 100, reading: '80 hours of 100 hours',
};
const unknownCompute = { id: 'compute', name: 'Compute hours', status: 'unknown', summary: 'Only Neon knows this.' };
const stateOf = (details = {}) => ({
  latest: { at: '2027-01-02T08:00:00.000Z', trigger: 'scheduled', status: 'ok', results: [storage, unknownCompute] },
  alerts: [], past: [], tables: [{ name: 'national.files', about: 'Compressed dashboard files.', rows: 305, bytes: 113 * 1024 ** 2 }],
  emailed: ['owner@nhs.net'], neonPlan: 'free', hasNeonKey: false, ...details,
});

function server(states) {
  const requests = [];
  let current = 0;
  vi.stubGlobal('fetch', vi.fn(async (path, { method = 'GET', body } = {}) => {
    if (method !== 'GET') {
      requests.push({ path, ...JSON.parse(body) });
      if (path === '/api/admin/database') current = Math.min(current + 1, states.length - 1);
      if (path === '/api/admin/settings') return Response.json({ settings: {} });
    }
    return Response.json(states[current]);
  }));
  return requests;
}
const rows = (name) => within(screen.getByRole('region', { name })).getAllByRole('row').slice(1);

afterEach(() => vi.unstubAllGlobals());

describe('Database health', () => {
  it('says how full the plan is, and how to watch the rest of it', async () => {
    const requests = server([stateOf()]);
    const go = vi.fn();
    const user = userEvent.setup();
    render(<DatabaseHealth go={go} />);
    await screen.findByText('Some results are unavailable.');
    expect(screen.getByText('CAIP could not check Compute hours.')).toBeTruthy();
    expect(screen.queryByText('Everything is fine.')).toBeNull();
    expect(screen.getByRole('meter', { name: 'Storage' }).getAttribute('aria-valuenow')).toBe('38');
    expect(screen.queryByRole('meter', { name: 'Compute hours' })).toBeNull();
    screen.getByText('NEON_API_KEY');
    screen.getByText('Nothing has needed attention in the last three months.');
    expect(rows('Largest tables')[0].textContent).toBe('national.filesCompressed dashboard files.305113 MB');

    await user.selectOptions(screen.getByLabelText('Which Neon plan CAIP is on'), 'launch');
    await screen.findByText(/The plan has been changed/);
    expect(requests).toEqual([{ path: '/api/admin/settings', name: 'neonPlan', value: 'launch' }, { path: '/api/admin/database' }]);
    await user.click(screen.getByRole('button', { name: 'Change who is emailed' }));
    expect(go).toHaveBeenCalledWith('people');
  });

  it('gives the all-clear when every check has passed', async () => {
    server([stateOf({ hasNeonKey: true, latest: { at: '2027-01-02T08:00:00.000Z', trigger: 'scheduled', status: 'ok', results: [storage] } })]);
    render(<DatabaseHealth go={() => {}} />);
    await screen.findByText('Everything is fine.');
  });

  it('checks again when asked, and puts what needs attention first', async () => {
    server([stateOf({ latest: null, hasNeonKey: true }), stateOf({
      hasNeonKey: true,
      latest: { at: '2027-01-02T09:00:00.000Z', trigger: 'owner@nhs.net', status: 'warning', results: [storage, compute] },
      alerts: [{ key: 'health:compute', level: 'warning', message: 'Compute hours: 80 hours of 100 hours used this month.', since: '2027-01-02T09:00:00.000Z' }],
      past: [{ key: 'health:jobs', level: 'critical', message: 'Scheduled jobs', since: '2027-01-01T09:00:00.000Z', until: '2027-01-01T10:00:00.000Z' }],
    })]);
    const user = userEvent.setup();
    render(<DatabaseHealth go={() => {}} />);
    await screen.findByText('The database has not been checked yet.');
    await user.click(screen.getByRole('button', { name: 'Check now' }));
    await screen.findByText('One thing needs attention.');
    screen.getByText('Checked 2 Jan 2027, 09:00 by owner@nhs.net.');
    expect(rows('Checks')[0].textContent).toBe('Compute hoursLook into this80 hours of 100 hours used this month.Move to the Launch plan.');
    expect(rows('Alerts').map((row) => row.textContent)).toEqual([
      expect.stringContaining('Still going on'), expect.stringContaining('1 Jan 2027, 10:00'),
    ]);
    expect(screen.queryByText('NEON_API_KEY')).toBeNull();
  });

  it('offers to try again when the database does not answer', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'The database did not answer.' }, { status: 503 })));
    render(<DatabaseHealth go={() => {}} />);
    expect((await screen.findByRole('alert')).textContent).toContain('The database did not answer.');
  });
});
