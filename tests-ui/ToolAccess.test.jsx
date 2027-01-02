import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { trackLocalToolEvent } from '../src/utils/localToolAnalytics';
import { REGISTERED, accountServer } from './accountServer';

// Each tool has its own tests. What matters here is who sees it, and when.
const tool = vi.hoisted(() => (name) => ({ default: () => <label>{name} <input /></label> }));
vi.mock('../src/components/qof/QofCompass', () => tool('The QOF tool'));
vi.mock('../src/components/practice-access/PracticeAccessInspector', () => tool('The inspector'));
vi.mock('../src/components/TriageSlotAnalysis', () => tool('The triage tool'));
vi.mock('../src/components/FollowUpAnalysis', () => tool('The follow-up tool'));
vi.mock('../src/components/GSFReport', () => tool('The GSF tool'));
vi.mock('../src/components/NationalDemandCapacity', () => tool('The national dashboard'));
vi.mock('../src/components/comparison', () => ({ PracticeComparison: () => <p>The comparison</p>, ComparisonBuilder: () => null }));
vi.mock('../src/components/ui/SurgeryRunnerDialog', () => ({ default: () => null }));
vi.mock('pdfjs-dist', () => ({ GlobalWorkerOptions: {}, getDocument: vi.fn() }));
vi.mock('../src/firebase/config', () => ({
  trackEvent: vi.fn(), trackDataSourceSelected: vi.fn(), trackTabView: vi.fn(), trackPracticeLookup: vi.fn(), trackDisclaimerAccepted: vi.fn(),
}));
vi.mock('../src/utils/localToolAnalytics', async (original) => ({ ...await original(), trackLocalToolEvent: vi.fn() }));

const PERSON = 'test.person@nhs.net';
const SHARED = { type: 'demand-capacity', config: { surgeryName: 'Shared Surgery', population: 9000 }, processedData: [] };
const answer = (path) => {
  if (path === '/api/site') return Response.json({ news: [], totals: { totalChecks: 1, totalAnalyses: 1 }, latestMonth: 'October 2026' });
  if (path.startsWith('/api/share')) return Response.json(SHARED);
  return Response.json({}, { status: 404 });
};
const open = (path, people = {}, options = {}) => {
  window.history.replaceState(null, '', path);
  const server = accountServer(people, { others: answer, ...options });
  return { ...server, ...render(<App />) };
};
const asked = (path) => fetch.mock.calls.filter(([address]) => address.startsWith(path)).length;
const signedIn = { signedInAs: PERSON };

beforeEach(() => {
  localStorage.setItem('caip-disclaimer-accepted', 'true');
  trackLocalToolEvent.mockClear();
});

describe('Who may use which tool', () => {
  it('opens National Demand & Capacity to everyone', async () => {
    open('/national');
    expect(await screen.findByLabelText('The national dashboard')).toBeTruthy();
    expect(screen.queryByLabelText('NHS.net email address')).toBeNull();
    expect(await screen.findByText('October 2026')).toBeTruthy();
  });

  it.each([
    ['/qof', 'QOF Compass', 'The QOF tool'],
    ['/practice-website-inspector', 'Practice Website Inspector', 'The inspector'],
    ['/triage', 'Triage Analysis', 'The triage tool'],
    ['/local', 'Local Demand & Capacity', 'Import CAIP Data File'],
  ])('asks for a sign-in at %s, and opens it to people who have registered', async (path, name, content) => {
    const { unmount } = open(path);
    expect(await screen.findByRole('heading', { name: `Sign in to use ${name}` })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name })).toBeTruthy();
    expect(screen.queryByText(content, { exact: false })).toBeNull();
    expect(trackLocalToolEvent).not.toHaveBeenCalled();
    unmount();

    open(path, { [PERSON]: REGISTERED }, signedIn);
    expect(await screen.findByText(content, { exact: false })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: `Sign in to use ${name}` })).toBeNull();
    expect(trackLocalToolEvent).toHaveBeenCalledOnce();
  });

  it('signs someone in, registers them the first time, then opens the tool they came for', async () => {
    const user = userEvent.setup();
    const server = open('/');
    await user.click(await screen.findByRole('button', { name: /Follow-up Rates/ }));
    await server.signIn(user, PERSON);

    expect(await screen.findByRole('heading', { name: 'Finish registering' })).toBeTruthy();
    expect(screen.queryByLabelText('The follow-up tool')).toBeNull();
    await user.type(screen.getByLabelText('Full name'), 'Test Person');
    await user.click(screen.getByRole('radio', { name: 'PCN' }));
    await user.type(screen.getByRole('textbox', { name: 'Your PCN' }), 'riverside');
    await user.click(await screen.findByText('RIVERSIDE PCN'));
    await user.click(screen.getByRole('button', { name: 'Register' }));

    expect(await screen.findByLabelText('The follow-up tool')).toBeTruthy();
    expect(server.requests.at(-1)).toEqual({
      action: 'save-details', name: 'Test Person', organisation: { type: 'pcn', code: 'U22222', name: 'RIVERSIDE PCN' },
    });
    expect(trackLocalToolEvent).toHaveBeenCalledOnce();
  });

  it('asks someone who signed in but never registered to do that, or to use another email', async () => {
    const user = userEvent.setup();
    open('/qof', {}, signedIn);
    expect(await screen.findByRole('heading', { name: 'Finish registering' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Use a different email' }));
    expect(await screen.findByRole('heading', { name: 'Sign in to use QOF Compass' })).toBeTruthy();
  });

  it('opens what was shared only once they are signed in', async () => {
    const user = userEvent.setup();
    const server = open('/shared/abc12345', { [PERSON]: REGISTERED });
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in to open this shared dashboard' })).toBeTruthy();
    expect(asked('/api/share')).toBe(0);
    await server.signIn(user, PERSON);
    expect(await screen.findByText('Shared Surgery')).toBeTruthy();
    expect(window.location.pathname).toBe('/dc');
  });

  it('says when what was shared has gone', async () => {
    const user = userEvent.setup();
    open('/shared/gone1234', { [PERSON]: REGISTERED }, {
      ...signedIn,
      others: (path) => (path.startsWith('/api/share') ? Response.json({ error: 'Share link not found. It may have expired or been deleted.' }, { status: 404 }) : answer(path)),
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'This dashboard can’t be opened' })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('It may have expired or been deleted.');
    await user.click(screen.getByRole('button', { name: 'Back to home' }));
    expect(await screen.findByRole('heading', { name: /practice tools/i })).toBeTruthy();
  });

  it('opens a comparison only once they are signed in', async () => {
    const user = userEvent.setup();
    const server = open('/compare/abc12345', { [PERSON]: REGISTERED });
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in to open this comparison' })).toBeTruthy();
    expect(screen.queryByText('The comparison')).toBeNull();
    await server.signIn(user, PERSON);
    expect(await screen.findByText('The comparison')).toBeTruthy();
  });

  it('keeps a tool’s work out of sight if the sign-in ends, and brings it back', async () => {
    const user = userEvent.setup();
    const server = open('/triage', { [PERSON]: REGISTERED }, signedIn);
    await user.type(await screen.findByLabelText('The triage tool'), 'My work');

    // As when they sign out in another tab.
    server.expire();
    document.cookie = 'caip-signed-in=; Path=/; Max-Age=0';
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'caip-account' })); });
    expect(await screen.findByRole('heading', { name: 'Sign in to use Triage Analysis' })).toBeTruthy();
    expect(screen.getByLabelText('The triage tool').closest('.hidden')).toBeTruthy();

    await server.signIn(user, PERSON);
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Sign in to use Triage Analysis' })).toBeNull());
    expect(screen.getByLabelText('The triage tool').value).toBe('My work');
  });
});
