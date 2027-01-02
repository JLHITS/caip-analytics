import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import AccountButton from '../src/components/account/AccountButton';
import AdminGate from '../src/components/account/AdminGate';
import DetailsForm from '../src/components/account/DetailsForm';
import { adminFetch, callPrivateApi, checkAccount, getAccount } from '../src/utils/account.js';
import { searchOrganisations } from '../src/data/organisations.js';
import { REGISTERED, accountServer } from './accountServer';

describe('Signing in from the site', () => {
  it('goes from email, to code, to registration, and then shows the person’s name', async () => {
    const server = accountServer();
    const user = userEvent.setup();
    render(<AccountButton />);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sign in to CAIP' });

    await user.type(within(dialog).getByLabelText('NHS.net email address'), 'someone@gmail.com');
    await user.click(screen.getByRole('button', { name: 'Email me a code' }));
    expect(screen.getByRole('alert').textContent).toMatch(/NHS\.net/);
    expect(server.requests).toEqual([]);

    await user.clear(screen.getByLabelText('NHS.net email address'));
    await server.signIn(user, 'test.person@nhs.net');
    expect(await screen.findByRole('dialog', { name: 'Finish registering' })).toBeTruthy();

    await user.type(screen.getByLabelText('Full name'), 'Test Person');
    await user.click(screen.getByRole('radio', { name: 'GP practice' }));
    await user.type(screen.getByRole('textbox', { name: 'Your practice' }), 'example');
    await user.click(await screen.findByText('EXAMPLE SURGERY'));
    await user.click(screen.getByRole('button', { name: 'Register' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(server.requests.at(-1)).toEqual({
      action: 'save-details', name: 'Test Person', organisation: { type: 'practice', code: 'A12345', name: 'EXAMPLE SURGERY' },
    });
    expect(screen.getByRole('button', { name: 'Test' })).toBeTruthy();
  });

  it('asks for a PCN, an ICB or the name of anywhere else, and forgets the last choice', async () => {
    const server = accountServer({}, { signedInAs: 'test.person@nhs.net' });
    const user = userEvent.setup();
    render(<DetailsForm account={{ email: 'test.person@nhs.net', name: 'Test Person', organisation: null, registered: false }} />);
    const register = async () => {
      await user.click(screen.getByRole('button', { name: 'Register' }));
      return server.requests.at(-1).organisation;
    };

    await user.click(screen.getByRole('radio', { name: 'PCN' }));
    await user.type(screen.getByRole('textbox', { name: 'Your PCN' }), 'river');
    await user.click(await screen.findByRole('button', { name: /RIVERSIDE PCN.*NHS Elsewhere ICB/ }));
    expect(screen.getByText('U22222')).toBeTruthy();

    await user.click(screen.getByRole('radio', { name: 'ICB' }));
    await screen.findByRole('option', { name: 'NHS Elsewhere ICB' });
    expect(screen.getByLabelText('Your ICB').value).toBe('');
    await user.selectOptions(screen.getByLabelText('Your ICB'), 'NHS Somewhere ICB');
    await user.click(screen.getByRole('radio', { name: 'Other NHS organisation' }));
    await user.type(screen.getByLabelText('Name of your organisation'), 'A Hospital Trust');
    expect(await register()).toEqual({ type: 'other', code: '', name: 'A Hospital Trust' });
  });

  it('accepts a pasted code with a space, and explains a wrong one', async () => {
    const server = accountServer({ 'test.person@nhs.net': REGISTERED });
    const user = userEvent.setup();
    render(<AccountButton />);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await user.type(await screen.findByLabelText('NHS.net email address'), 'test.person@nhs.net{Enter}');
    const code = await screen.findByLabelText('6-digit code');
    await user.click(code);
    await user.paste('999 999');
    expect((await screen.findByRole('alert')).textContent).toMatch(/isn’t right/);
    await user.clear(code);
    await user.paste('123 456');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(server.requests.filter((request) => request.action === 'sign-in').map((request) => request.code)).toEqual(['999999', '123456']);
  });

  it('shows the account, and signs out', async () => {
    accountServer({ 'test.person@nhs.net': REGISTERED }, { signedInAs: 'test.person@nhs.net' });
    const user = userEvent.setup();
    render(<AccountButton />);
    await user.click(await screen.findByRole('button', { name: 'Test' }));
    const dialog = await screen.findByRole('dialog', { name: 'Your account' });
    expect(within(dialog).getByText('test.person@nhs.net')).toBeTruthy();
    expect(within(dialog).getByText('EXAMPLE SURGERY')).toBeTruthy();
    expect(within(dialog).getByText(/stay signed in on this device until 15 January/)).toBeTruthy();
    expect(within(dialog).queryByText(/admin portal/)).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(localStorage.getItem('caip-account')).toBeNull();
  });
});

describe('Looking for an organisation', () => {
  it('finds it by part of its name, its code or its postcode, nearest first', async () => {
    accountServer();
    const found = async (type, query) => (await searchOrganisations(type, query)).map(({ code }) => code);
    expect(await found('practice', 'example')).toEqual(['A12345', 'C12345']);
    expect(await found('practice', 'St. Mary\'s')).toEqual(['B12345']);
    expect(await found('practice', 'c12345')).toEqual(['C12345']);
    expect(await found('practice', 'ng25ha')).toEqual(['B12345']);
    expect(await found('practice', 'ng2')).toEqual(['B12345', 'C12345']);
    expect(await found('pcn', 'pcn')).toEqual(['U11111', 'U22222']);
    expect(await found('pcn', 'x')).toEqual([]);
    expect(await found('practice', 'nowhere')).toEqual([]);
  });
});

describe('Knowing who is signed in', () => {
  it('asks the server nothing for visitors, and at most once an hour for everyone else', async () => {
    accountServer();
    await checkAccount();
    await checkAccount({ now: true });
    expect(fetch).not.toHaveBeenCalled();

    accountServer({}, { signedInAs: 'test.person@nhs.net' });
    await checkAccount();
    await checkAccount();
    expect(fetch).toHaveBeenCalledTimes(1);
    await checkAccount({ now: true });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('notices when the server says the sign-in has ended', async () => {
    const refusal = () => Response.json({ error: 'Please sign in.', code: 'signed-out' }, { status: 401 });
    accountServer({ 'admin@nhs.net': { isAdmin: true } }, { signedInAs: 'admin@nhs.net', others: refusal });
    await checkAccount();
    await expect(callPrivateApi('/api/anything')).rejects.toThrow('Please sign in.');
    expect(getAccount()).toBeNull();
    await checkAccount({ now: true });
    expect(getAccount()).toBeTruthy();
    await adminFetch('/api/anything');
    expect(getAccount()).toBeNull();
  });
});

describe('The admin gate', () => {
  const page = <AdminGate title="Sign in to CAIP Admin">{(admin) => <p>Welcome {admin.email}</p>}</AdminGate>;

  it('opens for an administrator who is already signed in', async () => {
    accountServer({ 'admin@nhs.net': { isAdmin: true } }, { signedInAs: 'admin@nhs.net' });
    render(page);
    expect(screen.getByRole('status').textContent).toMatch(/Checking/);
    expect(await screen.findByText('Welcome admin@nhs.net')).toBeTruthy();
  });

  it('turns away someone who is not an administrator, even if this browser remembers otherwise', async () => {
    accountServer({}, { signedInAs: 'test.person@nhs.net' });
    localStorage.setItem('caip-account', JSON.stringify({ account: { email: 'test.person@nhs.net', isAdmin: true }, checkedAt: Date.now() }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'caip-account' }));
    render(page);
    expect(await screen.findByText(/doesn’t have administrator access/)).toBeTruthy();
    expect(screen.queryByText(/Welcome/)).toBeNull();
  });
});
