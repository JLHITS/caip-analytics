import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import AccountButton from '../src/components/account/AccountButton';
import AdminGate from '../src/components/account/AdminGate';
import { adminFetch, callAdminApi, checkAccount, getAccount } from '../src/utils/account.js';
import { accountServer } from './accountServer';

vi.mock('../src/utils/practiceSearch.js', () => ({
  searchPracticesByName: async () => [{ odsCode: 'A12345', practiceName: 'Example Surgery', pcnName: '', icbName: '', postcode: '', population: 1000 }],
}));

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

    await user.type(screen.getByLabelText('Your name'), 'Test Person');
    await user.selectOptions(screen.getByLabelText('Your role'), 'GP');
    await user.type(screen.getByPlaceholderText(/Search practice name/), 'example');
    await user.click(await screen.findByText('Example Surgery'));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(server.requests.at(-1)).toEqual({ action: 'save-details', name: 'Test Person', jobRole: 'GP', odsCode: 'A12345', practiceName: 'Example Surgery' });
    expect(screen.getByRole('button', { name: 'Test' })).toBeTruthy();
  });

  it('accepts a pasted code with a space, and explains a wrong one', async () => {
    const server = accountServer({ 'test.person@nhs.net': { name: 'Test Person', registered: true } });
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
    accountServer({ 'test.person@nhs.net': { name: 'Test Person', jobRole: 'GP', registered: true } }, { signedInAs: 'test.person@nhs.net' });
    const user = userEvent.setup();
    render(<AccountButton />);
    await user.click(await screen.findByRole('button', { name: 'Test' }));
    const dialog = await screen.findByRole('dialog', { name: 'Your account' });
    expect(within(dialog).getByText('test.person@nhs.net')).toBeTruthy();
    expect(within(dialog).getByText(/stay signed in on this device until 15 January/)).toBeTruthy();
    expect(within(dialog).queryByText(/admin portal/)).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(localStorage.getItem('caip-account')).toBeNull();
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
    await expect(callAdminApi('/api/anything')).rejects.toThrow('Please sign in.');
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
