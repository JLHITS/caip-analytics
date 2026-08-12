import { describe, expect, it, vi } from 'vitest';

const { trackEvent } = vi.hoisted(() => ({ trackEvent: vi.fn() }));

vi.mock('../src/firebase/config.js', () => ({ trackEvent }));

import { getPracticeAccessAnalyticsIdentity } from '../src/utils/practiceAccessAnalytics.js';

describe('Practice Access anonymous analytics identity', () => {
  it('keeps stable page-lifetime IDs when browser storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Storage is blocked.', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Storage is blocked.', 'SecurityError');
    });

    const first = getPracticeAccessAnalyticsIdentity();
    const second = getPracticeAccessAnalyticsIdentity();

    expect(first).toEqual(second);
    expect(first.visitorId).toMatch(/^visitor_[A-Za-z0-9_-]+$/);
    expect(first.sessionId).toMatch(/^session_[A-Za-z0-9_-]+$/);
    expect(first.visitorId).not.toBe(first.sessionId);
  });
});
