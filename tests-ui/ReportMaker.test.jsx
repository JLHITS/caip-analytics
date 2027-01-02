import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ReportMakerPage from '../src/components/report-maker/ReportMakerPage';
import ReportChat from '../src/components/report-maker/ReportChat';
import HomeTiles from '../src/components/ui/HomeTiles';
import { adminFetch } from '../src/utils/account.js';
import { REGISTERED, accountServer } from './accountServer';

vi.mock('../src/utils/account.js', async (original) => ({ ...await original(), adminFetch: vi.fn() }));

const report = {
  manifest: { final_reports: ['DM REG01 - Diabetes'], reports: 1, joins: 0, criteria: 4, report_file: { mode: 'configured' } },
  summary: 'Diabetes at the run date', purpose: 'Review', criteria: 'GMS only', rpt: 'AQID', zip: 'UEs=',
};
const button = name => screen.getByRole('button', { name });
const text = () => screen.getByRole('textbox');
beforeEach(() => { adminFetch.mockReset(); });

describe('Report Maker access', () => {
  it('labels the experimental admin tool and keeps its video guide separate on the homepage', () => {
    render(<HomeTiles />);
    const link = screen.getByRole('link', { name: 'SystmOne Report Maker' });
    expect(link.getAttribute('href')).toBe('/systmone-report-maker');
    const tile = link.closest('.home-tool');
    const labels = link.getAttribute('aria-describedby').split(' ');
    expect(labels).toContain(within(tile).getByText('Experimental').id);
    expect(labels).toContain(within(tile).getByText('Admin only').id);
    const guide = within(tile).getByRole('link', { name: /SystmOne Report Maker video guide/ });
    expect(guide.getAttribute('href')).toBe('/guides/systmone-report-maker');
    expect(link.contains(guide)).toBe(false);
    // It sits in the same grid as the other practice tools, not under a heading of its own.
    expect(tile.parentElement).toBe(screen.getByRole('button', { name: /QOF Compass/ }).parentElement);
    expect(screen.queryByRole('heading', { name: 'Other tools' })).toBeNull();
  });

  it('keeps the editor closed for a registered user without administrator access', async () => {
    const email = 'practice@nhs.net';
    accountServer({ [email]: REGISTERED }, { signedInAs: email });
    render(<ReportMakerPage />);
    expect(await screen.findByText(/doesn’t have administrator access/)).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: /report/i })).toBeNull();
    expect(adminFetch).not.toHaveBeenCalled();
  });

  it('keeps the chat off screen until an administrator signs in, and drops it on sign-out', async () => {
    const server = accountServer({ 'admin@nhs.net': { isAdmin: true } });
    const user = userEvent.setup();
    render(<ReportMakerPage />);
    expect(await screen.findByRole('heading', { name: 'Administrator sign-in' })).toBeTruthy();
    expect(screen.getByText('Experimental')).toBeTruthy();
    await server.signIn(user, 'admin@nhs.net');
    expect(await screen.findByRole('textbox', { name: /report/i })).toBeTruthy();
    await user.click(button('Sign out'));
    expect(await screen.findByRole('heading', { name: 'Administrator sign-in' })).toBeTruthy();
    expect(adminFetch).not.toHaveBeenCalled();
  });
});

describe('Report chat', () => {
  it('keeps examples editable, sends bounded user turns with clarification keys and resets downloads', async () => {
    const user = userEvent.setup();
    adminFetch.mockResolvedValueOnce(Response.json({ ask: 'period', about: 'diabetes', question: 'Which period?', usage: { gbp: 0.01 } }))
      .mockResolvedValueOnce(Response.json({ report, usage: { gbp: 0.012 } }));
    render(<ReportChat />);
    await user.click(button(/QOF register/));
    const first = text().value;
    expect(first).toMatch(/QOF diabetes register/);
    expect(adminFetch).not.toHaveBeenCalled();
    await user.click(button('Send request'));
    await screen.findByText('Which period?');
    expect(screen.getByText(/rest of your request is kept/)).toBeTruthy();
    await user.type(text(), 'This financial year{Enter}');
    await screen.findByText('DM REG01 - Diabetes');
    expect(screen.queryByText(/rest of your request is kept/)).toBeNull();
    const [url, options] = adminFetch.mock.calls[1];
    expect(url).toBe('/api/systmone-report');
    expect(JSON.parse(options.body)).toEqual({ unit: 'practice', turns: [
      { text: first, answerTo: null }, { text: 'This financial year', answerTo: 'period', about: 'diabetes' },
    ] });
    expect(button('Download .rpt')).toBeTruthy();
    expect(button('Download full pack')).toBeTruthy();
    expect(screen.queryByText(/Estimated AI cost|£0\.|2\.20p|Import unverified|Compare Report Information/)).toBeNull();
    await user.click(button('New report'));
    expect(screen.queryByText('Download .rpt')).toBeNull();
    expect(screen.queryByText(first, { selector: '.rm-user' })).toBeNull();
  });

  it('blocks typical identifiers locally, handles expiry and offers only manual files for a hub', async () => {
    const user = userEvent.setup();
    const expired = vi.fn();
    render(<ReportChat onExpired={expired} />);
    await user.type(text(), 'NHS number 9999999999{Enter}');
    expect(screen.getByRole('alert').textContent).toMatch(/anonymous/);
    expect(adminFetch).not.toHaveBeenCalled();
    await user.clear(text());
    await user.selectOptions(screen.getByRole('combobox'), 'hub');
    adminFetch.mockResolvedValueOnce(Response.json({ report: { ...report, rpt: null, manifest: { ...report.manifest, report_file: null } } }))
      .mockResolvedValueOnce(Response.json({}, { status: 403 }));
    await user.type(text(), 'Diabetes register{Enter}');
    await screen.findByText('Download manual pack');
    expect(screen.queryByText('Download .rpt')).toBeNull();
    await user.type(text(), 'Include age 25 and over{Enter}');
    expect(expired).toHaveBeenCalledOnce();
  });

  it('cancels an in-flight request on reset and discards late replies', async () => {
    let finish;
    const user = userEvent.setup();
    adminFetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    render(<ReportChat />);
    await user.type(text(), 'COPD register{Enter}');
    await user.click(button('New report'));
    expect(adminFetch.mock.calls[0][1].signal.aborted).toBe(true);
    await act(async () => finish(Response.json({ report })));
    expect(screen.queryByText('Download .rpt')).toBeNull();
    expect(text().value).toBe('');
  });
});

describe('OpenCodelists in report chat', () => {
  const list = {
    name: 'Example selection', owner: 'example', version: 'deadbeef', tag: 'test',
    url: 'https://www.opencodelists.org/codelist/example/test/deadbeef/',
    tagged: 'https://www.opencodelists.org/codelist/example/test/test/',
    sha256: 'a'.repeat(64), count: 2, rows: [['Aq0..', 'Term one'], ['AQ0..', 'Term two']],
  };

  async function open(user) {
    adminFetch.mockResolvedValueOnce(Response.json({ lists: [list] })).mockResolvedValueOnce(Response.json({ list }));
    render(<ReportChat />);
    await user.click(button(/Add CTV3/));
    const search = await screen.findByRole('searchbox');
    await user.type(search, 'no results');
    expect(screen.queryByText(list.name)).toBeNull();
    await user.clear(search);
    await user.type(search, 'example');
    expect(adminFetch).toHaveBeenCalledTimes(1);
    await user.click(button(/Example selection/));
    await screen.findByText('Term two');
  }

  it('keeps searching local and sends only the version, digest, subset and role with each turn', async () => {
    const user = userEvent.setup();
    await open(user);
    expect(screen.getByRole('checkbox', { name: /Term one/ }).checked).toBe(true);
    expect(screen.getByRole('checkbox', { name: /Term two/ }).checked).toBe(true);
    await user.click(button('Deselect all'));
    expect(button(/Attach 0/).disabled).toBe(true);
    await user.click(button('Select all'));
    expect(button(/Attach 2/).disabled).toBe(false);
    await user.click(button('Deselect all'));
    expect(button(/Attach 0/).disabled).toBe(true);
    await user.click(screen.getByRole('checkbox', { name: /Term two/ }));
    await user.selectOptions(screen.getByLabelText(/Role in report/), 'exclude');
    await user.click(button('Attach 1 exact code'));
    expect(text().value).toMatch(/no code from the attached list/);
    adminFetch.mockResolvedValueOnce(Response.json({ ask: 'period', question: 'Which period?' }))
      .mockResolvedValueOnce(Response.json({ report }));
    await user.click(button('Send request'));
    await screen.findByText('Which period?');
    await user.type(text(), 'Last 6 months{Enter}');
    await screen.findByText('DM REG01 - Diabetes');
    const bodies = adminFetch.mock.calls.map(([, options]) => JSON.parse(options.body));
    expect(bodies[0]).toEqual({ lookup: 'catalogue' });
    expect(bodies[1]).toEqual({ lookup: 'review', version: list.version });
    for (const body of bodies.slice(2)) {
      expect(body.attachment).toEqual({ version: list.version, sha256: list.sha256, role: 'exclude', only: ['AQ0..'] });
      expect(JSON.stringify(body)).not.toContain('Term two');
    }
    await user.click(button('New report'));
    expect(screen.queryByText(/Exclude · Example selection/)).toBeNull();
    expect(text().value).toBe('');
  });

  it('does not turn a text filter into a subset and removes a pending attachment without losing a draft', async () => {
    const user = userEvent.setup();
    await open(user);
    await user.type(text(), 'A report draft');
    expect(button('Send request').disabled).toBe(true);
    await user.type(screen.getByRole('searchbox'), 'term two');
    expect(screen.queryByText('Term one')).toBeNull();
    await user.click(button('Attach 2 exact codes'));
    await user.click(button('Remove list'));
    expect(text().value).toBe('A report draft');
    expect(button('Send request').disabled).toBe(false);
  });

  it('fails closed on expired admin access and keeps lookup failures out of chat', async () => {
    const user = userEvent.setup();
    const expired = vi.fn();
    adminFetch.mockResolvedValueOnce(Response.json({ error: 'Retry shortly' }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({}, { status: 403 }));
    render(<ReportChat onExpired={expired} />);
    await user.click(button(/Add CTV3/));
    await screen.findByText('Retry shortly');
    await user.click(button('Try again'));
    expect(expired).toHaveBeenCalledTimes(1);
    expect(text().value).toBe('');
  });
});

describe('Individual clinical terms', () => {
  const terms = { edition: 'r1', variants: ['abdominal pain', 'epigastric pain'], total: 3, rows: [
    { code: 'Ab1..', term: 'Abdominal pain', source: 'CTV3' },
    { code: 'Ab3..', term: 'Epigastric pain', source: 'CTV3' },
    { code: 'Ya1..', term: 'No abdominal pain', source: 'TPP', warning: 'Check negation or resolution' },
  ] };
  const item = { name: 'stomach pain', role: 'include', detail: 'any matching code, last 12 months', results: terms };
  const review = { ticket: 'example-ticket', items: [item] };
  const checkbox = name => screen.getByRole('checkbox', { name });
  const posted = index => JSON.parse(adminFetch.mock.calls[index][1].body);

  it('selects all suggested codes and supports bulk, individual and flagged removal before confirmation', async () => {
    const user = userEvent.setup();
    adminFetch.mockResolvedValueOnce(Response.json({ review, usage: { gbp: 0.02 } }))
      .mockResolvedValueOnce(Response.json({ report }));
    render(<ReportChat />);
    await user.type(text(), 'Dementia and stomach pain{Enter}');
    await screen.findByText('Review clinical terms');
    expect(screen.getByText('Check negation or resolution')).toBeTruthy();
    expect(checkbox(/Ab1/).checked).toBe(true);
    expect(checkbox(/Ab3/).checked).toBe(true);
    expect(checkbox(/Ya1/).checked).toBe(true);
    expect(button('Build with selected codes').disabled).toBe(false);
    expect(checkbox('Deducted').disabled || checkbox('Deducted').matches(':disabled')).toBe(true);
    await user.click(button('Deselect all'));
    expect(button('Build with selected codes').disabled).toBe(true);
    expect(checkbox(/Ab1/).checked).toBe(false);
    expect(checkbox(/Use a placeholder/).checked).toBe(false);
    await user.click(button('Select all'));
    expect(checkbox(/Ab3/).checked).toBe(true);
    await user.click(checkbox(/Ya1/));
    await user.click(checkbox(/Ya1/));
    await user.click(button('Deselect flagged'));
    expect(screen.getByText(/2 selected/)).toBeTruthy();
    expect(screen.queryByText(/Use a placeholder/)).toBeNull();
    await user.click(button('Build with selected codes'));
    await screen.findByText('Download .rpt');
    expect(posted(1)).toEqual({ ...posted(0), confirm: {
      ticket: review.ticket, picks: [{ edition: 'r1', codes: ['Ab1..', 'Ab3..'] }],
    } });
    expect(screen.queryByText('Review clinical terms')).toBeNull();
    expect(screen.queryByText(/Estimated AI cost|Import unverified/)).toBeNull();
  });

  it('retains missing groups with explicit consent and unmistakable incomplete downloads', async () => {
    const user = userEvent.setup();
    const missing = { ...item, name: 'another term', role: 'exclude', results: { ...terms, rows: [], total: 0 } };
    adminFetch.mockResolvedValueOnce(Response.json({ review: { ...review, items: [item, missing] } }))
      .mockResolvedValueOnce(Response.json({ report: { ...report,
        completion: ['PH01 - PLACEHOLDER - Complete in SystmOne Code Browser - another term'] } }));
    render(<ReportChat />);
    await user.type(text(), 'Stomach pain excluding another term{Enter}');
    await screen.findByText(/No matches/);
    expect(checkbox(/Use a placeholder for another term/).checked).toBe(true);
    expect(screen.getByText(/Keep the joins unchanged/)).toBeTruthy();
    await user.click(button('Deselect all'));
    expect(button('Build incomplete draft').disabled).toBe(true);
    await user.click(checkbox(/Ab1/));
    await user.click(button('Build incomplete draft'));
    await screen.findByText('Download incomplete .rpt');
    expect(posted(1).confirm.picks).toEqual([{ edition: 'r1', codes: ['Ab1..'] }, { placeholder: true }]);
    expect(screen.getByRole('alert').textContent).toMatch(/INCOMPLETE.*Code Browser/);
    expect(screen.queryByText('Download .rpt')).toBeNull();
  });

  it('keeps manual selections across additional searches and allows direct search without AI', async () => {
    const user = userEvent.setup();
    adminFetch.mockResolvedValueOnce(Response.json({ ...terms, usage: { gbp: 0.002 } }))
      .mockResolvedValueOnce(Response.json({ ...terms, total: 1, rows: [terms.rows[1]], variants: [] }))
      .mockResolvedValueOnce(Response.json({ report }));
    render(<ReportChat />);
    await user.click(button('Find individual codes'));
    await user.type(screen.getByRole('searchbox'), 'stomach pain{Enter}');
    await screen.findByText('AI search variants');
    expect(posted(0)).toEqual({ lookup: 'terms', query: 'stomach pain', expand: true });
    expect(checkbox(/Ab1/).checked).toBe(true);
    expect(screen.queryByText(/Estimated AI cost/)).toBeNull();
    await user.click(button('Deselect flagged'));
    await user.click(checkbox(/Ab3/));
    await user.click(checkbox(/Suggest variants/));
    await user.type(screen.getByRole('searchbox'), 'Ab3..{Enter}');
    await screen.findByText(/1 match ·/);
    expect(posted(1).expand).toBe(false);
    expect(checkbox(/Ab3/).checked).toBe(false);
    await user.click(checkbox(/Ab3/));
    await user.selectOptions(screen.getByLabelText('Role in report'), 'exclude');
    await user.click(button('Attach selected codes'));
    expect(screen.getByText('Exclude · stomach pain')).toBeTruthy();
    await user.click(button('Send request'));
    await screen.findByText('Download .rpt');
    expect(posted(2).attachment).toEqual({ kind: 'individual', label: 'stomach pain', role: 'exclude',
      pick: { edition: 'r1', codes: ['Ab1..', 'Ab3..'] } });
  });
});

describe('Registration status', () => {
  it('starts active only, supports any non-empty subset and clears the old download on a scope change', async () => {
    const user = userEvent.setup();
    const choice = name => screen.getByRole('checkbox', { name });
    adminFetch.mockResolvedValueOnce(Response.json({ report }));
    render(<ReportChat />);
    expect(choice('Active').checked).toBe(true);
    expect(choice('Deceased').checked).toBe(false);
    expect(choice('Deducted').checked).toBe(false);
    await user.type(text(), 'Dementia register');
    await user.click(choice('Active'));
    expect(screen.getByRole('alert').textContent).toMatch(/at least one/);
    expect(button('Send request').disabled).toBe(true);
    await user.click(choice('Deducted'));
    await user.click(choice('Deceased'));
    expect(screen.getByText(/retrospective review/i)).toBeTruthy();
    await user.click(button('Send request'));
    await screen.findByText('Download .rpt');
    expect(JSON.parse(adminFetch.mock.calls[0][1].body).statuses).toEqual(['deducted', 'deceased']);
    await user.click(choice('Active'));
    expect(screen.queryByText('Download .rpt')).toBeNull();
    await user.click(button('New report'));
    expect(choice('Active').checked).toBe(true);
    expect(choice('Deceased').checked).toBe(false);
    expect(choice('Deducted').checked).toBe(false);
  });
});

describe('Report Information', () => {
  const structure = {
    blocks: [
      { title: 'DM REG01', folder: 'CAIP / Review', glue: 'AND', joins: [], lines: [{ text: 'Has a Read code in...', codes: [['C10..', 'Diabetes mellitus'], ['C10E.', '']] }] },
      { title: 'AST EX01', folder: 'CAIP / Review', glue: 'AND', joins: [], lines: [{ text: 'Has a Read code in the AST (Asthma) QOF cluster' }] },
      { title: 'DM LIST01', folder: 'CAIP / Review', glue: 'AND', lines: [{ text: 'Current age > 65 years', note: 'SystmOne counts people who are already 65.' }],
        joins: [{ to: 0, label: 'IN Report 1', tone: 'in' }, { to: 1, label: 'NOT IN Report 2', tone: 'out' }] },
    ],
    roots: [2],
  };
  const blocks = () => screen.getAllByRole('region').filter(el => el.dataset.place).map(el => [el.getAttribute('aria-label'), el.dataset.tone]);

  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
    HTMLDialogElement.prototype.close = function close() { this.open = false; };
  });

  async function build(result) {
    const user = userEvent.setup();
    adminFetch.mockResolvedValueOnce(Response.json({ report: { ...report, ...result } }));
    render(<ReportChat />);
    await user.type(text(), 'Diabetes without asthma{Enter}');
    await screen.findByText('Download .rpt');
    return user;
  }

  it('opens the whole diagram from the finished report, coloured by join, and closes again', async () => {
    const user = await build({ structure });
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.click(button('Generate Report Information'));
    const dialog = screen.getByRole('dialog', { name: 'Report Information: DM REG01 - Diabetes' });
    expect(blocks()).toEqual([['DM LIST01', 'root'], ['DM REG01', 'in'], ['AST EX01', 'out']]);
    expect(within(dialog).getByText('SystmOne counts people who are already 65.')).toBeTruthy();
    await user.click(button('Show 2 codes'));
    expect(within(dialog).getByText('Diabetes mellitus (C10..)')).toBeTruthy();
    expect(within(dialog).getByText('C10E.')).toBeTruthy();
    await user.click(button('Close'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(adminFetch).toHaveBeenCalledOnce();
  });

  it('folds one join, all joins and all information', async () => {
    const user = await build({ structure });
    await user.click(button('Generate Report Information'));
    await user.click(button('Hide joined report AST EX01'));
    expect(blocks().map(([name]) => name)).toEqual(['DM LIST01', 'DM REG01']);
    await user.click(button('Expand All Joins'));
    expect(blocks()).toHaveLength(3);
    await user.click(button('Collapse All Joins'));
    expect(blocks()).toEqual([['DM LIST01', 'root']]);
    await user.click(button('Toggle All Information'));
    expect(screen.queryByText('Current age > 65 years')).toBeNull();
    await user.click(button('Show information for DM LIST01'));
    expect(screen.getByText('Current age > 65 years')).toBeTruthy();
  });

  it('says so when a finished report has no diagram', async () => {
    await build({ structure: null });
    expect(screen.getByText(/diagram isn’t available/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Generate Report Information' })).toBeNull();
  });
});
