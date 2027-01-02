import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import Analyses from '../src/components/admin/sections/Analyses';
import { siteServer } from './siteServer';

const AI = {
  apiKeyConfigured: true,
  onDemand: { model: 'gpt-5.4', modelSource: 'OPENAI_MODEL', reasoningEffort: 'high', reasoningSource: 'default', maxOutputTokens: 25000 },
  scheduled: { model: 'gpt-6.2-sol', modelSource: 'CAIP_SCHEDULED_MODEL', completionWindow: '8h', windowSupported: true },
};
const month = (name, count, archived, scheduled = 0) => ({
  month: name, count, scheduled, archived,
  firstGeneratedAt: count ? '2026-12-02T09:00:00Z' : null, lastGeneratedAt: count ? '2026-12-03T09:00:00Z' : null,
});
const analysis = (odsCode, practiceName, data = 'October 2026') => ({
  odsCode, practiceName, month: data, generatedAt: '2026-12-02T09:00:00Z', promptVersion: '2.2', source: 'dashboard',
});

/** The server, with what it holds and its answers to changes. */
function start({ actions = {}, ...changes } = {}) {
  const held = {
    ai: AI,
    latestMonth: 'October 2026',
    months: [month('October 2026', 2, 0), month('September 2026', 1, 0, 1), month('August 2026', 0, 31)],
    analyses: [analysis('A81002', 'Queens Park Medical Centre'), analysis('PCN-U00001', 'Example PCN'), analysis('B82001', 'Birch Surgery', 'September 2026')],
    ...changes,
  };
  const server = siteServer({ '/api/caip-admin': (asked) => (asked.action ? actions[asked.action](asked, held) : held) });
  const go = vi.fn();
  render(<Analyses go={go} />);
  return { held, go, changes: () => server.to('/api/caip-admin').filter(({ method }) => method === 'POST').map(({ asked }) => asked) };
}
const row = (table, name) => within(table).getByRole('rowheader', { name }).closest('tr');

describe('Analyses in the admin portal', () => {
  it('shows the model in use, the months and every analysis', async () => {
    start();
    const months = await screen.findByRole('region', { name: 'Analyses by month' });
    expect(row(months, /October 2026/).textContent).toMatch(/Live data2 ?2 Dec 2026 to 3 Dec 20260/);
    expect(row(months, /September 2026/).textContent).toMatch(/1 from monthly runs/);
    expect(row(months, /August 2026/).textContent).toMatch(/0–31$/);
    expect(screen.getByText('None of September 2026 is archived yet.')).toBeTruthy();

    expect(screen.getByText('OPENAI_KEY is set')).toBeTruthy();
    expect(screen.getByText('gpt-5.4').closest('div').textContent).toMatch(/Model from OPENAI_MODEL\. Reasoning effort high \(built-in default\)\. Up to 25,000 output tokens/);
    expect(screen.getByText('gpt-6.2-sol').closest('div').textContent).toMatch(/from CAIP_SCHEDULED_MODEL.*8 hours \(40% off\)/);
    expect(screen.queryByText(/may cost the full price/)).toBeNull();

    const saved = screen.getByRole('region', { name: 'Saved analyses' });
    expect(within(saved).getAllByRole('rowheader').map(({ textContent }) => textContent)).toEqual([
      'Queens Park Medical CentreA81002', 'Example PCNPCN-U00001', 'Birch SurgeryB82001',
    ]);
  });

  it('says what is missing: the key, the discount, the site’s data', async () => {
    start({
      ai: { ...AI, apiKeyConfigured: false, scheduled: { ...AI.scheduled, windowSupported: false } },
      latestMonth: null, latestMonthProblem: 'caip.app answered 503', months: [], analyses: [],
    });
    expect(await screen.findByText('OPENAI_KEY is missing')).toBeTruthy();
    expect(screen.getByText(/runs fall back to the background at full price/)).toBeTruthy();
    expect(screen.getByText(/caip\.app answered 503/)).toBeTruthy();
    expect(screen.getByText('No analyses are saved.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Delete all' }).disabled).toBe(true);
  });

  it('archives a month on the second press, and shows the months as they then are', async () => {
    const user = userEvent.setup();
    const page = start({
      actions: {
        'archive-month': (_, held) => { held.months = [month('October 2026', 2, 0), month('September 2026', 0, 1)]; return { archived: 1 }; },
      },
    });
    const september = row(await screen.findByRole('region', { name: 'Analyses by month' }), /September 2026/);
    await user.click(within(september).getByRole('button', { name: 'Archive' }));
    expect(page.changes()).toEqual([]);
    await user.click(within(september).getByRole('button', { name: 'Archive 1?' }));
    expect(await screen.findByText(/^Archived 1 analysis from September 2026\./)).toBeTruthy();
    expect(page.changes()).toEqual([{ action: 'archive-month', month: 'September 2026' }]);
    expect(screen.queryByText('None of September 2026 is archived yet.')).toBeNull();
    expect(screen.getByText('October 2026 analyses are compared with September 2026, which has 1 archived.')).toBeTruthy();
    expect(within(row(screen.getByRole('region', { name: 'Analyses by month' }), /September 2026/)).queryByRole('button')).toBeNull();
  });

  it('deletes a month, even one that was never recorded, and passes on a refusal', async () => {
    const user = userEvent.setup();
    let answer = { deleted: 3 };
    const page = start({
      months: [month('October 2026', 2, 0), month(null, 3, 0)],
      actions: { 'delete-month': () => answer },
    });
    const months = await screen.findByRole('region', { name: 'Analyses by month' });
    const unknown = row(months, 'No month recorded');
    expect(within(unknown).queryByRole('button', { name: 'Archive' })).toBeNull();
    await user.click(within(unknown).getByRole('button', { name: 'Delete' }));
    await user.click(within(unknown).getByRole('button', { name: 'Delete 3 for good?' }));
    expect(await screen.findByText('Deleted 3 analyses with no month recorded.')).toBeTruthy();

    answer = { status: 400, body: { error: 'Choose a month.' } };
    const october = row(months, /October 2026/);
    await user.click(within(october).getByRole('button', { name: 'Delete' }));
    await user.click(within(october).getByRole('button', { name: 'Delete 2 for good?' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Choose a month.');
    expect(page.changes()).toEqual([{ action: 'delete-month', month: null }, { action: 'delete-month', month: 'October 2026' }]);
  });

  it('finds a practice by name or code and deletes its analysis', async () => {
    const user = userEvent.setup();
    const page = start({
      actions: { 'delete-analysis': ({ odsCode }, held) => { held.analyses = held.analyses.filter((item) => item.odsCode !== odsCode); return { deleted: 1 }; } },
    });
    const search = await screen.findByLabelText('Find a practice or PCN');
    const names = () => within(screen.getByRole('region', { name: 'Saved analyses' })).queryAllByRole('rowheader').map(({ textContent }) => textContent);
    await user.type(search, 'queens');
    expect(names()).toEqual(['Queens Park Medical CentreA81002']);
    await user.clear(search);
    await user.type(search, 'pcn-u');
    expect(names()).toEqual(['Example PCNPCN-U00001']);
    await user.click(within(screen.getByRole('region', { name: 'Saved analyses' })).getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Delete for good?' }));
    expect(await screen.findByText('Deleted the analysis of Example PCN (PCN-U00001).')).toBeTruthy();
    expect(screen.getByText('No analyses found for “pcn-u”.')).toBeTruthy();
    expect(page.changes()).toEqual([{ action: 'delete-analysis', odsCode: 'PCN-U00001' }]);
  });

  it('deletes everything on the second press, and points to Monthly runs', async () => {
    const user = userEvent.setup();
    const page = start({ actions: { 'delete-everything': (_, held) => { held.analyses = []; return { deleted: 3 }; } } });
    await user.click(await screen.findByRole('button', { name: 'Open Monthly runs' }));
    expect(page.go).toHaveBeenCalledWith('monthly-runs');
    await user.click(screen.getByRole('button', { name: 'Delete all' }));
    await user.click(screen.getByRole('button', { name: 'Delete all 3 for good?' }));
    expect(await screen.findByText('Deleted all 3 saved analyses.')).toBeTruthy();
    expect(page.changes()).toEqual([{ action: 'delete-everything' }]);
  });

  it('explains a failure to load, and tries again', async () => {
    const user = userEvent.setup();
    let answer = { status: 500, body: { error: 'Something went wrong on our side.' } };
    siteServer({ '/api/caip-admin': () => answer });
    render(<Analyses go={() => {}} />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/Something went wrong on our side/);
    answer = { ai: AI, latestMonth: 'October 2026', months: [], analyses: [] };
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No analyses are saved yet.')).toBeTruthy();
  });
});
