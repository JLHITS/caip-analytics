import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import NationalData from '../src/components/admin/sections/NationalData';

const DATASETS = ['population', 'telephony', 'online-consultations', 'workforce', 'appointments'];
const publication = (dataset, details = {}) => ({
  dataset, title: dataset, releaseAt: Date.UTC(2027, 0, 7, 9, 30), isConfirmed: true, isOut: false,
  govUkUrl: `https://www.gov.uk/${dataset}`, pageUrl: `https://digital.nhs.uk/${dataset}`,
  fileUrl: null, fileName: null, fileProblem: null, checkedAt: '2027-01-02T08:00:00.000Z', ...details,
});
const found = (dataset) => publication(dataset, {
  isOut: true, fileUrl: `https://files.digital.nhs.uk/${dataset}.xlsx`, fileName: `${dataset}.xlsx`,
});
const check = { name: 'Practices', isShare: false, value: 6098, previous: 6100, change: -0.03, limits: [-4, 4], ok: true };
const unusual = { name: 'Patients answered', isShare: true, value: 21.4, previous: 84.2, change: -62.8, limits: [-5, 5], ok: false };
const file = (dataset, status, details = {}) => ({
  dataset, status, fileName: `${dataset}.xlsx`, url: null, practices: status === 'imported' ? 6098 : null,
  checks: status === 'imported' ? [check] : [], problem: null, attempts: 0, ...details,
});
const stateOf = (details = {}) => ({
  latestMonth: '2026-10', nextMonth: '2026-11', publications: DATASETS.map((dataset) => publication(dataset)), runs: [],
  releases: [
    { id: 2, month: '2026-10', note: '', publishedAt: '2026-12-04T10:00:00.000Z', publishedBy: 'owner@nhs.net', isCurrent: true },
    { id: 1, month: '2026-09', note: '', publishedAt: '2026-11-05T10:00:00.000Z', publishedBy: 'owner@nhs.net', isCurrent: false },
  ],
  months: ['2026-08', '2026-10'].map((month) => ({
    dataset: 'workforce', month, practices: 6132, fileName: `workforce ${month}.csv`, url: null, bytes: 29_700_000,
    importedAt: '2026-12-04T09:00:00.000Z', importedBy: 'owner@nhs.net', isPublished: true,
  })),
  fetchAutomatically: true, publishAutomatically: true, ...details,
});
const NOTES = {
  months: ['2026-10', '2026-09'],
  suppliers: ['ACCURX LIMITED', 'No Data'],
  notes: [{
    id: 4, months: ['2026-10'], datasets: ['online-consultations'], title: 'Incomplete data for October',
    summary: 'Partial submissions were received.', detail: '', affectedSystems: [], newSystems: [],
  }],
};

/** Answers the portal's requests. `answer(action, body)` handles POSTs to national-data. */
function dataServer({ state = stateOf(), answer = () => ({}), upload = () => ({ runId: 7 }) } = {}) {
  const server = { state, requests: [], parts: 0 };
  vi.stubGlobal('fetch', vi.fn(async (path, { method = 'GET', body } = {}) => {
    if (path.startsWith('/api/admin/national-data-file?')) {
      server.parts += 1;
      return Response.json({ received: true });
    }
    const details = typeof body === 'string' ? JSON.parse(body) : undefined;
    if (method !== 'GET') server.requests.push({ path, method, ...details });
    if (path === '/api/admin/data-notes') return Response.json(method === 'GET' ? NOTES : {});
    if (path === '/api/admin/national-data' && method === 'GET') return Response.json(server.state);
    const reply = path === '/api/admin/national-data-file' ? upload(details) : answer(details.action, details, server);
    return Response.json(reply.error ? reply : { ...reply }, { status: reply.error ? 409 : 200 });
  }));
  return server;
}

afterEach(() => vi.unstubAllGlobals());

const openRun = (files, details = {}) => ({
  id: 7, month: '2026-11', trigger: 'manual', status: 'fetching', problem: null, files, ...details,
});

describe('National data', () => {
  it('says when every dataset is due and waits for all of them', async () => {
    dataServer({ state: stateOf({ publications: [...DATASETS.slice(0, 1).map(found), ...DATASETS.slice(1).map((id) => publication(id))] }) });
    render(<NationalData />);
    expect(await screen.findByText(/1 of 5 are out, and the last is due 7 Jan 2027, 09:30/)).toBeTruthy();
    const rows = within(screen.getByRole('region', { name: 'November 2026 datasets' })).getAllByRole('row').slice(1);
    expect(rows.map((row) => /Out, file found|Not out yet/.exec(row.textContent)[0])).toEqual([
      'Out, file found', 'Not out yet', 'Not out yet', 'Not out yet', 'Not out yet',
    ]);
    expect(screen.getByRole('button', { name: 'Fetch every file' }).disabled).toBe(true);
  });

  it('asks for a file by hand when NHS England will not let CAIP fetch it', async () => {
    const refused = publication('workforce', { isOut: true, fileProblem: 'The website refused.' });
    dataServer({ state: stateOf({ publications: DATASETS.map((id) => (id === 'workforce' ? refused : found(id))) }) });
    render(<NationalData />);
    expect(await screen.findByText(/CAIP still needs one file: download it from NHS England and add it below/)).toBeTruthy();
    expect(screen.getByText('Out, file needed')).toBeTruthy();
    expect(screen.getByText('The website refused.')).toBeTruthy();
  });

  it('fetches every file one after another, then publishes when told to', async () => {
    const waiting = DATASETS.map((id) => file(id, 'waiting'));
    const server = dataServer({
      state: stateOf({ publications: DATASETS.map(found) }),
      answer(action, body, { state }) {
        if (action === 'fetch') state.runs = [openRun(waiting)];
        if (action === 'publish') Object.assign(state, { latestMonth: '2026-11', nextMonth: '2026-12', runs: [] });
        if (action !== 'advance') return { runId: 7 };
        const [run] = state.runs;
        const next = run.files.find(({ status }) => status === 'waiting');
        if (!next) return { step: { did: null } };
        Object.assign(next, file(next.dataset, 'imported'));
        if (run.files.every(({ status }) => status === 'imported')) run.status = 'ready';
        return { step: { did: 'imported', dataset: next.dataset } };
      },
    });
    const user = userEvent.setup();
    render(<NationalData />);
    await user.click(await screen.findByRole('button', { name: 'Fetch every file' }));
    expect(await screen.findByText('November 2026 is ready to publish')).toBeTruthy();
    expect(screen.getByText('All 5 checks passed')).toBeTruthy();
    expect(server.requests.filter(({ action }) => action === 'advance')).toHaveLength(6);
    await user.click(screen.getByRole('button', { name: 'Publish November 2026' }));
    expect(await screen.findByText('November 2026 is on the dashboards.')).toBeTruthy();
    expect(screen.getByText('Next: December 2026')).toBeTruthy();
  });

  it('points out unusual figures and asks again before publishing them', async () => {
    const files = DATASETS.map((id) => file(id, 'imported', id === 'telephony' ? { checks: [check, unusual] } : {}));
    const server = dataServer({ state: stateOf({ runs: [openRun(files, { status: 'ready' })] }) });
    const user = userEvent.setup();
    render(<NationalData />);
    expect(await screen.findByText('One figure needs a look')).toBeTruthy();
    const row = within(screen.getByRole('region', { name: 'Checks' })).getAllByRole('row')[1];
    expect(row.textContent).toContain('21.4%');
    expect(row.textContent).toContain('−62.8 points');
    await user.click(screen.getByRole('button', { name: 'Publish November 2026' }));
    expect(server.requests).toEqual([]);
    expect(screen.getByText('Publish these figures as they are?')).toBeTruthy();
  });

  it('sends a dropped file in parts and offers to replace a month already held', async () => {
    const server = dataServer({
      upload: ({ replace }) => (replace
        ? { runId: 8, dataset: 'appointments', month: '2026-10' }
        : { error: 'October 2026 appointments are already on the dashboards.', canReplace: true }),
      answer: () => ({ step: { did: null } }),
    });
    const user = userEvent.setup();
    render(<NationalData />);
    const chooser = await screen.findByLabelText('Data files');
    await user.upload(chooser, new File([new Uint8Array(9_000_000)], 'GPAD October 2026.xlsx'));
    expect(await screen.findByText('October 2026 appointments are already on the dashboards.')).toBeTruthy();
    expect(server.parts).toBe(3);
    await user.click(screen.getByRole('button', { name: 'Replace it with this file' }));
    expect(await screen.findByText('Appointments, October 2026')).toBeTruthy();
    expect(server.parts).toBe(3);
    const sent = server.requests.filter(({ path }) => path === '/api/admin/national-data-file');
    expect(sent).toMatchObject([{ parts: 3, fileName: 'GPAD October 2026.xlsx' }, { parts: 3, replace: true }]);
    expect(sent[0].upload).toBe(sent[1].upload);
  });

  it('lets someone say which dataset an oddly named file is', async () => {
    const server = dataServer({
      upload: ({ dataset }) => (dataset
        ? { runId: 7, dataset, month: '2026-11' }
        : { error: 'CAIP does not recognise data.xlsx.', needsDataset: true }),
      answer: () => ({ step: { did: null } }),
    });
    const user = userEvent.setup();
    render(<NationalData />);
    await user.upload(await screen.findByLabelText('Data files'), new File(['?'], 'data.xlsx'));
    await user.selectOptions(await screen.findByLabelText('Dataset for data.xlsx'), 'Workforce');
    expect(await screen.findByText('Workforce, November 2026')).toBeTruthy();
    expect(server.requests.at(-2)).toMatchObject({ dataset: 'workforce' });
  });

  it('goes back to an earlier release, and shows the gaps and files of each dataset', async () => {
    const server = dataServer();
    const user = userEvent.setup();
    render(<NationalData />);
    await user.click(await screen.findByRole('button', { name: 'Go back to this' }));
    expect(server.requests).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Show September 2026?' }));
    await waitFor(() => expect(server.requests).toMatchObject([{ action: 'restore', releaseId: 1 }]));
    expect(screen.getByText('1 missing')).toBeTruthy();
    await user.selectOptions(screen.getByLabelText('Show the files for'), 'Workforce');
    expect(within(screen.getByRole('region', { name: 'Workforce files' })).getAllByRole('row')).toHaveLength(3);
  });

  it('adds, changes and deletes the notes shown beside the figures', async () => {
    const server = dataServer();
    const user = userEvent.setup();
    render(<NationalData />);
    await user.click(await screen.findByRole('button', { name: 'Add a note' }));
    await user.click(screen.getByLabelText('Online consultations'));
    await user.type(screen.getByLabelText('Title'), 'Late data');
    await user.type(screen.getByLabelText(/^What NHS England says/), 'Some practices are missing.');
    await user.click(screen.getAllByLabelText('Accurx Patient Triage')[0]);
    await user.click(screen.getByRole('button', { name: 'Save note' }));
    expect(await screen.findByText('Saved. The dashboards show it now.')).toBeTruthy();
    expect(server.requests.at(-1).note).toMatchObject({
      months: ['2026-10'], datasets: ['online-consultations'], title: 'Late data', summary: 'Some practices are missing.',
      affectedSystems: ['accurx'], newSystems: [],
    });
    await user.click(screen.getByRole('button', { name: 'Delete Incomplete data for October' }));
    await user.click(screen.getByRole('button', { name: 'Delete this note?' }));
    await waitFor(() => expect(server.requests.at(-1)).toMatchObject({ method: 'DELETE', id: 4 }));
  });
});
