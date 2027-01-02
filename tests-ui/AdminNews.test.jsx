import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import News from '../src/components/admin/sections/News';
import { siteServer } from './siteServer';

const NEWS = '/api/admin/news';
const SEND = '/api/send-broadcast';
const item = (id, headline, details) => ({
  id, headline, body: `About ${headline}.`, priority: 0, active: true,
  createdAt: '2026-10-09T09:30:00.000Z', updatedAt: '2026-10-09T09:30:00.000Z', ...details,
});
const everyone = { targeted: 98, sent: 98, failed: 0, remaining: 0, failures: [] };
const button = (name) => screen.getByRole('button', { name });
const row = (headline) => within(screen.getByText(headline).closest('li'));

/** The News page, with a server that keeps what it is told. `send` answers each email to subscribers. */
function open({ news = [item('n1', 'October data is in', { priority: 5 }), item('n2', 'Planned maintenance', { active: false })], send = () => everyone } = {}) {
  const held = { news };
  const changes = {
    save: ({ item: { id = `n${held.news.length + 1}`, ...details } }) => {
      const before = held.news.find((other) => other.id === id);
      const saved = { ...(before || item(id)), ...details };
      held.news = before ? held.news.map((other) => (other === before ? saved : other)) : [saved, ...held.news];
      return { item: saved };
    },
    show: ({ id }) => { held.news = held.news.map((other) => (other.id === id ? { ...other, active: true } : other)); return {}; },
    hide: ({ id }) => { held.news = held.news.map((other) => (other.id === id ? { ...other, active: false } : other)); return {}; },
    delete: ({ id }) => { held.news = held.news.filter((other) => other.id !== id); return {}; },
  };
  const server = siteServer({
    [NEWS]: ({ action, ...asked }) => (action ? changes[action](asked) : { news: held.news, subscribers: 98 }),
    [SEND]: (asked) => send(asked),
  });
  render(<News />);
  return { held, changes: () => server.to(NEWS).filter(({ method }) => method === 'POST').map(({ asked }) => asked), emails: () => server.to(SEND).map(({ asked }) => asked) };
}

/** Fill in the form for a new item, and ask for it to be emailed. */
async function writeAndEmail(user) {
  await user.click(await screen.findByRole('button', { name: 'Add news' }));
  await user.type(screen.getByLabelText('Headline'), 'November data is in');
  await user.type(screen.getByLabelText('News'), 'Find your practice.');
  await user.click(screen.getByLabelText(/^Email it to every subscriber/));
  await user.click(button('Save and email subscribers'));
}

describe('News in the admin portal', () => {
  it('lists every item and says which ones visitors can see', async () => {
    open({ news: [item('n1', 'October data is in', { priority: 5, updatedAt: '2026-10-10T08:00:00.000Z' }), item('n2', 'Planned maintenance', { active: false })] });
    expect(await screen.findByText('2 news items, 1 shown to visitors')).toBeTruthy();
    const shown = row('October data is in');
    for (const text of ['About October data is in.', 'Shown', 'Priority 5', 'Added 9 Oct 2026, 10:30', 'Changed 10 Oct 2026, 09:00']) expect(shown.getByText(text)).toBeTruthy();
    const hidden = row('Planned maintenance');
    expect(hidden.getByText('Hidden')).toBeTruthy();
    expect(hidden.queryByText(/^Changed/)).toBeNull();
  });

  it('adds an item, and emails nobody unless asked', async () => {
    const user = userEvent.setup();
    const page = open({ news: [] });
    expect(await screen.findByText('Nothing here yet. Press “Add news” to write the first one.')).toBeTruthy();
    await user.click(button('Add news'));
    expect(screen.getByLabelText(/^Email it to every subscriber/).checked).toBe(false);
    await user.type(screen.getByLabelText('Headline'), 'November data is in');
    await user.type(screen.getByLabelText('News'), 'Find your practice.');
    await user.clear(screen.getByLabelText(/^Priority/));
    await user.type(screen.getByLabelText(/^Priority/), '7');
    await user.click(button('Save'));

    expect(await screen.findByText('Saved. It’s on the home page now.')).toBeTruthy();
    expect(page.changes()).toEqual([{ action: 'save', item: { headline: 'November data is in', body: 'Find your practice.', active: true, priority: 7 } }]);
    expect(page.emails()).toEqual([]);
    expect(row('November data is in').getByText('Priority 7')).toBeTruthy();
  });

  it('changes an item, which can be kept from visitors', async () => {
    const user = userEvent.setup();
    const page = open();
    await user.click(await screen.findByRole('button', { name: 'Edit October data is in' }));
    await user.type(screen.getByLabelText('Headline'), ' again');
    await user.click(screen.getByLabelText('Show it on the home page'));
    await user.click(button('Save'));
    expect(await screen.findByText('Saved. Visitors can’t see it until you show it.')).toBeTruthy();
    expect(page.changes()[0].item).toMatchObject({ id: 'n1', headline: 'October data is in again', active: false, priority: 5 });
    expect(page.held.news).toHaveLength(2);
  });

  it('hides, shows and deletes an item, asking before it deletes', async () => {
    const user = userEvent.setup();
    const page = open();
    await user.click(await screen.findByRole('button', { name: 'Hide October data is in' }));
    expect(await screen.findByText('Visitors can’t see it now.')).toBeTruthy();
    await user.click(button('Show October data is in'));
    expect(await screen.findByText('It’s on the home page now.')).toBeTruthy();
    await user.click(button('Delete October data is in'));
    expect(page.changes()).toEqual([{ action: 'hide', id: 'n1' }, { action: 'show', id: 'n1' }]);
    await user.click(button('Delete this item?'));
    expect(await screen.findByText('The item was deleted.')).toBeTruthy();
    expect(page.changes().at(-1)).toEqual({ action: 'delete', id: 'n1' });
    expect(screen.queryByText('October data is in')).toBeNull();
  });

  it('emails an item to every subscriber when asked, in the words on the site', async () => {
    const user = userEvent.setup();
    let finish;
    const page = open({ send: () => new Promise((resolve) => { finish = () => resolve(everyone); }) });
    await writeAndEmail(user);
    expect(await screen.findByText('This can take a few minutes. Keep this page open.')).toBeTruthy();
    await waitFor(() => expect(page.emails()).toHaveLength(1));
    expect(button('Saving and sending…').disabled).toBe(true);
    finish();
    expect(await screen.findByText('Saved. Sent to 98 of 98 subscribers.')).toBeTruthy();

    const [{ id, email }] = page.emails();
    expect(id).toBeTruthy();
    expect(email).toMatchObject({ label: 'news', heading: 'November data is in' });
    expect(JSON.stringify(email.doc)).toContain('Find your practice.');
  });

  it('says who an emailed item did not reach, and where to send it to them', async () => {
    const user = userEvent.setup();
    open({ send: () => ({ targeted: 98, sent: 95, failed: 1, remaining: 2, failures: [{ email: 'gone@nhs.net', error: 'Mailbox not found' }] }) });
    await writeAndEmail(user);
    expect((await screen.findByText(/^Saved\. Sent to 95 of 98/)).textContent).toBe(
      'Saved. Sent to 95 of 98 subscribers. It couldn’t be delivered to gone@nhs.net. There wasn’t time to reach the other 2. To send it to them, open Saved emails on the Write an email page.',
    );
  });

  it('keeps the form open if the email fails, and trying again repeats neither the item nor the email', async () => {
    const user = userEvent.setup();
    const answers = [{ status: 502, body: { error: 'The email service is not answering.' } }, everyone];
    const page = open({ news: [], send: () => answers.shift() });
    await writeAndEmail(user);
    expect((await screen.findByRole('alert')).textContent).toBe('The news is saved, but emailing it went wrong. The email service is not answering.');
    expect(screen.getByLabelText('Headline').value).toBe('November data is in');

    await user.click(button('Save and email subscribers'));
    expect(await screen.findByText('Saved. Sent to 98 of 98 subscribers.')).toBeTruthy();
    expect(page.held.news).toHaveLength(1);
    expect(page.changes().map(({ item: { id } }) => id)).toEqual([undefined, 'n1']);
    const [first, second] = page.emails();
    expect(second.id).toBe(first.id);
  });

  it('counts an email that reached nobody as a failure', async () => {
    const user = userEvent.setup();
    open({ send: () => ({ targeted: 1, sent: 0, failed: 1, remaining: 0, failures: [{ email: 'gone@nhs.net', error: 'The daily limit is used up' }] }) });
    await writeAndEmail(user);
    expect((await screen.findByRole('alert')).textContent).toMatch(/^The news is saved, but emailing it went wrong\. Sent to 0 of 1 subscriber\..*The daily limit is used up$/);
  });

  it('says what may have happened if contact is lost while sending', async () => {
    const user = userEvent.setup();
    open({ send: () => { throw new TypeError('Failed to fetch'); } });
    await writeAndEmail(user);
    expect((await screen.findByRole('alert')).textContent).toMatch(/some or all of it may have gone\. “Emails sent” on the Subscribers page shows how far it got\.$/);
  });

  it('says when the news can’t be loaded, and tries again', async () => {
    const user = userEvent.setup();
    const answers = [{ status: 500, body: { error: 'Something went wrong here.' } }, { news: [], subscribers: 0 }];
    siteServer({ [NEWS]: () => answers.shift() });
    render(<News />);
    expect(await screen.findByText('Something went wrong here.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add news' })).toBeNull();
    await user.click(button('Try again'));
    expect(await screen.findByText('0 news items, 0 shown to visitors')).toBeTruthy();
  });
});
