import { screen } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { signOut } from '../src/utils/account.js';

const CODE = '123456';
const reply = (body, status = 200) => Response.json(body, { status });

/**
 * Stands in for /api/account. `people` are the accounts that exist, by email:
 * `{ 'a@nhs.net': { isAdmin: true, registered: true } }`. Anyone else who signs
 * in becomes a new, unregistered account. `others` answers any other address.
 */
export function accountServer(people = {}, { signedInAs = null, others = () => reply({ error: 'Not found' }, 404) } = {}) {
  const requests = [];
  let current = null;
  const accountFor = (email) => ({
    email, name: '', jobRole: '', odsCode: '', practiceName: '', isAdmin: false, isOwner: false, registered: false,
    preferences: {}, signedInUntil: '2027-01-15T09:00:00.000Z', ...people[email],
  });
  const setCurrent = (account) => {
    current = account;
    document.cookie = account ? 'caip-signed-in=1; Path=/' : 'caip-signed-in=; Path=/; Max-Age=0';
    return reply({ account });
  };
  const actions = {
    'send-code': () => reply({ sent: true, minutes: 10 }),
    'sign-in': ({ email, code }) => (code === CODE ? setCurrent(accountFor(email)) : reply({ error: 'That code isn’t right. You have 4 more tries.' }, 400)),
    'save-details': ({ name, jobRole, odsCode, practiceName }) => setCurrent({ ...current, name, jobRole, odsCode, practiceName, registered: true }),
    'list-devices': () => reply({ devices: [{ device: 'Edge on Windows', current: true, lastUsedAt: '2027-01-01T09:00:00.000Z' }] }),
    'sign-out': () => setCurrent(null),
  };
  vi.stubGlobal('fetch', vi.fn(async (path, { body } = {}) => {
    if (path !== '/api/account') return others(path, body ? JSON.parse(body) : undefined);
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
