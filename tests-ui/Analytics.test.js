import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAnalytics, isSupported, logEvent } from 'firebase/analytics';

vi.mock('firebase/app', () => ({ initializeApp: (options) => ({ options }) }));
vi.mock('firebase/analytics', () => ({
  getAnalytics: vi.fn((app) => ({ app })), isSupported: vi.fn(async () => true), logEvent: vi.fn(),
}));

const sent = () => logEvent.mock.calls.map(([, name, params]) => [name, params]);
const settled = () => new Promise((resolve) => { setTimeout(resolve); });
const open = () => import('../src/firebase/config');

beforeEach(() => vi.resetModules());
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('Google Analytics', () => {
  it('starts without a measurement ID, as in production, and sends what happened before it was ready', async () => {
    vi.stubEnv('VITE_FIREBASE_APP_ID', 'an-app');
    const { trackEvent, trackTabView } = await open();
    trackEvent('early', { order: 1 });
    await settled();
    trackTabView('triage');
    expect(getAnalytics.mock.calls[0][0].options.appId).toBe('an-app');
    expect(sent()).toEqual([['early', { order: 1 }], ['tab_view', { tab: 'triage', sub_tab: null }]]);
  });

  it('stays off without settings, or where the browser does not allow it', async () => {
    vi.stubEnv('VITE_FIREBASE_APP_ID', '');
    (await open()).trackEvent('one');
    await settled();

    vi.resetModules();
    vi.stubEnv('VITE_FIREBASE_APP_ID', 'an-app');
    for (const answer of [async () => false, async () => { throw new Error('No storage.'); }]) {
      isSupported.mockImplementationOnce(answer);
      vi.resetModules();
      const { trackEvent } = await open();
      trackEvent('two');
      await settled();
      trackEvent('three');
    }
    expect(getAnalytics).not.toHaveBeenCalled();
    expect(sent()).toEqual([]);
  });
});
