import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  listImages: vi.fn(), uploadImage: vi.fn(), hideImage: vi.fn(), listEmails: vi.fn(), saveDraft: vi.fn(),
  deleteDraft: vi.fn(), countAudience: vi.fn(), sendTest: vi.fn(), sendToEveryone: vi.fn(), sendToTheRest: vi.fn(),
}));
vi.mock('../src/components/admin/broadcast/api.js', () => api);
vi.mock('../src/components/admin/broadcast/images.js', () => ({
  ACCEPTED_IMAGES: 'image/png', prepareImage: async (file) => ({ name: file.name, data: 'AAAA' }), measureImage: async () => ({ naturalWidth: 800, naturalHeight: 400 }),
}));

const { default: BroadcastStudio } = await import('../src/components/admin/broadcast/BroadcastStudio.jsx');
const NEWS = [{ id: 'n1', headline: 'Workforce data is in', body: 'October figures.', active: true }, { id: 'n2', headline: 'Old item', body: 'Gone.', active: false }];
const UPLOADED = `/api/email-image?id=${'a'.repeat(32)}`;
const open = () => render(<BroadcastStudio newsItems={NEWS} adminEmail="me@nhs.net" />);
const press = (name) => userEvent.click(screen.getByRole('button', { name }));
const start = async (starter) => { await press('New'); await press(starter); };
const pictures = () => [...document.querySelectorAll('.em-picture img')];
const alreadySent = () => Object.assign(new Error('This email has already been sent.'), { status: 409 });
/** Longer than the pause before a change is saved. */
const pause = () => new Promise((resolve) => { setTimeout(resolve, 1600); });
const savedEmail = (heading, details) => ({
  id: `email-${heading}`, sentAt: null, updatedAt: '2026-10-09T09:30:00Z', targeted: null, sent: null, unsent: 0, ...details,
  email: { label: 'update', heading, subject: '', previewText: '', doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello' }] }] } },
});

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  // jsdom has no layout, which the editor asks about when it scrolls to the cursor.
  Range.prototype.getClientRects = () => [];
  Range.prototype.getBoundingClientRect = () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 });
  Element.prototype.scrollIntoView ??= () => {};
});
afterAll(() => {
  delete HTMLDialogElement.prototype.showModal;
  delete HTMLDialogElement.prototype.close;
  delete Range.prototype.getClientRects;
  delete Range.prototype.getBoundingClientRect;
});
beforeEach(() => {
  api.listImages.mockResolvedValue([]);
  api.listEmails.mockResolvedValue([]);
  api.saveDraft.mockReset().mockResolvedValue({});
  api.countAudience.mockResolvedValue(212);
  api.sendTest.mockResolvedValue({ email: 'me@nhs.net' });
  api.uploadImage.mockResolvedValue({ id: 'a'.repeat(32), src: UPLOADED, width: 640, height: 320 });
  api.deleteDraft.mockReset().mockResolvedValue({});
  api.sendToEveryone.mockReset().mockResolvedValue({ sent: 212, failed: 0, remaining: 0, targeted: 212, failures: [] });
  api.sendToTheRest.mockReset();
});

describe('the email editor', () => {
  it('sends the QOF Compass announcement, with its linked picture, once', async () => {
    open();
    await start(/QOF Compass announcement/);
    expect(screen.getByLabelText('Headline').value).toBe('Find your QOF quick wins with QOF Compass');
    expect(screen.getByText('Ready to send.')).toBeTruthy();
    expect(pictures()[0].getAttribute('src')).toBe('/email/qof-quick-wins.png');

    await press('Send to every subscriber');
    expect(await screen.findByText('You haven’t sent yourself a test of this version.')).toBeTruthy();
    expect(api.sendToEveryone).not.toHaveBeenCalled();
    await userEvent.click(await screen.findByRole('button', { name: 'Send to 212 subscribers' }));
    expect(await screen.findByText('Sent to 212 of 212 subscribers')).toBeTruthy();
    expect(api.sendToEveryone).toHaveBeenCalledOnce();
    const [, email] = api.sendToEveryone.mock.calls[0];
    expect(email.doc.content.find((node) => node.type === 'picture').attrs.href).toBe('https://caip.app/qof-compass');
    expect(screen.queryByRole('button', { name: /didn’t get it/ })).toBeNull();
  });

  it('says who an email did not reach, and sends it to them', async () => {
    api.sendToEveryone.mockResolvedValue({ sent: 180, failed: 2, remaining: 30, targeted: 212, failures: [{ email: 'a@nhs.net', error: 'Refused' }, { email: 'b@nhs.net', error: 'Refused' }] });
    api.sendToTheRest.mockRejectedValueOnce(new Error('We couldn’t reach CAIP.')).mockResolvedValueOnce({ sent: 31, failed: 1, remaining: 0, targeted: 32, failures: [{ email: 'b@nhs.net', error: 'Refused' }] });
    open();
    await start(/QOF Compass announcement/);
    await press('Send to every subscriber');
    await userEvent.click(await screen.findByRole('button', { name: 'Send to 212 subscribers' }));
    expect(await screen.findByText('Sent to 180 of 212 subscribers')).toBeTruthy();
    expect(screen.getByText('It couldn’t be delivered to a@nhs.net and b@nhs.net. There wasn’t time to reach the other 30.')).toBeTruthy();

    await press('Send to the 32 who didn’t get it');
    expect((await screen.findByRole('alert')).textContent).toBe('We couldn’t reach CAIP.');
    await press('Send to the 32 who didn’t get it');
    expect(await screen.findByText('Sent to 211 of 212 subscribers')).toBeTruthy();
    expect(screen.getByText('It couldn’t be delivered to b@nhs.net.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send to the 1 who didn’t get it' })).toBeTruthy();
    expect(api.sendToTheRest).toHaveBeenLastCalledWith(api.sendToEveryone.mock.calls[0][0]);
  });

  it('saves the last change before sending, and nothing while the email is going out', async () => {
    let finish;
    api.sendToEveryone.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    open();
    await start(/QOF Compass announcement/);
    await press('Send to every subscriber');
    await userEvent.click(await screen.findByRole('button', { name: 'Send to 212 subscribers' }));
    await waitFor(() => expect(api.sendToEveryone).toHaveBeenCalledOnce());
    expect(api.saveDraft).toHaveBeenCalledOnce();
    // The server refuses to change an email that is going out.
    api.saveDraft.mockRejectedValue(alreadySent());
    await pause();
    expect(api.saveDraft).toHaveBeenCalledOnce();
    expect(api.saveDraft.mock.calls[0]).toEqual(api.sendToEveryone.mock.calls[0]);
    finish({ sent: 212, failed: 0, remaining: 0, targeted: 212, failures: [] });
    expect(await screen.findByText('Sent to 212 of 212 subscribers')).toBeTruthy();
  });

  it('asks for the same email to go out, not a new one, when sending is tried again', async () => {
    api.sendToEveryone.mockRejectedValueOnce(new Error('We lost contact while sending.')).mockRejectedValue(alreadySent());
    open();
    await start(/QOF Compass announcement/);
    await press('Send to every subscriber');
    await userEvent.click(await screen.findByRole('button', { name: 'Send to 212 subscribers' }));
    expect(await screen.findByText('We lost contact while sending.')).toBeTruthy();
    await press('Keep editing');
    api.saveDraft.mockRejectedValue(alreadySent());
    await pause();
    await press('Send to every subscriber');
    await userEvent.click(await screen.findByRole('button', { name: 'Send to 212 subscribers' }));
    expect(await screen.findByText('This email has already been sent.')).toBeTruthy();
    const [first, second] = api.sendToEveryone.mock.calls.map(([id]) => id);
    expect(second).toBe(first);
  });

  it('sends nothing if the last change can’t be saved', async () => {
    api.saveDraft.mockRejectedValue(new Error('We couldn’t reach CAIP.'));
    open();
    await start(/QOF Compass announcement/);
    await press('Send to every subscriber');
    await userEvent.click(await screen.findByRole('button', { name: 'Send to 212 subscribers' }));
    expect(await screen.findByText('We couldn’t reach CAIP.')).toBeTruthy();
    expect(api.sendToEveryone).not.toHaveBeenCalled();
  });

  it('says so when an email that has been sent is changed, and keeps the changes as a new one', async () => {
    api.saveDraft.mockRejectedValueOnce(alreadySent());
    open();
    fireEvent.change(screen.getByLabelText('Headline'), { target: { value: 'One more thing' } });
    expect(await screen.findByText('This email has already been sent, so your changes are being kept as a new one.', {}, { timeout: 3000 })).toBeTruthy();
    await waitFor(() => expect(api.saveDraft).toHaveBeenCalledTimes(2), { timeout: 3000 });
    const [refused, kept] = api.saveDraft.mock.calls;
    expect(kept[0]).not.toBe(refused[0]);
    expect(kept[1].heading).toBe('One more thing');
    await press('Close message');
    expect(screen.queryByText(/has already been sent/)).toBeNull();
  });

  it('keeps an email nobody was sent as a draft, and says why', async () => {
    api.sendToEveryone.mockResolvedValue({ sent: 0, failed: 212, remaining: 0, targeted: 212, failures: [{ email: 'a@nhs.net', error: 'The daily limit has been reached.' }] });
    open();
    await start(/QOF Compass announcement/);
    await press('Send to every subscriber');
    await userEvent.click(await screen.findByRole('button', { name: 'Send to 212 subscribers' }));
    expect(await screen.findByText('Nobody was sent this email')).toBeTruthy();
    expect(screen.getByText('The daily limit has been reached. It’s still a draft, under Saved emails.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /didn’t get it/ })).toBeNull();
  });

  it('puts an uploaded picture in the email and lets it be linked', async () => {
    open();
    await press('Picture');
    await userEvent.upload(screen.getByLabelText('Picture file'), new File(['x'], 'screen.png', { type: 'image/png' }));
    await waitFor(() => expect(pictures().map((image) => image.getAttribute('src'))).toEqual([UPLOADED]));
    const settings = within(screen.getByRole('region', { name: 'Picture settings' }));
    fireEvent.change(settings.getByLabelText('Opens this link'), { target: { value: 'caip.app/qof-compass' } });
    expect(screen.getByText(/One picture has no description/)).toBeTruthy();
    fireEvent.change(settings.getByLabelText(/^Description/), { target: { value: 'My screen' } });
    expect(screen.queryByText(/One picture has no description/)).toBeNull();
    await waitFor(() => expect(pictures()[0].getAttribute('alt')).toBe('My screen'));
    fireEvent.change(screen.getByLabelText('Headline'), { target: { value: 'Look' } });

    await userEvent.click(screen.getByRole('tab', { name: 'Computer' }));
    const html = screen.getByTitle('Preview on a computer').getAttribute('srcdoc');
    expect(html).toMatch(/<a href="https:\/\/caip\.app\/qof-compass"[^>]*><img src="[^"]+\/api\/email-image\?id=a{32}"[^>]*alt="My screen"/);
  });

  it('explains a failed upload and leaves no gap', async () => {
    api.uploadImage.mockRejectedValue(new Error('That picture is too big to email.'));
    open();
    await press('Picture');
    await userEvent.upload(screen.getByLabelText('Picture file'), new File(['x'], 'screen.png', { type: 'image/png' }));
    expect(await screen.findByText('That picture is too big to email.')).toBeTruthy();
    expect(document.querySelector('.em-picture')).toBeNull();
  });

  it('won’t send an unfinished email', async () => {
    open();
    expect(screen.getByText('Add a headline.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send to every subscriber' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Send test' }).disabled).toBe(true);
  });

  it('builds a news round-up from the active items only', async () => {
    open();
    await start(/News round-up/);
    expect(screen.getByText('Workforce data is in')).toBeTruthy();
    expect(screen.queryByText('Old item')).toBeNull();
    await userEvent.click(screen.getByRole('tab', { name: 'Phone' }));
    expect(screen.getByTitle('Preview on a phone').getAttribute('srcdoc')).toMatch(/CAIP\.app News[\s\S]+Workforce data is in/);
  });

  it('keeps the email when the page closes, even if CAIP can’t save it', async () => {
    api.saveDraft.mockRejectedValue(Object.assign(new Error('offline'), { offline: true }));
    open();
    fireEvent.change(screen.getByLabelText('Headline'), { target: { value: 'Half written' } });
    expect(await screen.findByText(/Not saved to CAIP yet/, {}, { timeout: 3000 })).toBeTruthy();
    cleanup();
    api.saveDraft.mockResolvedValue({});
    open();
    expect(screen.getByLabelText('Headline').value).toBe('Half written');
    await waitFor(() => expect(api.saveDraft.mock.lastCall?.[1].heading).toBe('Half written'), { timeout: 3000 });
  });

  it('opens a sent email as a new one', async () => {
    api.listEmails.mockResolvedValue([savedEmail('October news', { id: 'old-email-1', status: 'sent', targeted: 200, sent: 200, sentAt: '2026-10-09T09:30:00Z' })]);
    open();
    await press('Saved emails');
    await userEvent.click(await screen.findByRole('button', { name: 'Use again' }));
    fireEvent.change(screen.getByLabelText('Headline'), { target: { value: 'November news' } });
    await waitFor(() => expect(api.saveDraft).toHaveBeenCalled(), { timeout: 3000 });
    expect(api.saveDraft.mock.lastCall[0]).not.toBe('old-email-1');
  });

  it('lists drafts and sent emails, deletes a draft and finishes an email that was cut short', async () => {
    api.listEmails.mockResolvedValueOnce([
      savedEmail('Half written', { status: 'draft' }),
      savedEmail('', { id: 'email-blank', status: 'draft' }),
      savedEmail('October news', { status: 'sent', targeted: 212, sent: 209, sentAt: '2026-10-09T09:30:00Z', unsent: 3 }),
      savedEmail('Cut short', { status: 'stopped', unsent: 90 }),
      savedEmail('Under way', { status: 'sending', unsent: 200 }),
    ]);
    open();
    await press('Saved emails');
    const item = async (name) => within((await screen.findByText(name)).closest('li'));
    expect((await item('Half written')).getByText('Draft, saved 9 Oct 2026, 10:30')).toBeTruthy();
    expect((await item('October news')).getByText('Sent to 209 of 212 subscribers, 9 Oct 2026, 10:30')).toBeTruthy();
    expect((await item('Cut short')).getByText('Stopped before everyone had it, 9 Oct 2026, 10:30')).toBeTruthy();
    expect((await item('Under way')).queryByRole('button', { name: /didn’t get it/ })).toBeNull();
    expect((await item('October news')).queryByRole('button', { name: /Delete/ })).toBeNull();

    api.listEmails.mockResolvedValue([savedEmail('Cut short', { status: 'stopped', unsent: 90 })]);
    const remove = (await item('Half written')).getByRole('button', { name: 'Delete Half written' });
    await userEvent.click(remove);
    expect(api.deleteDraft).not.toHaveBeenCalled();
    await userEvent.click(remove);
    expect(await screen.findByText('The draft was deleted.')).toBeTruthy();
    expect(api.deleteDraft).toHaveBeenCalledWith('email-Half written');
    expect(screen.queryByText('Half written')).toBeNull();

    api.sendToTheRest.mockResolvedValue({ sent: 90, failed: 0, remaining: 0, targeted: 90, failures: [] });
    const finish = (await item('Cut short')).getByRole('button', { name: 'Send to the 90 who didn’t get it' });
    await userEvent.click(finish);
    expect(finish.textContent).toBe('Send it to 90 subscribers now?');
    await userEvent.click(finish);
    expect(await screen.findByText('Sent to 90 of 90 subscribers.')).toBeTruthy();
    expect(api.sendToTheRest).toHaveBeenCalledWith('email-Cut short');
  });
});
