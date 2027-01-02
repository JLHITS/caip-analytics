import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ActivityLog from '../src/components/admin/sections/ActivityLog';
import People from '../src/components/admin/sections/People';
import SurgeryScreen from '../src/components/admin/sections/SurgeryScreen';
import SystmOneTools from '../src/components/admin/sections/SystmOneTools';
import { ORGANISATIONS } from './accountServer';

vi.mock('../src/components/admin/SystmOneTemplateCreator', () => ({
  default: ({ isOpen, onClose }) => <div hidden={!isOpen}><label>Describe a template <input /></label><button onClick={onClose}>Close</button></div>,
}));

const person = (id, details = {}) => ({
  id, email: `${id}@nhs.net`, name: '', organisation: null, isAdmin: false, isOwner: false,
  registeredAt: null, lastSignedInAt: '2027-01-02T09:00:00.000Z', blockedAt: null, ...details,
});
const OWNER = person('the.owner', { name: 'The Owner', isAdmin: true, isOwner: true });
const ADMIN = person('an.admin', { isAdmin: true });
const SAM = person('sam.jones', {
  name: 'Sam Jones', registeredAt: '2027-01-02T09:00:00.000Z', organisation: { type: 'pcn', code: 'U22222', name: 'RIVERSIDE PCN' },
});
const totals = { people: 3, registered: 2, admins: 2, recent: 3 };

/** `answers[path]` is what a GET returns. A POST is recorded, and may change them. */
function server(answers, onPost = () => ({ done: true })) {
  const requests = [];
  vi.stubGlobal('fetch', vi.fn(async (address, { method = 'GET', body } = {}) => {
    const { pathname, search } = new URL(address, 'http://localhost');
    if (method === 'GET') requests.push(`${pathname}${search}`);
    else {
      requests.push(JSON.parse(body));
      return Response.json(onPost(JSON.parse(body)));
    }
    return Response.json(typeof answers[pathname] === 'function' ? answers[pathname](search) : answers[pathname]);
  }));
  return requests;
}
const rows = (name) => within(screen.getByRole('region', { name })).getAllByRole('row').slice(1);
const rowOf = (name) => within(screen.getByRole('rowheader', { name }).closest('tr'));

afterEach(() => vi.unstubAllGlobals());

describe('People', () => {
  const path = '/api/admin/people';

  it('lets the owner give admin access to an address', async () => {
    const requests = server({ [path]: { accounts: [OWNER, ADMIN, SAM], more: false, totals } });
    const user = userEvent.setup();
    render(<People admin={OWNER} />);
    await screen.findByRole('rowheader', { name: /Sam Jones/ });
    expect(rows('People')).toHaveLength(3);
    expect(rowOf(/Sam Jones/).getByText('RIVERSIDE PCN')).toBeTruthy();
    expect(rowOf(/Sam Jones/).getByText('PCN U22222')).toBeTruthy();
    expect(rowOf(/The Owner/).queryByRole('button')).toBeNull();

    await user.type(screen.getByLabelText('NHS.net email address'), 'New.Admin@nhs.net');
    await user.click(screen.getByRole('button', { name: 'Give admin access' }));
    await screen.findByText('new.admin@nhs.net can now sign in at caip.app/admin.');
    expect(requests).toContainEqual({ action: 'give-admin', email: 'new.admin@nhs.net' });
  });

  it('asks before it changes what someone can do', async () => {
    let accounts = [OWNER, ADMIN, SAM];
    const requests = server({ [path]: () => ({ accounts, more: false, totals }) }, () => {
      accounts = [OWNER, ADMIN, { ...SAM, blockedAt: '2027-01-02T10:00:00.000Z' }];
      return { done: true };
    });
    const user = userEvent.setup();
    render(<People admin={OWNER} />);
    await user.click(await screen.findByRole('button', { name: 'Block: sam.jones@nhs.net' }));
    expect(requests.filter((request) => request.action)).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Block and sign out?' }));
    await screen.findByText('sam.jones@nhs.net has been signed out and cannot sign in.');
    expect(requests).toContainEqual({ action: 'block', id: 'sam.jones' });
    expect(rowOf(/Sam Jones/).getByText('Blocked')).toBeTruthy();
    expect(rowOf(/Sam Jones/).getByRole('button', { name: 'Unblock: sam.jones@nhs.net' })).toBeTruthy();
    expect(rowOf(/Sam Jones/).queryByRole('button', { name: /Make admin/ })).toBeNull();
  });

  it('leaves administrators to the owner, and searches on the server', async () => {
    const requests = server({ [path]: (search) => ({ accounts: search.includes('sam') ? [SAM] : [OWNER, ADMIN, SAM], more: !search.includes('sam'), totals }) });
    const user = userEvent.setup();
    render(<People admin={ADMIN} />);
    await screen.findByText('The first 3 are shown. Search to find others.');
    expect(screen.queryByRole('button', { name: 'Give admin access' })).toBeNull();
    expect(rowOf(/^an.admin/).queryByRole('button')).toBeNull();
    expect(rowOf(/Sam Jones/).getAllByRole('button').map((button) => button.textContent)).toEqual(['Block', 'Delete']);

    await user.type(screen.getByRole('searchbox', { name: 'Find someone' }), 'sam ');
    await waitFor(() => expect(rows('People')).toHaveLength(1));
    expect(requests.at(-1)).toBe('/api/admin/people?search=sam');
  });
});

describe('Activity log', () => {
  const action = (id, details) => ({ id, at: '2027-01-02T09:00:00.000Z', by: 'the.owner@nhs.net', action: 'Gave admin access', target: 'sam.jones@nhs.net', detail: {}, ...details });

  it('says who did what, and goes further back when asked', async () => {
    const requests = server({
      '/api/admin/activity': (search) => (search
        ? { actions: [action(1, { action: 'The oldest change' })], more: false }
        : { actions: [action(3, { by: 'system', action: 'Published national data', target: 'November 2026', detail: { fileName: 'a.xlsx', months: ['2026-11', '2026-12'] } }), action(2)], more: true }),
    });
    const user = userEvent.setup();
    render(<ActivityLog />);
    await waitFor(() => expect(rows('Activity')).toHaveLength(2));
    expect(rows('Activity')[0].textContent).toBe('2 Jan 2027, 09:00CAIP, automaticallyPublished national dataNovember 2026file name: a.xlsx · months: 2026-11, 2026-12');
    await user.click(screen.getByRole('button', { name: 'Show older changes' }));
    await screen.findByText('The oldest change');
    expect(requests.at(-1)).toBe('/api/admin/activity?before=2');
    expect(screen.queryByRole('button', { name: 'Show older changes' })).toBeNull();
  });
});

describe('SurgeryScreen', () => {
  it('adds a practice or PCN, and removes one after asking', async () => {
    let chosen = [
      { code: 'U22222', isPcn: true, name: 'Riverside PCN', practices: 4, latestMonth: '2026-10' },
      { code: 'C99999', isPcn: false, name: null, practices: 0, latestMonth: null },
    ];
    const requests = server({ '/api/admin/surgeryscreen': () => ({ chosen }), '/data/organisations.json': ORGANISATIONS }, ({ remove }) => {
      chosen = chosen.filter(({ code }) => code !== remove);
      return { chosen };
    });
    const user = userEvent.setup();
    render(<SurgeryScreen />);
    await screen.findByRole('rowheader', { name: 'Riverside PCN' });
    expect(rowOf('Riverside PCN').getByText('4 practices')).toBeTruthy();
    expect(rowOf('Riverside PCN').getByText('Up to October 2026')).toBeTruthy();
    expect(rowOf('C99999').getByText('No figures found')).toBeTruthy();

    await user.type(screen.getByRole('textbox', { name: 'Add a practice or PCN' }), 'example');
    expect((await screen.findAllByText(/EXAMPLE (PCN|SURGERY)/)).map((match) => match.textContent)).toEqual(['EXAMPLE PCN', 'EXAMPLE SURGERY']);
    await user.click(screen.getByText('EXAMPLE SURGERY'));
    await screen.findByText('EXAMPLE SURGERY has been added.');
    expect(requests).toContainEqual({ add: 'A12345' });

    await user.click(screen.getByRole('button', { name: 'Remove C99999' }));
    await user.click(screen.getByRole('button', { name: 'Remove it?' }));
    await waitFor(() => expect(rows('Shown on displays')).toHaveLength(1));
    expect(requests).toContainEqual({ remove: 'C99999' });
  });
});

describe('SystmOne tools', () => {
  it('opens the template creator, and keeps its work when it is closed', async () => {
    const user = userEvent.setup();
    render(<SystmOneTools />);
    expect(screen.getByRole('heading', { name: 'SystmOne Report Maker Experimental' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open Report Maker' }).getAttribute('href')).toBe('/systmone-report-maker');
    await user.click(screen.getByRole('button', { name: 'Open template creator' }));
    await user.type(await screen.findByLabelText('Describe a template'), 'Asthma');
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('textbox', { name: 'Describe a template' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Open template creator' }));
    expect(screen.getByRole('textbox', { name: 'Describe a template' }).value).toBe('Asthma');
  });
});
