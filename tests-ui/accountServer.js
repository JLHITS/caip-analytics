import { screen } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { signOut } from '../src/utils/account.js';

const CODE = '123456';
const reply = (body, status = 200) => Response.json(body, { status });

/** What /data/organisations.json might say. */
export const ORGANISATIONS = {
  practice: [['A12345', 'EXAMPLE SURGERY', 'AB1 2CD'], ['B12345', 'ST MARY’S SURGERY', 'NG2 5HA'], ['C12345', 'THE SURGERY, EXAMPLE ROAD', 'NG21 0RB']],
  pcn: [['U11111', 'EXAMPLE PCN', 'NHS Somewhere ICB'], ['U22222', 'RIVERSIDE PCN', 'NHS Elsewhere ICB']],
  icb: [['QAA', 'NHS Somewhere ICB'], ['QBB', 'NHS Elsewhere ICB']],
};
/** Someone who may use the practice tools. */
export const REGISTERED = { name: 'Test Person', organisation: { type: 'practice', code: 'A12345', name: 'EXAMPLE SURGERY' }, registered: true };

/**
 * Stands in for /api/account. `people` are the accounts that exist, by email:
 * `{ 'a@nhs.net': { isAdmin: true, registered: true } }`. Anyone else who signs
 * in becomes a new, unregistered account. `others` answers any other address,
 * except the list of organisations.
 */
export function accountServer(people = {}, { signedInAs = null, others = () => reply({ error: 'Not found' }, 404) } = {}) {
  const requests = [];
  let current = null;
  const accountFor = (email) => ({
    email, name: '', organisation: null, isAdmin: false, isOwner: false, registered: false,
    signedInUntil: '2027-01-15T09:00:00.000Z', ...people[email],
  });
  const setCurrent = (account) => {
    current = account;
    document.cookie = account ? 'caip-signed-in=1; Path=/' : 'caip-signed-in=; Path=/; Max-Age=0';
    return reply({ account });
  };
  const actions = {
    'send-code': () => reply({ sent: true, minutes: 10 }),
    'sign-in': ({ email, code }) => (code === CODE ? setCurrent(accountFor(email)) : reply({ error: 'That code isn’t right. You have 4 more tries.' }, 400)),
    'save-details': ({ name, organisation }) => setCurrent({ ...current, name, organisation, registered: true }),
    'list-devices': () => reply({ devices: [{ device: 'Edge on Windows', current: true, lastUsedAt: '2027-01-01T09:00:00.000Z' }] }),
    'sign-out': () => setCurrent(null),
  };
  vi.stubGlobal('fetch', vi.fn(async (path, { body } = {}) => {
    if (path === '/data/organisations.json') return reply(ORGANISATIONS);
    if (path !== '/api/account') return others(path, typeof body === 'string' ? JSON.parse(body) : body);
    if (!body) return reply({ account: current });
    const { action, ...details } = JSON.parse(body);
    requests.push({ action, ...details });
    return actions[action](details);
  }));
  if (signedInAs) setCurrent(accountFor(signedInAs));

  return {
    requests,
    expire: () => { current = null; },
    async signIn(user, email) {
      await user.type(await screen.findByLabelText('NHS.net email address'), email);
      await user.click(screen.getByRole('button', { name: 'Email me a code' }));
      await user.type(await screen.findByLabelText('6-digit code'), CODE);
    },
  };
}

afterEach(async () => {
  // The signed-in account is shared by the whole page, so each test starts signed out.
  document.cookie = 'caip-signed-in=; Path=/; Max-Age=0';
  vi.stubGlobal('fetch', async () => reply({ account: null }));
  await signOut();
  vi.unstubAllGlobals();
});
