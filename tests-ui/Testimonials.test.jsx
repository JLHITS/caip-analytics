import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Testimonials from '../src/components/admin/sections/Testimonials';
import TestimonialModal from '../src/components/modals/TestimonialModal';
import { siteServer } from './siteServer';

const ADMIN = '/api/admin/testimonials';
const SEND = '/api/send-testimonial';
const button = (name) => screen.getByRole('button', { name });

afterEach(() => vi.restoreAllMocks());

describe('the testimonial form', () => {
  it('sends what someone wrote, once, and thanks them', async () => {
    const user = userEvent.setup();
    const server = siteServer({ [SEND]: { ok: true } });
    render(<TestimonialModal isOpen onClose={vi.fn()} timesUsed={6} />);
    expect(button('Submit').disabled).toBe(true);
    await user.click(button('4 stars'));
    await user.type(screen.getByPlaceholderText(/^What do you find most useful/), 'It saves us hours.');
    await user.type(screen.getByPlaceholderText('Your name'), 'Sam Example');
    await user.click(screen.getByRole('checkbox', { name: /^I'm happy for this testimonial/ }));
    await user.click(button('Submit'));
    expect(await screen.findByText('Thank you!')).toBeTruthy();
    expect(server.to(SEND).map(({ asked }) => asked)).toEqual([
      { stars: 4, text: 'It saves us hours.', name: 'Sam Example', role: '', displayConsent: true },
    ]);
  });

  it('keeps what was written if it can’t be sent, and says what to do', async () => {
    const user = userEvent.setup();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    siteServer({ [SEND]: { status: 429, body: { error: 'Please wait 20 minutes and try again.' } } });
    render(<TestimonialModal isOpen onClose={vi.fn()} timesUsed={6} />);
    await user.click(button('5 stars'));
    await user.type(screen.getByPlaceholderText(/^What do you find most useful/), 'It saves us hours.');
    await user.click(button('Submit'));
    expect(await screen.findByText('Please wait 20 minutes and try again.')).toBeTruthy();
    expect(screen.getByPlaceholderText(/^What do you find most useful/).value).toBe('It saves us hours.');
    expect(button('Submit').disabled).toBe(false);
  });
});

describe('Testimonials in the admin portal', () => {
  const testimonial = (id, details) => ({ id, stars: 5, text: `Words ${id}.`, name: null, role: null, displayConsent: false, createdAt: '2026-10-09T09:30:00.000Z', ...details });
  const open = (testimonials) => {
    const held = { testimonials };
    const server = siteServer({
      [ADMIN]: ({ id }) => {
        if (id) held.testimonials = held.testimonials.filter((item) => item.id !== id);
        return held;
      },
    });
    render(<Testimonials />);
    return () => server.to(ADMIN).filter(({ method }) => method === 'DELETE').map(({ asked }) => asked);
  };

  it('shows what people said, and whether it may be quoted', async () => {
    open([testimonial('t1', { stars: 4, name: 'Sam Example', role: 'Practice Manager', displayConsent: true }), testimonial('t2')]);
    expect(await screen.findByText('2 testimonials, 1 cleared to be shown publicly')).toBeTruthy();
    const [first, second] = screen.getAllByRole('listitem').map((item) => within(item));
    for (const text of ['Words t1.', '— Sam Example, Practice Manager', 'May be shown publicly', '9 Oct 2026, 10:30']) expect(first.getByText(text)).toBeTruthy();
    expect(first.getByRole('img', { name: '4 out of 5 stars' })).toBeTruthy();
    expect(second.getByText('Private')).toBeTruthy();
    expect(second.queryByText(/^—/)).toBeNull();
  });

  it('deletes one on the second press', async () => {
    const user = userEvent.setup();
    const deleted = open([testimonial('t1', { name: 'Sam Example' }), testimonial('t2')]);
    await user.click(await screen.findByRole('button', { name: /^Delete the testimonial from Sam Example/ }));
    expect(deleted()).toEqual([]);
    await user.click(button('Delete this testimonial?'));
    expect(await screen.findByText('The testimonial was deleted.')).toBeTruthy();
    expect(deleted()).toEqual([{ id: 't1' }]);
    expect(screen.queryByText('Words t1.')).toBeNull();
    expect(screen.getByText('1 testimonial, 0 cleared to be shown publicly')).toBeTruthy();
  });

  it('says when there are none', async () => {
    open([]);
    expect(await screen.findByText('No testimonials submitted yet.')).toBeTruthy();
  });
});
