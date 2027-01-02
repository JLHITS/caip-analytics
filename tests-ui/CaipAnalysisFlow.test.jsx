import React, { useEffect } from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import NationalDemandCapacity from '../src/components/NationalDemandCapacity';
import { PROMPT_VERSION } from '../src/constants/caipAnalysisVersion.js';

const practice = (odsCode, gpName) => ({
  odsCode, gpName, listSize: 4000, pcnName: 'Example PCN', pcnCode: 'U12345', totalAppointments: 1000,
  staffBreakdown: { gpAppointments: 650, otherStaffAppointments: 350 },
  appointmentModes: { faceToFace: 700, telephone: 300, homeVisit: 0, video: 0, unknown: 0 },
  appointmentStatus: { attended: 975, dna: 25, dnaPct: 2.5, unknownStatus: 0 },
});
const PRACTICES = [practice('A12345', 'Example Practice'), practice('B12345', 'Other Surgery')];

function LoadedSource({ onLoadingChange }) {
  useEffect(() => { onLoadingChange(false); }, [onLoadingChange]);
  return null;
}

vi.mock('../src/components/NationalTelephony', () => ({ default: LoadedSource }));
vi.mock('../src/components/NationalWorkforce', () => ({ default: LoadedSource }));
vi.mock('../src/components/NationalOnlineConsultations', () => ({ default: LoadedSource }));
vi.mock('react-chartjs-2', () => ({ Line: () => null, Bar: () => null, Doughnut: () => null }));
vi.mock('../src/firebase/config', () => ({
  trackEvent: vi.fn(), trackTabView: vi.fn(), trackPracticeLookup: vi.fn(), trackNationalAIAnalysis: vi.fn(),
}));
vi.mock('../src/data/nationalMonths', () => ({ loadNationalMonths: async () => ['September 2026', 'October 2026'] }));
vi.mock('../src/data/nationalDataRepository', () => ({
  getAppointmentSnapshot: async () => ({ practices: PRACTICES }),
  getPracticeAppointmentSeries: async ({ months }) => ({
    series: months.map(label => ({ status: 'ok', label, record: PRACTICES[0] })),
  }),
  getPcnAppointmentSeries: vi.fn(),
}));

const written = (month, headline, details = {}) => ({
  odsCode: 'A12345', practiceName: 'Example Practice', month, promptVersion: PROMPT_VERSION, generatedAt: new Date().toISOString(),
  analysis: `**Overall:** ${headline}\n\n## Whats working well\n- **DNA rate:** 2.5% is low.`, ...details,
});

/** Answer the site's own calls, and keep what was asked. A reply may be a function or a promise. */
function serve(replies) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, { method = 'GET', body, signal } = {}) => {
    const { pathname, searchParams } = new URL(url, 'https://caip.test');
    const asked = method === 'GET' ? Object.fromEntries(searchParams) : JSON.parse(body);
    calls.push({ path: pathname, asked, signal });
    let reply = replies[pathname] ?? { status: 404, body: {} };
    if (typeof reply === 'function') reply = await reply(asked, signal);
    const { status = 200, body: answer = reply } = reply;
    return { ok: status < 400, status, json: async () => answer };
  }));
  return { to: path => calls.filter(call => call.path === path) };
}

const NOTHING = { saved: null, previous: null };
const button = name => screen.findByRole('button', { name });
const open = () => render(<NationalDemandCapacity initialOdsCode="A12345" />);

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe('CAIP Analysis on the national dashboard', () => {
  it('shows the analysis that is already saved, and last month’s beside it', async () => {
    const user = userEvent.setup();
    const site = serve({
      '/api/analyses': { saved: written('October 2026', 'Telephony is the pressure point.'), previous: written('September 2026', 'It was busier then.', { evidence: [] }) },
    });
    open();
    await user.click(await button('View CAIP Analysis'));
    const report = await screen.findByRole('article', { name: 'CAIP Analysis report' });
    expect(report.textContent).toMatch(/Telephony is the pressure point/);
    expect(screen.queryByText(/may be outdated|out of date/i)).toBeNull();
    expect(site.to('/api/analyses').map(({ asked }) => asked)).toEqual([{ odsCode: 'A12345', month: 'October 2026' }]);

    await user.click(within(report).getByRole('button', { name: 'September 2026 analysis' }));
    expect((await screen.findByRole('dialog', { name: 'September 2026 CAIP Analysis' })).textContent).toMatch(/Last month’s analysis/);
    expect(await screen.findByText(/It was busier then/)).toBeTruthy();
    expect(site.to('/api/analyze')).toHaveLength(0);
  });

  it('asks the server for one by practice and month only, then shows it', async () => {
    const user = userEvent.setup();
    const site = serve({ '/api/analyses': NOTHING, '/api/analyze': { analysis: written('October 2026', 'A new write-up.') } });
    open();
    await user.click(await button('CAIP AI Analysis'));
    await user.click(await button('I Understand, Proceed'));
    expect((await screen.findByRole('article', { name: 'CAIP Analysis report' })).textContent).toMatch(/A new write-up/);
    expect(screen.getByText('CAIP Analysis generated successfully')).toBeTruthy();
    expect(site.to('/api/analyze').map(({ asked }) => asked)).toEqual([{ odsCode: 'A12345', month: 'October 2026' }]);
    expect(site.to('/api/email-analysis')).toHaveLength(0);
  });

  it('emails it too if that was asked for, and says if the email failed', async () => {
    const user = userEvent.setup();
    let email = { ok: true };
    const site = serve({
      '/api/analyses': NOTHING, '/api/analyze': { analysis: written('October 2026', 'A new write-up.') }, '/api/email-analysis': () => email,
    });
    const generate = async () => {
      await user.click(await button('CAIP AI Analysis'));
      await user.click(await screen.findByRole('checkbox', { name: /Email me the analysis/ }));
      await user.clear(screen.getByLabelText('NHS email address'));
      await user.type(screen.getByLabelText('NHS email address'), 'jo.bloggs@nhs.net');
      await user.click(await button('I Understand, Generate & Email'));
    };
    const first = open();
    await generate();
    expect(await screen.findByText('CAIP Analysis generated and emailed to jo.bloggs@nhs.net')).toBeTruthy();
    expect(site.to('/api/email-analysis')[0].asked).toEqual({ to: 'jo.bloggs@nhs.net', odsCode: 'A12345' });
    first.unmount();

    email = { status: 429, body: { error: 'Too many emails.' } };
    open();
    await generate();
    expect(await screen.findByText('CAIP Analysis generated, but the email was not sent. Too many emails.')).toBeTruthy();
    expect(screen.getByRole('article', { name: 'CAIP Analysis report' })).toBeTruthy();
  });

  it('shows the server’s explanation of a failure, and its own if there was no answer', async () => {
    const user = userEvent.setup();
    let answer = () => ({ status: 502, body: { error: 'AI Generation Error. The CAIP.app team have been notified.' } });
    serve({ '/api/analyses': NOTHING, '/api/analyze': () => answer() });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    open();
    await user.click(await button('CAIP AI Analysis'));
    await user.click(await button('I Understand, Proceed'));
    expect(await screen.findByText(/The CAIP.app team have been notified/)).toBeTruthy();

    answer = () => { throw new TypeError('Failed to fetch'); };
    await user.click(await button('CAIP AI Analysis'));
    await user.click(await button('I Understand, Proceed'));
    expect(await screen.findByText('Something went wrong generating the analysis. Please check your connection and try again.')).toBeTruthy();
  });

  it('never shows one practice’s analysis under another’s name', async () => {
    const user = userEvent.setup();
    let finish;
    const site = serve({
      '/api/analyses': ({ odsCode }) => (odsCode === 'A12345' ? NOTHING : { saved: written('October 2026', 'About the other surgery.', { odsCode }), previous: null }),
      '/api/analyze': () => new Promise((resolve) => { finish = resolve; }),
    });
    open();
    await user.click(await button('CAIP AI Analysis'));
    await user.click(await button('I Understand, Proceed'));
    await button('Generating…');

    await user.click(await button('Clear selection'));
    await user.type(await screen.findByRole('textbox', { name: 'Search practices and PCNs' }), 'B12345');
    await user.click((await screen.findAllByText('Other Surgery'))[0]);
    expect(site.to('/api/analyze')[0].signal.aborted).toBe(true);
    finish({ analysis: written('October 2026', 'Too late.') });

    await user.click(await button('View CAIP Analysis'));
    expect((await screen.findByRole('article', { name: 'CAIP Analysis report' })).textContent).toMatch(/About the other surgery/);
    await waitFor(() => expect(screen.queryByText(/Too late/)).toBeNull());
  });

  it('says when an analysis is old, and offers to generate when saved ones cannot be read', async () => {
    const user = userEvent.setup();
    serve({ '/api/analyses': { saved: written('October 2026', 'From an older prompt.', { promptVersion: '1.0' }), previous: null } });
    const first = open();
    await user.click(await button('View CAIP Analysis'));
    expect((await screen.findByRole('article', { name: 'CAIP Analysis report' })).textContent).toMatch(/outdated/i);
    first.unmount();

    serve({ '/api/analyses': { status: 503, body: { error: 'Not now.' } } });
    open();
    expect(await button('CAIP AI Analysis')).toBeTruthy();
    expect(screen.queryByText('Not now.')).toBeNull();
  });
});
