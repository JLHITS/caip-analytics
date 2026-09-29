import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ getDoc: vi.fn(), getDocs: vi.fn(), setDoc: vi.fn() }));
vi.mock('../src/firebase/config', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn(),
  collection: vi.fn(),
  getDoc: mocks.getDoc,
  getDocs: mocks.getDocs,
  setDoc: mocks.setDoc,
  deleteDoc: vi.fn(),
  addDoc: vi.fn(),
  increment: vi.fn(),
  serverTimestamp: vi.fn(),
}));
import {
  listUsageEvents,
  listAnalysisEvents,
  getLifetimeStats,
} from '../src/utils/caipAnalysisStorage';

beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}));
describe('admin analytics reads', () => {
  it('propagates strict event read failures while retaining the default fallback for other callers', async () => {
    mocks.getDocs.mockRejectedValue(new Error('permission-denied'));
    await expect(listUsageEvents({ strict: true })).rejects.toThrow('permission-denied');
    await expect(listAnalysisEvents({ strict: true })).rejects.toThrow('permission-denied');
    await expect(listUsageEvents()).resolves.toEqual([]);
    await expect(listAnalysisEvents()).resolves.toEqual([]);
  });
  it('does not report zero lifetime activity when an admin read fails', async () => {
    mocks.getDoc.mockRejectedValue(new Error('offline'));
    await expect(getLifetimeStats({ strict: true })).rejects.toThrow('offline');
    await expect(getLifetimeStats()).resolves.toEqual({ totalChecks: 0, totalAnalyses: 0 });
  });
  it('also surfaces failures to read the legacy analysis-counter seed in strict mode', async () => {
    mocks.getDoc.mockResolvedValue({ exists: () => true, data: () => ({ totalChecks: 100 }) });
    mocks.getDocs.mockRejectedValue(new Error('seed unavailable'));
    await expect(getLifetimeStats({ strict: true })).rejects.toThrow('seed unavailable');
  });
});
