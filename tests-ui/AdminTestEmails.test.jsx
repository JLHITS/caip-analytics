import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import TestEmails from '../src/components/admin/sections/TestEmails';
import { forgetSite } from '../src/utils/site';
import { siteServer } from './siteServer';

const TEST = '/api/send-test-email';
const LABELS = { verification: 'Verification email', 'monthly-update': 'Monthly update email' };
const button = (name) => screen.getByRole('button', { name });
const address = () => screen.getByLabelText('Send a test to');

function open(replies) {
  const server = siteServer({
    '/api/site': { news: [], totals: {}, latestMonth: 'October 2026' },
    [TEST]: ({ type, email }) => ({ ok: true, type, email, label: LABELS[type] }),
    ...replies,
  });
  const { unmount } = render(<TestEmails admin={{ email: 'an.admin@nhs.net' }} />);
  return { sent: () => server.to(TEST).map(({ asked }) => asked), leave: unmount };
}
async function sendTo(user, email) {
  await user.clear(address());
  await user.type(address(), email);
  await user.click(button('Send test'));
}

beforeEach(() => forgetSite());

describe('Test emails in the admin portal', () => {
  it('sends the administrator the email they choose', async () => {
    const user = userEvent.setup();
    const { sent } = open();
    expect(screen.getByRole('radio', { name: /^Verification email/ }).checked).toBe(true);
    await user.click(button('Send test'));
    expect(await screen.findByText('Verification email sent to an.admin@nhs.net.')).toBeTruthy();

    await user.click(screen.getByRole('radio', { name: /^Monthly update/ }));
    await user.click(button('Send test'));
    expect(await screen.findByText('Monthly update email sent to an.admin@nhs.net.')).toBeTruthy();
    expect(sent()).toEqual([
      { type: 'verification', email: 'an.admin@nhs.net', month: 'October 2026' },
      { type: 'monthly-update', email: 'an.admin@nhs.net', month: 'October 2026' },
    ]);
  });

  it('says why a test didn’t go, and remembers the last address that worked', async () => {
    const user = userEvent.setup();
    const failing = open({ [TEST]: { status: 502, body: { error: 'The email service is not answering.' } } });
    await sendTo(user, 'a.colleague@nhs.net');
    expect((await screen.findByRole('alert')).textContent).toBe('The email service is not answering.');
    failing.leave();

    const working = open();
    expect(address().value).toBe('an.admin@nhs.net');
    await sendTo(user, 'a.colleague@nhs.net');
    expect(await screen.findByText('Verification email sent to a.colleague@nhs.net.')).toBeTruthy();
    working.leave();

    open();
    expect(address().value).toBe('a.colleague@nhs.net');
  });
});
