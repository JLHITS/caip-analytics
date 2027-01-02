import React from 'react';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CaipMonthlyRuns from '../src/components/admin/CaipMonthlyRuns';
import { siteServer } from './siteServer';

const MONTH = 'October 2026';
const AI = {
  apiKeyConfigured: true,
  onDemand: { model: 'gpt-5.4', modelSource: 'default', reasoningEffort: 'high', reasoningSource: 'default', maxOutputTokens: 25000 },
  scheduled: { model: 'gpt-6.2-sol', modelSource: 'OPENAI_MODEL', completionWindow: '8h', windowSupported: true },
};
const RUN = {
  id: '2026-10-abc', month: MONTH, status: 'running', startedAt: '2026-12-03T10:00:00Z', startedBy: 'an.admin@nhs.net', endedAt: null,
  popularRequested: 2, archivedAnalyses: 40, model: 'gpt-6.2-sol', completionWindow: '8h', lastError: null,
  practiceCount: 4, popularCount: 1, counts: { queued: 1, submitted: 1, completed: 1, failed: 1 },
  emailsSent: 2, emailsFailed: 1, inputTokens: 12000, outputTokens: 2500,
};
const job = (odsCode, status, details = {}) => ({
  odsCode, practiceName: `${odsCode} Surgery`, status, reason: 'scheduled', reused: false, submittedAt: null, completedAt: null,
  windowError: null, error: null, emailsSent: 0, emailsFailed: 0, ...details,
});
const JOBS = [
  job('D81004', 'failed', { error: 'OpenAI response incomplete: max_output_tokens' }),
  job('A81001', 'completed', { emailsSent: 2, emailsFailed: 1, reused: true }),
  job('B81002', 'submitted', { windowError: 'not offered for this model' }),
  job('C81003', 'queued', { reason: 'popular' }),
];

/** The server, with what it holds and its answers to changes. */
function start({ actions = {}, ...changes } = {}) {
  const held = {
    ai: AI, latestMonth: MONTH, savedAnalyses: 40, mostViewed: [], runs: [], jobs: [],
    practices: [
      { odsCode: 'A81001', practiceName: 'Alder Surgery', lastMonth: 'September 2026', subscribers: [{ id: 'jo', email: 'jo@nhs.net' }, { id: 'sam', email: 'sam@nhs.net' }] },
      { odsCode: 'B81002', practiceName: 'Birch Surgery', lastMonth: null, subscribers: [{ id: 'pat', email: 'pat@nhs.net' }] },
    ],
    ...changes,
  };
  const server = siteServer({ '/api/caip-admin': (asked) => (asked.action ? actions[asked.action](asked, held) : held) });
  render(<CaipMonthlyRuns />);
  const calls = (method) => server.to('/api/caip-admin').filter((call) => call.method === method).map(({ asked }) => asked);
  return { held, changes: () => calls('POST'), loads: () => calls('GET').length };
}

const button = (name) => screen.getByRole('button', { name });
const row = (name) => screen.getAllByRole('rowheader').find(({ textContent }) => textContent.startsWith(name)).closest('tr');

afterEach(() => vi.useRealTimers());

describe('Monthly runs in the admin portal', () => {
  it('runs a new month once it has been checked and confirmed', async () => {
    const user = userEvent.setup();
    const progress = { submitted: 3, reused: 1, completed: 0, failed: 0, skipped: 0, emailed: 2, idle: false };
    const page = start({
      mostViewed: [
        { odsCode: 'A81001', practiceName: 'Alder Surgery' },
        ...['C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'].map((letter) => ({ odsCode: `${letter}81001`, practiceName: `${letter} Surgery` })),
      ],
      actions: {
        'start-run': (_, held) => { held.runs = [{ ...RUN, practiceCount: 10 }]; return { run: held.runs[0] }; },
        'check-run': () => ({ progress }),
      },
    });
    expect(await screen.findByText('October 2026 data is live, but its monthly analyses haven’t been sent.')).toBeTruthy();
    await user.click(button(/^Confirm October 2026/));

    const form = screen.getByRole('form', { name: 'Confirm October 2026' });
    expect(form.textContent).toMatch(/2 scheduled practices and PCNs, and 8 of the most viewed, to be written by gpt-6\.2-sol.*8 hours \(40% off\)/);
    expect(form.textContent).toMatch(/Send any October 2026 analysis that a practice has already generated, rather than pay for it again/);
    expect(form.textContent).toMatch(/Email the 3 subscribers/);
    expect(form.textContent).toMatch(/Adds 8 not already scheduled: C Surgery, D Surgery, E Surgery, F Surgery, G Surgery, H Surgery and 2 more\./);
    const count = within(form).getByLabelText('Most-viewed practices to prepare as well');
    expect(count.value).toBe('25');
    await user.clear(count);
    await user.type(count, '2');
    expect(form.textContent).toMatch(/Adds 1 not already scheduled: C Surgery\./);

    const go = button('Archive and prepare 3 analyses');
    expect(go.disabled).toBe(true);
    await user.click(screen.getByLabelText(/I’ve checked that the October 2026 data is live/));
    await user.click(go);
    expect(await screen.findByText('Since the last check: 3 sent to OpenAI, 1 already written, 2 emailed.')).toBeTruthy();
    expect(page.changes()).toEqual([{ action: 'start-run', month: MONTH, force: false, popularCount: 2 }, { action: 'check-run' }]);
    expect(screen.getByText(/^Archived 40 analyses and queued 10\./)).toBeTruthy();
    expect(screen.queryByRole('form')).toBeNull();
    expect(screen.getByText('October 2026 is confirmed, and its analyses are in progress.')).toBeTruthy();
  });

  it('asks twice before running a month again, and remembers how many extra were prepared', async () => {
    const user = userEvent.setup();
    const page = start({
      runs: [{ ...RUN, status: 'completed', popularRequested: 60 }],
      actions: { 'start-run': () => ({ status: 409, body: { error: 'Wait for the deployment to finish.' } }) },
    });
    await user.click(await screen.findByRole('button', { name: 'Run October 2026 again…' }));
    const go = button('Archive and prepare 2 analyses');
    await user.click(screen.getByLabelText(/I’ve checked/));
    expect(go.disabled).toBe(true);
    await user.click(screen.getByLabelText(/^Run again: stop the October 2026 run/));
    await user.click(go);
    expect((await screen.findByRole('alert')).textContent).toBe('Wait for the deployment to finish.');
    expect(page.changes()).toEqual([{ action: 'start-run', month: MONTH, force: true, popularCount: 60 }]);
    expect(screen.getByRole('form')).toBeTruthy();
    await user.click(button('Cancel'));
    expect(screen.queryByRole('form')).toBeNull();
  });

  it('asks again when the next month’s data is live, or if the last run was cancelled', async () => {
    const first = start({ latestMonth: 'November 2026', runs: [{ ...RUN, status: 'completed' }] });
    expect(await screen.findByRole('button', { name: /^Confirm November 2026/ })).toBeTruthy();
    expect(first.changes()).toEqual([]);
    start({ runs: [{ ...RUN, status: 'cancelled' }] });
    expect(await screen.findByRole('button', { name: /^Confirm October 2026/ })).toBeTruthy();
  });

  it('cannot start without a key, or without knowing the month', async () => {
    const user = userEvent.setup();
    start({ ai: { ...AI, apiKeyConfigured: false } });
    await user.click(await screen.findByRole('button', { name: /^Confirm October 2026/ }));
    await user.click(screen.getByLabelText(/I’ve checked/));
    expect(screen.getByText('OPENAI_KEY is not set, so nothing can be generated.')).toBeTruthy();
    expect(button('Archive and prepare 2 analyses').disabled).toBe(true);

    start({ latestMonth: null, latestMonthProblem: 'caip.app answered 503' });
    expect((await screen.findByText(/caip\.app answered 503/)).textContent).toMatch(/newest data month could not be read/);
  });

  it('shows how a run is going, tries a failed analysis again, and can stop the run', async () => {
    const user = userEvent.setup();
    const page = start({
      runs: [{ ...RUN, lastError: 'OpenAI is refusing requests.' }, { ...RUN, id: 'older', month: 'September 2026', status: 'superseded', counts: {}, practiceCount: 12 }],
      jobs: JOBS,
      actions: {
        'retry-job': () => ({ done: true }),
        'check-run': () => ({ progress: { submitted: 0, reused: 0, completed: 0, failed: 0, skipped: 0, emailed: 0, idle: false } }),
        'cancel-run': (_, held) => { held.runs = [{ ...RUN, status: 'cancelled' }]; return { cancelledJobs: 2 }; },
      },
    });
    expect(await screen.findByText('OpenAI is refusing requests.')).toBeTruthy();
    expect(screen.getByText(/^Started 3 Dec 2026, 10:00 by an\.admin@nhs\.net/)).toBeTruthy();
    expect(screen.getByText('Still to do').closest('div').textContent).toBe('Still to do21 queued, 1 with OpenAI');
    expect(screen.getByText('Tokens used').closest('div').textContent).toBe('Tokens used14,50012,000 in, 2,500 out');
    expect(row('A81001 Surgery').textContent).toMatch(/FinishedAlready written.*21 failed$/);
    expect(row('B81002 Surgery').textContent).toMatch(/With OpenAI.*Full price: not offered for this model/);
    expect(row('C81003 Surgery').textContent).toMatch(/C81003, most viewed.*Queued.*–$/);
    expect(row('September 2026').textContent).toMatch(/Replaced/);

    expect(screen.getAllByRole('button', { name: 'Try again' })).toHaveLength(1);
    await user.click(within(row('D81004 Surgery')).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/^D81004 Surgery is back in the queue/)).toBeTruthy();
    await user.click(button('Check progress now'));
    expect(await screen.findByText('Nothing has changed since the last check.')).toBeTruthy();
    await user.click(button('Cancel run'));
    await user.click(button('Stop this run?'));
    expect(await screen.findByText('The run is cancelled. 2 unfinished analyses were stopped.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(page.changes()).toEqual([
      { action: 'retry-job', runId: RUN.id, odsCode: 'D81004' }, { action: 'check-run' }, { action: 'cancel-run', runId: RUN.id },
    ]);
  });

  it('removes a subscriber on the second press', async () => {
    const user = userEvent.setup();
    const page = start({
      actions: { 'remove-subscriber': (_, held) => { held.practices[0].subscribers.pop(); return { done: true }; } },
    });
    await screen.findByText('sam@nhs.net');
    expect(row('Alder Surgery').textContent).toMatch(/September 2026$/);
    const sam = () => within(screen.getByText('sam@nhs.net', { selector: 'li' }));
    await user.click(sam().getByRole('button', { name: 'Remove' }));
    await user.click(sam().getByRole('button', { name: 'Remove?' }));
    expect(await screen.findByText('sam@nhs.net no longer receives the Alder Surgery analysis.')).toBeTruthy();
    expect(page.changes()).toEqual([{ action: 'remove-subscriber', id: 'sam' }]);
    expect(screen.queryByText('sam@nhs.net')).toBeNull();
  });

  it('keeps itself up to date while a run is going, and only then', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const page = start({ runs: [RUN] });
    await screen.findByText(/its analyses are in progress/);
    page.held.runs = [{ ...RUN, status: 'completed' }];
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(await screen.findByText(/its analyses are finished/)).toBeTruthy();
    const loads = page.loads();
    await act(() => vi.advanceTimersByTimeAsync(120_000));
    expect(page.loads()).toBe(loads);
  });
});
