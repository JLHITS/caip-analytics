import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { siteServer } from './siteServer';

const mocks = vi.hoisted(() => ({ downloadText: vi.fn() }));
vi.mock('../src/components/admin/newsAndEmail/months.js', () => ({ loadMonths: async () => ['October 2026', 'September 2026'] }));
vi.mock('../src/components/admin/portal/format', async (original) => ({ ...await original(), downloadText: mocks.downloadText }));
import Subscribers from '../src/components/admin/sections/Subscribers';

const LIST = '/api/subscriptions-list';
const UPDATE = '/api/send-monthly-update';
const TEST = '/api/send-test-email';
const person = (email, status, details) => ({
  id: email, email, status, odsCode: null, practiceName: null, signupSource: 'footer',
  createdAt: '2026-09-01T09:00:00.000Z', verifiedAt: status === 'pending' ? null : '2026-09-02T09:00:00.000Z', unsubscribedAt: null, ...details,
});
const dispatch = (id, type, detail, details) => ({
  id, type, sentBy: 'an.admin@nhs.net', detail, targeted: 96, sent: 96, failed: 0, failures: [],
  startedAt: '2026-11-04T10:02:00.000Z', finishedAt: '2026-11-04T10:03:00.000Z', ...details,
});
const LISTED = {
  totals: { verified: 2, pending: 1, unsubscribed: 1, withPractice: 1 },
  subscribers: [
    person('ann@nhs.net', 'active', { odsCode: 'A12345', practiceName: 'Oak Surgery', signupSource: 'home-news-panel' }),
    person('bob@nhs.net', 'active'), person('cat@nhs.net', 'pending'), person('dan@nhs.net', 'unsubscribed'),
  ],
  dispatches: [
    dispatch('d2', 'monthly-update', { month: 'September 2026' }, { sent: 95, failed: 1, failures: [{ email: 'gone@nhs.net', error: 'Mailbox not found' }] }),
    dispatch('d1', 'custom-update', { heading: 'Find your QOF quick wins' }),
  ],
};
const COUNTS = { targeted: 98, alreadySent: 0, genericVariants: 0, skippedForAnalysis: 0 };
const SENT = { targeted: 98, sent: 98, failed: 0, remaining: 0, failures: [], newsItemsIncluded: 2 };
const button = (name) => screen.getByRole('button', { name });

/** The Subscribers page. `counts` answers who would get a month's update, and `send` sends it. */
function open({ list = LISTED, counts = () => COUNTS, send = () => SENT, ...replies } = {}) {
  const go = vi.fn();
  const server = siteServer({
    [LIST]: list,
    [UPDATE]: ({ dryRun, ...asked }) => (dryRun ? counts(asked) : send(asked)),
    [TEST]: ({ email }) => ({ ok: true, email, label: 'Monthly update email' }),
    ...replies,
  });
  render(<Subscribers admin={{ email: 'an.admin@nhs.net' }} go={go} />);
  const updates = (dryRun) => server.to(UPDATE).map(({ asked }) => asked).filter((asked) => Boolean(asked.dryRun) === dryRun);
  return { go, server, counted: () => updates(true).map(({ month }) => month), sent: () => updates(false) };
}

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});
afterAll(() => {
  delete HTMLDialogElement.prototype.showModal;
  delete HTMLDialogElement.prototype.close;
});
beforeEach(() => mocks.downloadText.mockReset());

describe('Subscribers in the admin portal', () => {
  it('shows who has signed up, and what they have been sent', async () => {
    const user = userEvent.setup();
    const { go } = open();
    expect(await screen.findByText('Of those verified')).toBeTruthy();
    const figure = (label) => screen.getByText(label, { selector: 'dt' }).nextElementSibling.textContent;
    expect(['Verified', 'With a practice', 'Waiting to confirm', 'Unsubscribed'].map(figure)).toEqual(['2', '1', '1', '1']);

    const people = screen.getByRole('region', { name: 'Subscribers' });
    expect(within(people).getAllByRole('row').slice(1).map((row) => [...row.children].map(({ textContent }) => textContent))).toEqual([
      ['ann@nhs.net', 'Verified', 'Oak Surgery', 'A12345', 'home-news-panel'],
      ['bob@nhs.net', 'Verified', '–', '–', 'footer'],
      ['cat@nhs.net', 'Waiting to confirm', '–', '–', 'footer'],
      ['dan@nhs.net', 'Unsubscribed', '–', '–', 'footer'],
    ]);

    const emails = screen.getByRole('region', { name: 'Emails sent' });
    const [, monthly, update] = within(emails).getAllByRole('row');
    expect(monthly.textContent).toMatch(/4 Nov 2026, 10:02Monthly updateSeptember 2026.*gone@nhs\.netMailbox not foundan\.admin@nhs\.net95 of 961$/);
    expect(update.textContent).toMatch(/UpdateFind your QOF quick winsan\.admin@nhs\.net96 of 960$/);

    await user.click(button('Write an email'));
    expect(go).toHaveBeenCalledWith('write-email');
  });

  it('saves the verified subscribers as a file', async () => {
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', { name: 'Export verified as .txt' }));
    expect(mocks.downloadText).toHaveBeenCalledWith('caip-subscribers.txt', [
      'Email\tODS\tPractice\tSource\tVerified',
      'ann@nhs.net\tA12345\tOak Surgery\thome-news-panel\t2 Sept 2026, 10:00',
      'bob@nhs.net\t\t\tfooter\t2 Sept 2026, 10:00',
    ].join('\n'));
  });

  it('has nothing to show or save before anyone signs up', async () => {
    open({ list: { totals: { verified: 0, pending: 0, unsubscribed: 0, withPractice: 0 }, subscribers: [], dispatches: [] } });
    expect(await screen.findByText('No subscribers yet.')).toBeTruthy();
    expect(screen.getByText('No emails have been sent yet.')).toBeTruthy();
    expect(button('Export verified as .txt').disabled).toBe(true);
  });
});

describe('the monthly update', () => {
  it('says who would get it, and sends it once that is confirmed', async () => {
    const user = userEvent.setup();
    const left = [{ targeted: 98, alreadySent: 0, genericVariants: 11, skippedForAnalysis: 4 }, { ...COUNTS, targeted: 0, alreadySent: 98, skippedForAnalysis: 4 }];
    const page = open({ counts: () => left.shift() });
    const ask = await screen.findByRole('button', { name: 'Send to 98 subscribers' });
    expect(screen.getByLabelText('Month of data').value).toBe('October 2026');
    expect(screen.getByText(/would get it/).textContent).toBe('98 subscribers would get it, 11 of them a general one because we don’t know their practice.');
    expect(screen.getByText(/get the monthly CAIP Analysis for the same practice/).textContent).toMatch(/^4 left out/);

    await user.click(ask);
    expect(page.sent()).toEqual([]);
    await user.click(button('Send it to 98 subscribers now?'));
    expect(await screen.findByText('Sent to 98 of 98 subscribers. It included 2 news items.')).toBeTruthy();
    expect(page.sent()).toEqual([{ month: 'October 2026' }]);

    // Everyone has had it, so there is nothing left to press.
    expect(screen.getByText(/would get it/).textContent).toBe('Nobody would get it.');
    expect(screen.getByText(/they have already had it/).textContent).toMatch(/^98 left out/);
    expect(screen.queryByRole('button', { name: /^Send to / })).toBeNull();
    expect(page.server.to(LIST)).toHaveLength(2);
  });

  it('is about the month that is chosen', async () => {
    const user = userEvent.setup();
    const page = open({ counts: ({ month }) => ({ ...COUNTS, targeted: month === 'October 2026' ? 98 : 3 }) });
    await screen.findByRole('button', { name: 'Send to 98 subscribers' });
    await user.selectOptions(screen.getByLabelText('Month of data'), 'September 2026');
    await user.click(await screen.findByRole('button', { name: 'Send to 3 subscribers' }));
    await user.click(button('Send it to 3 subscribers now?'));
    await waitFor(() => expect(page.sent()).toEqual([{ month: 'September 2026' }]));
    expect(page.counted().slice(0, 2)).toEqual(['October 2026', 'September 2026']);
  });

  it('can be tried first, on any address', async () => {
    const user = userEvent.setup();
    const page = open();
    await user.click(await screen.findByRole('button', { name: 'Send test' }));
    expect(await screen.findByText('Test October 2026 update sent to an.admin@nhs.net.')).toBeTruthy();
    expect(page.server.to(TEST)[0].asked).toEqual({ type: 'monthly-update', email: 'an.admin@nhs.net', month: 'October 2026' });
    expect(page.sent()).toEqual([]);
  });

  it('can be read first, in a frame that runs nothing', async () => {
    const user = userEvent.setup();
    const preview = { subject: 'October 2026 data is live', html: '<h1>Hello</h1>', text: 'Hello', newsItemsIncluded: 1 };
    const page = open({ '/api/preview-monthly-update': preview });
    await user.click(await screen.findByRole('button', { name: 'Preview email' }));
    const frame = await screen.findByTitle('Email preview');
    expect(frame.getAttribute('srcdoc')).toBe('<h1>Hello</h1>');
    expect(frame.getAttribute('sandbox')).toBe('');
    expect(screen.getByText(/with 1 news item from the home page/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'October 2026 data is live' })).toBeTruthy();
    expect(page.server.to('/api/preview-monthly-update')[0].asked).toEqual({ month: 'October 2026' });
    await user.click(button('Close'));
    expect(screen.queryByTitle('Email preview')).toBeNull();
  });

  it('says who it missed', async () => {
    const user = userEvent.setup();
    open({ send: () => ({ ...SENT, sent: 96, failed: 1, remaining: 1, failures: [{ email: 'gone@nhs.net', error: 'Mailbox not found' }], newsItemsIncluded: 1 }) });
    await user.click(await screen.findByRole('button', { name: 'Send to 98 subscribers' }));
    await user.click(button('Send it to 98 subscribers now?'));
    expect(await screen.findByText('Sent to 96 of 98 subscribers. It couldn’t be delivered to gone@nhs.net. There wasn’t time to reach the other 1. It included 1 news item.')).toBeTruthy();
  });

  it('asks again who is left if contact is lost while sending', async () => {
    const user = userEvent.setup();
    const left = [COUNTS, { ...COUNTS, targeted: 40, alreadySent: 58 }];
    const page = open({ counts: () => left.shift(), send: () => { throw new TypeError('Failed to fetch'); } });
    await user.click(await screen.findByRole('button', { name: 'Send to 98 subscribers' }));
    await user.click(button('Send it to 98 subscribers now?'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/^We lost contact while sending, so some or all of it may have gone\./);
    expect(button('Send to 40 subscribers')).toBeTruthy();
    expect(page.server.to(LIST)).toHaveLength(2);
  });
});
