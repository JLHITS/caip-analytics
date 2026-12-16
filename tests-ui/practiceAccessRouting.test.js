import { describe, expect, it } from 'vitest';

import {
  canEnterPracticeAccessRoute,
  isPracticeAccessRoute,
  normalizeRoutePath,
} from '../src/utils/practiceAccessRouting.js';

describe('Practice Website Inspector routing', () => {
  it('normalizes trailing slashes and recognises the new address and both old ones', () => {
    expect(isPracticeAccessRoute('/practice-website-inspector/')).toBe(true);
    expect(normalizeRoutePath('/practice-access///')).toBe('/practice-access');
    expect(isPracticeAccessRoute('/practice-access/')).toBe(true);
    expect(isPracticeAccessRoute('/ACCESS-INSPECTOR/')).toBe(true);
    expect(isPracticeAccessRoute('/national/')).toBe(false);
  });

  it('requires disclaimer acceptance before a deep link can enter the inspector', () => {
    expect(canEnterPracticeAccessRoute('/practice-access/', false)).toBe(false);
    expect(canEnterPracticeAccessRoute('/practice-access/', true)).toBe(true);
    expect(canEnterPracticeAccessRoute('/national', true)).toBe(false);
  });
});
