import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import AdminPage from '../src/components/admin/AdminPage';
import { GROUPS, SECTIONS } from '../src/components/admin/portal/sections.js';
import { accountServer } from './accountServer';

beforeEach(() => window.history.replaceState(null, '', '/admin/testimonials'));

describe('Admin portal', () => {
  it('shows only a sign-in form until an administrator signs in', async () => {
    const server = accountServer({ 'admin@nhs.net': { isAdmin: true } });
    render(<AdminPage />);
    expect(await screen.findByRole('heading', { name: 'Sign in to CAIP Admin' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Admin sections' })).toBeNull();
    await server.signIn(userEvent.setup(), 'admin@nhs.net');
    expect(await screen.findByRole('navigation', { name: 'Admin sections' })).toBeTruthy();
  });

  it('opens the section in the address and moves between sections', async () => {
    accountServer({ 'admin@nhs.net': { isAdmin: true } }, { signedInAs: 'admin@nhs.net' });
    const user = userEvent.setup();
    render(<AdminPage />);
    const menu = await screen.findByRole('navigation', { name: 'Admin sections' });
    const link = (name) => within(menu).getByRole('link', { name });
    expect(link('Testimonials').getAttribute('aria-current')).toBe('page');
    await user.click(link('Activity log'));
    expect(window.location.pathname).toBe('/admin/activity');
    expect(link('Activity log').getAttribute('aria-current')).toBe('page');
    expect(document.title).toBe('Activity log | CAIP Admin');
  });

  it('gives every section its own address', () => {
    expect(new Set(SECTIONS.map((section) => section.path)).size).toBe(SECTIONS.length);
    expect(SECTIONS[0].path).toBe('');
    expect(GROUPS.every((group) => group.label && group.sections.length > 0)).toBe(true);
  });
});
