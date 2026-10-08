import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SystmOneTemplateCreator from '../src/components/admin/SystmOneTemplateCreator.jsx';

const mocks = vi.hoisted(() => ({ adminFetch: vi.fn() }));
vi.mock('../src/firebase/adminAuth.js', () => ({ adminFetch: mocks.adminFetch }));
const template = {
  name: 'Asthma review', summary: 'A structured draft for review', category: 'Respiratory',
  fieldCount: 1, width: 980, filename: 'SystmOneTemplates Asthma review.xml', xml: 'ID:123          \n<?xml version="1.0"?><SystmOneTemplates/>',
  pages: [{ id: 1, name: 'Review', height: 360, controls: [{ id: 2, type: 'readCode', label: 'Asthma control', code: '.....', x: 30, y: 30, w: 920, h: 44 }] }],
  assumptions: ['England'], reviewNotes: ['Verify current QOF requirements'], issues: [{ label: 'Asthma control', reason: 'Select the appropriate code' }],
};
const success = () => ({ ok: true, json: async () => ({ template }) });

describe('SystmOne template creator', () => {
  it('does not render outside the admin popup and restores focus when it closes', async () => {
    const onClose = vi.fn();
    const { rerender } = render(<SystmOneTemplateCreator isOpen={false} onClose={onClose} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    rerender(<SystmOneTemplateCreator isOpen onClose={onClose} />);
    expect(screen.getByRole('dialog').getAttribute('aria-modal')).toBe('true');
    expect(document.activeElement).toBe(screen.getByLabelText('What would you like to create?'));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('sends a prompt through the authenticated API and shows a read-only preview, XML and coding review', async () => {
    mocks.adminFetch.mockResolvedValue(success());
    const user = userEvent.setup();
    render(<SystmOneTemplateCreator isOpen onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: 'Asthma review' }));
    await user.click(screen.getByRole('button', { name: 'Create template' }));
    await screen.findByRole('heading', { name: 'Asthma review' });
    const [url, options] = mocks.adminFetch.mock.calls[0];
    expect(url).toBe('/api/systmone-template');
    expect(JSON.parse(options.body).prompt).toContain('asthma QOF');
    expect(options.signal).toBeInstanceOf(AbortSignal);
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain('read-only template preview');
    expect(screen.getByText('Verify current QOF requirements')).toBeDefined();
    expect(screen.getByText('SystmOne import test pending')).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'XML', exact: true }));
    expect(screen.getByLabelText('Generated SystmOne XML').textContent).toBe(template.xml);
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
  });

  it('downloads the server export with its actual filename and retains it after closing and reopening', async () => {
    mocks.adminFetch.mockResolvedValue(success());
    const createObjectURL = vi.fn(() => 'blob:test');
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    const clicked = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const { rerender } = render(<SystmOneTemplateCreator isOpen onClose={() => {}} />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Create an asthma review template' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create template' }));
    await screen.findByRole('heading', { name: 'Asthma review' });
    fireEvent.click(screen.getByRole('button', { name: 'Download XML' }));
    expect(createObjectURL.mock.calls[0][0]).toBeInstanceOf(Blob);
    expect(clicked.mock.instances[0].download).toBe(template.filename);
    expect(clicked.mock.instances[0].href).toBe('blob:test');
    rerender(<SystmOneTemplateCreator isOpen={false} onClose={() => {}} />);
    rerender(<SystmOneTemplateCreator isOpen onClose={() => {}} />);
    expect(screen.getByRole('heading', { name: 'Asthma review' })).toBeDefined();
  });

  it('shows generation failures and leaves a previous successful result available', async () => {
    mocks.adminFetch.mockResolvedValueOnce(success()).mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'AI connection busy' }) });
    render(<SystmOneTemplateCreator isOpen onClose={() => {}} />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Create a review template' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create template' }));
    await screen.findByRole('heading', { name: 'Asthma review' });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Create a different review template' } });
    expect(screen.getByText(/belongs to your last generated prompt/)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Generate new version' }));
    expect((await screen.findByRole('alert')).textContent).toContain('AI connection busy');
    expect(screen.getByRole('heading', { name: 'Asthma review' })).toBeDefined();
  });

  it('cancels an in-flight request and permits another generation', async () => {
    mocks.adminFetch.mockImplementationOnce((_, options) => new Promise((_, reject) => options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))));
    render(<SystmOneTemplateCreator isOpen onClose={() => {}} />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Create a review template' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create template' }));
    expect(screen.getByRole('status').textContent).toContain('Designing fields');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel generation' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Create template' }).disabled).toBe(false));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
