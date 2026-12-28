import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  listImages: vi.fn(), uploadImage: vi.fn(), hideImage: vi.fn(), listEmails: vi.fn(), saveDraft: vi.fn(),
  deleteDraft: vi.fn(), countAudience: vi.fn(), sendTest: vi.fn(), sendToEveryone: vi.fn(),
}));
vi.mock('../src/components/admin/broadcast/api.js', () => api);
vi.mock('../src/components/admin/broadcast/images.js', () => ({
  ACCEPTED_IMAGES: 'image/png', prepareImage: async (file) => ({ name: file.name, data: 'AAAA' }), measureImage: async () => ({ naturalWidth: 800, naturalHeight: 400 }),
}));

const { default: BroadcastStudio } = await import('../src/components/admin/broadcast/BroadcastStudio.jsx');
const NEWS = [{ id: 'n1', headline: 'Workforce data is in', body: 'October figures.', active: true }, { id: 'n2', headline: 'Old item', body: 'Gone.', active: false }];
const UPLOADED = `/api/email-image?id=${'a'.repeat(32)}`;
const onSent = vi.fn();
const open = () => render(<BroadcastStudio newsItems={NEWS} adminEmail="me@nhs.net" onSent={onSent} />);
const press = (name) => userEvent.click(screen.getByRole('button', { name }));
const start = async (starter) => { await press('New'); await press(starter); };
const pictures = () => [...document.querySelectorAll('.em-picture img')];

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
  api.saveDraft.mockResolvedValue({});
  api.countAudience.mockResolvedValue(212);
  api.sendTest.mockResolvedValue({ email: 'me@nhs.net' });
  api.uploadImage.mockResolvedValue({ id: 'a'.repeat(32), src: UPLOADED, width: 640, height: 320 });
  api.sendToEveryone.mockResolvedValue({ sent: 212, failed: 0, targeted: 212, failures: [] });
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
    expect(onSent).toHaveBeenCalledOnce();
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
    api.listEmails.mockResolvedValue([{ id: 'old-email-1', status: 'sent', heading: 'October news', sent: 200, sentAt: 1, updatedAt: 1, email: { label: 'update', heading: 'October news', subject: '', previewText: '', doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello' }] }] } } }]);
    open();
    await press('Saved emails');
    await userEvent.click(await screen.findByRole('button', { name: 'Use again' }));
    fireEvent.change(screen.getByLabelText('Headline'), { target: { value: 'November news' } });
    await waitFor(() => expect(api.saveDraft).toHaveBeenCalled(), { timeout: 3000 });
    expect(api.saveDraft.mock.lastCall[0]).not.toBe('old-email-1');
  });
});
