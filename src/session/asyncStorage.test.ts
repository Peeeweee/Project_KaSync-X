// @vitest-environment node
import { beforeEach, afterEach, expect, it, vi } from 'vitest';

beforeEach(() => { vi.resetModules(); vi.useFakeTimers(); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

function storageHarness() {
  const put = vi.fn();
  const transaction = { objectStore: () => ({ put }),
    oncomplete: null as (() => void) | null, onabort: null as (() => void) | null,
    onerror: null as (() => void) | null, error: null,
    abort: vi.fn(() => transaction.onabort?.()),
  };
  const db = { objectStoreNames: { contains: () => true }, close: vi.fn(), transaction: () => transaction };
  const request = { result: db, onsuccess: null as (() => void) | null };
  vi.stubGlobal('indexedDB', { open: vi.fn(() => request) });
  return { put, transaction, request };
}

it('acknowledges a project write only after transaction commit', async () => {
  const app = storageHarness();
  const { writeAsyncProject } = await import('./asyncStorage');
  const session = { meta: { name: 'Commit' } } as Parameters<typeof writeAsyncProject>[0];
  let complete = false;
  const pending = writeAsyncProject(session).then(() => { complete = true; });
  app.request.onsuccess!();
  await Promise.resolve(); await Promise.resolve();
  expect(app.put).toHaveBeenCalledWith(session, 'autosave');
  expect(complete).toBe(false);
  app.transaction.oncomplete!();
  await pending;
  expect(complete).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});

it('aborts stalled writes and propagates storage failures for fallback', async () => {
  const app = storageHarness();
  const { writeAsyncProject } = await import('./asyncStorage');
  const pending = writeAsyncProject({} as Parameters<typeof writeAsyncProject>[0]);
  const rejected = expect(pending).rejects.toThrow('Project write aborted');
  app.request.onsuccess!();
  await vi.advanceTimersByTimeAsync(2500);
  await rejected;
  expect(app.transaction.abort).toHaveBeenCalled();
});

it('cleans up timeout work when structured cloning fails synchronously', async () => {
  const app = storageHarness();
  app.put.mockImplementation(() => { throw new Error('DataCloneError'); });
  const { writeAsyncProject } = await import('./asyncStorage');
  const pending = writeAsyncProject({} as Parameters<typeof writeAsyncProject>[0]);
  const rejected = expect(pending).rejects.toThrow('DataCloneError');
  app.request.onsuccess!();
  await rejected;
  expect(vi.getTimerCount()).toBe(0);
});
