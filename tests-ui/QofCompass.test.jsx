import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import QofCompass from '../src/components/qof/QofCompass';
import { clearQofRepository } from '../src/data/qofRepository';
import { isQofRoute, parseQofRoute, qofPath } from '../src/utils/qof/route';

vi.mock('../src/firebase/config', () => ({ trackEvent: vi.fn(), db: null }));

const today = new Date(2026, 9, 1);
const serve = (override = () => null) => {
  globalThis.fetch = vi.fn(async (url) => override(url) || new Response(readFileSync(resolve('public', url.slice(1)))));
};
const realFetch = globalThis.fetch;

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});
afterAll(() => {
  delete HTMLDialogElement.prototype.showModal;
  delete HTMLDialogElement.prototype.close;
  globalThis.fetch = realFetch;
  window.history.replaceState(null, '', '/');
});
beforeEach(() => { clearQofRepository(); serve(); });

const open = async (path = '/qof-compass/A81001', props = {}) => {
  window.history.replaceState(null, '', path);
  render(<QofCompass today={today} {...props} />);
  if (parseQofRoute(path).odsCode) await screen.findByRole('navigation', { name: 'QOF Compass' });
  return userEvent.setup();
};
const button = (name) => screen.getByRole('button', { name });
const tab = (name) => within(screen.getByRole('navigation', { name: 'QOF Compass' })).getByRole('button', { name });
// jsdom files can't be read back as bytes, which every browser can do.
const report = (text, name = 'report.csv') => Object.assign(new File([text], name, { type: 'text/csv' }), {
  arrayBuffer: async () => new TextEncoder().encode(text).buffer,
});
const saved = () => JSON.parse(window.localStorage.getItem('caip-qof-compass:A81001'));
const load = async (user, file) => {
  await user.click(screen.getAllByRole('button', { name: 'Add your figures' })[0]);
  fireEvent.change(document.querySelector('.qof-dialog input[type=file]'), { target: { files: [file].flat() } });
};

describe('QOF Compass addresses', () => {
  it('reads practice and view from the address, and ignores anything else', () => {
    expect(parseQofRoute('/qof-compass/a81001/Prevalence/')).toEqual({ odsCode: 'A81001', view: 'prevalence' });
    expect(parseQofRoute('/QOF')).toEqual({ odsCode: null, view: 'overview' });
    expect(parseQofRoute('/qof/not-a-code/nonsense')).toEqual({ odsCode: null, view: 'overview' });
    expect(isQofRoute('/A81001')).toBe(false);
    expect(isQofRoute('/qof/A81001/team/extra')).toBe(false);
    expect(qofPath('A81001', 'team')).toBe('/qof-compass/A81001/team');
    expect(qofPath('A81001')).toBe('/qof-compass/A81001');
  });
});

describe('QOF Compass', () => {
  it('finds a practice by keyboard and opens it at its own address', async () => {
    const user = await open('/qof');
    await user.type(screen.getByRole('combobox', { name: 'Find your practice' }), 'a81001');
    await screen.findByRole('option', { name: /DENSHAM/ });
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('heading', { level: 1, name: /DENSHAM/ })).toBeTruthy();
    expect(window.location.pathname).toBe('/qof-compass/A81001');
    expect(screen.getByText(/published 2025\/26 results/)).toBeTruthy();
    expect(document.querySelector('.qof-hero').textContent).toMatch(/^£\d{2,3},\d{3}$/);
  });

  it('opens every view, and Back returns to the one before', async () => {
    const user = await open();
    for (const [name, heading] of [
      ['Achievement', 'Achievement'], ['Prevalence', /missing/i], ['Income', 'When the money arrives'], ['PCN', 'Practices'], ['Team', 'The work'],
    ]) {
      await user.click(tab(name));
      expect(tab(name).getAttribute('aria-current')).toBe('page');
      expect((await screen.findAllByRole('heading', { name: heading })).length).toBeGreaterThan(0);
    }
    expect(window.location.pathname).toBe('/qof-compass/A81001/team');
    act(() => {
      window.history.replaceState(null, '', '/qof-compass/A81001/pcn');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await waitFor(() => expect(tab('PCN').getAttribute('aria-current')).toBe('page'));
  });

  it('points to the clearest quick wins as soon as a report is loaded', async () => {
    const user = await open();
    expect(screen.queryByRole('heading', { name: 'Focus on these first' })).toBeNull();
    await load(user, report([
      'Indicator,Numerator,Denominator', 'COPD010,34,40', 'HYP010,200,500', 'NDH003,60,240', 'DM020,150,200', 'MH003,20,28', 'CHOL004,20,200',
    ].join('\n')));
    const dialog = await screen.findByRole('dialog', { name: 'Your figures' });
    await user.click(await within(dialog).findByRole('button', { name: 'Use these figures' }));
    expect(within(dialog).getByRole('heading', { name: 'Focus on these first' })).toBeTruthy();
    expect(within(dialog).getAllByText('Quick win').length).toBeGreaterThan(0);
    await user.click(within(dialog).getByRole('button', { name: 'Show me what to do' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    const panel = screen.getByRole('region', { name: 'Focus on these first' });
    const list = (name) => within(panel).getByRole('region', { name });
    expect(within(list('Quick wins')).getByRole('button', { name: /COPD010/ })).toBeTruthy();
    expect(within(list('Falling behind')).getByRole('button', { name: /HYP010.*more patients/ })).toBeTruthy();
    expect(within(panel).getByRole('button', { name: /Start with/ }).textContent).toMatch(/patients?for £[\d,]+ and [\d.]+ points?/);
    expect(panel.textContent).toMatch(/37 not in your report/);

    await user.click(within(panel).getByRole('button', { name: /See the full list/ }));
    expect(button('Focus first').getAttribute('aria-pressed')).toBe('true');
    const table = screen.getByRole('table', { name: /QOF indicators/ });
    expect(within(table).getByText('COPD010')).toBeTruthy();
    expect(within(table).queryByText('DM020')).toBeNull();
    await user.click(button('All'));
    expect(within(screen.getByRole('table', { name: /QOF indicators/ })).getAllByText('Falling behind').length).toBeGreaterThan(0);
  });

  it('shows what a report contains before using it, then keeps it for next time', async () => {
    const user = await open();
    const before = document.querySelector('.qof-hero').textContent;
    await load(user, report('Indicator,Numerator,Denominator\nDM020,10,200\nXX001,1,2\n'));
    const dialog = await screen.findByRole('dialog', { name: 'Your figures' });
    expect(await within(dialog).findByText(/1 result/)).toBeTruthy();
    expect(within(dialog).getByText('1 row not used')).toBeTruthy();
    expect(saved()).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Use these figures' }));
    expect(within(dialog).getByText(/Every page now uses them/)).toBeTruthy();
    expect(saved().indicators.DM020.percentage).toBe(5);
    expect(saved().snapshots).toHaveLength(1);
    expect(document.querySelector('.qof-hero').textContent).not.toBe(before);
    expect(screen.getByText(/1 of 43 results from your report/)).toBeTruthy();

    // Changing something else must not lose the report.
    fireEvent.change(within(dialog).getByRole('textbox', { name: /List size/ }), { target: { value: '5,000' } });
    fireEvent.blur(within(dialog).getByRole('textbox', { name: /List size/ }));
    expect(saved().listSize).toBe(5000);
    expect(saved().indicators.DM020.percentage).toBe(5);

    await user.click(within(dialog).getByRole('button', { name: 'Start again' }));
    expect(saved()).not.toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }));
    expect(saved()).toBeNull();
    expect(document.querySelector('.qof-hero').textContent).toBe(before);
  });

  it('shows which SystmOne button to press, and plans from the 31 March sheet when given both', async () => {
    const user = await open();
    const sheet = (title, name, result, total) => report(`{\\rtf1\\ansi ${[
      [title], ['', 'Count', 'Minimum Percentage', 'Target Percentage', 'Actual Percentage', 'Points'],
      ['AST015 - Review', result, '45 %', '70 %', '', '20 / 20'], ['Total Points', '', '', '', '', `${total} / 582`],
    ].map((row) => `\\trowd\\intbl ${row.map((cell) => `${cell}\\cell `).join('')}\\row`).join('\n')}}`, name);
    const today = sheet('QOF Contract Summary How am I Driving?', 'GMSContractResults.rtf', '90 / 100', '480.2');
    const yearEnd = sheet('QOF Contract Summary for End Of Financial Year', 'GMSContractResultsEofy.rtf', '60 / 100', '410.7');

    await load(user, today);
    const dialog = screen.getByRole('dialog', { name: 'Your figures' });
    expect((await within(dialog).findByText(/as if the year ended today/)).textContent).toMatch(/add GMSContractResultsEofy as well/);
    await user.click(within(dialog).getByRole('button', { name: 'Choose another file' }));
    expect(within(dialog).getByRole('img', { name: /Print QOF Summary Sheets button highlighted/ })).toBeTruthy();
    expect(dialog.querySelector('.qof-explain').open).toBe(true);

    fireEvent.change(dialog.querySelector('input[type=file]'), { target: { files: [today, yearEnd] } });
    expect((await within(dialog).findByText(/If nothing more is recorded/)).textContent).toMatch(/410\.7 of 582 points on 31 March\. Today it’s 480\.2/);
    await user.click(within(dialog).getByRole('button', { name: 'Use these figures' }));
    expect(saved().indicators.AST015.percentage).toBe(60);
    expect(saved().upload).toMatchObject({ sheet: 'yearEnd', today: { points: 480.2 } });
    expect(screen.getByText(/They show where you’d be on 31 March/)).toBeTruthy();
    expect(screen.getByText(/SystmOne scores you at 480\.2 points today/)).toBeTruthy();

    // Adding today's sheet afterwards must not undo that.
    fireEvent.change(dialog.querySelector('input[type=file]'), { target: { files: [today] } });
    expect(await within(dialog).findByText(/its results stay in use/)).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Use these figures' }));
    expect(saved().indicators.AST015.percentage).toBe(60);
    expect(saved().snapshots).toHaveLength(1);
  });

  it('refuses a patient list and saves nothing', async () => {
    const user = await open();
    await load(user, report('NHS Number,Name,DM020\n9434765919,Test Patient,Y\n'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/patient/i);
    expect(saved()).toBeNull();
  });

  it('says so when the browser won’t save', async () => {
    const user = await open();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError'); });
    await load(user, report('Indicator,Numerator,Denominator\nDM020,10,200\n'));
    await user.click(await screen.findByRole('button', { name: 'Use these figures' }));
    expect(screen.getByText(/wouldn’t save that change/)).toBeTruthy();
  });

  it('lets someone try again when results don’t load, and explains an unknown practice', async () => {
    let broken = true;
    serve((url) => (broken && url.includes('/shards/') ? new Response('', { status: 503 }) : null));
    window.history.replaceState(null, '', '/qof-compass/A81001');
    const { unmount } = render(<QofCompass today={today} />);
    const user = userEvent.setup();
    expect((await screen.findByRole('alert')).textContent).toMatch(/didn’t load/);
    broken = false;
    await user.click(button('Try again'));
    await screen.findByRole('navigation', { name: 'QOF Compass' });
    unmount();
    window.history.replaceState(null, '', '/qof-compass/Z99999');
    render(<QofCompass today={today} />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/isn’t an open practice/);
    await user.click(button('Choose another practice'));
    expect(screen.getByRole('combobox', { name: 'Find your practice' })).toBeTruthy();
  });

  it('shares saved practices with the rest of CAIP', async () => {
    const onBookmarksChange = vi.fn();
    const other = { odsCode: 'B00001', name: 'Other' };
    const user = await open('/qof-compass/A81001', { bookmarks: [other], onBookmarksChange });
    await user.click(button('Save this practice'));
    const [[next]] = onBookmarksChange.mock.calls;
    expect(next[0]).toBe(other);
    expect(next[1]).toMatchObject({ odsCode: 'A81001', name: 'THE DENSHAM SURGERY' });
  });

  it('prints a one-page summary and then tidies up', async () => {
    const user = await open();
    const print = vi.fn(() => {
      expect(document.querySelector('.qof-paper').textContent).toMatch(/DENSHAM/);
      window.dispatchEvent(new Event('afterprint'));
    });
    window.print = print;
    await user.click(screen.getByText('Export'));
    await user.click(button(/One-page summary/));
    await waitFor(() => expect(print).toHaveBeenCalledOnce());
    await waitFor(() => expect(document.querySelector('.qof-paper')).toBeNull());
    expect(document.body.classList.contains('qof-printing')).toBe(false);
  });
});
