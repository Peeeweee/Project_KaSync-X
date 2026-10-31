import { beforeEach, afterEach, expect, it, vi } from 'vitest';

const storage = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn() }));
vi.mock('./asyncStorage', () => ({ readAsyncProject: storage.read, writeAsyncProject: storage.write }));

beforeEach(() => {
  vi.resetModules(); localStorage.clear();
  storage.read.mockReset().mockResolvedValue(null);
  storage.write.mockReset().mockResolvedValue(undefined);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('restores the newest async project and migrates a legacy-only project', async () => {
  const manager = await import('./sessionManager');
  const { useSessionStore } = await import('../store/sessionState');
  const legacy = manager.captureSession('Legacy'); legacy.meta.savedAt = 100;
  const newer = manager.captureSession('Newer'); newer.meta.savedAt = 200;
  localStorage.setItem(manager.SESSION_STORAGE_KEY, JSON.stringify(legacy));
  storage.read.mockResolvedValue(newer);
  expect(await manager.restoreLatestAutosave()).toBe(true);
  expect(useSessionStore.getState().projectName).toBe('Newer');
  expect(useSessionStore.getState().status).toBe('saved');
  await Promise.resolve();
  expect(storage.write).not.toHaveBeenCalled();
  storage.read.mockResolvedValue(null);
  expect(await manager.restoreLatestAutosave()).toBe(true);
  await Promise.resolve(); await Promise.resolve();
  expect(storage.write).toHaveBeenCalledWith(expect.objectContaining({ meta: expect.objectContaining({ name: 'Legacy' }) }));
});

it('keeps a pending newer edit dirty and serializes writes in order', async () => {
  const manager = await import('./sessionManager');
  const { useSessionStore } = await import('../store/sessionState');
  let finish: () => void = () => {};
  storage.write.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
  const stop = manager.startSessionPersistence();
  try {
    useSessionStore.getState().setProjectName('First');
    const first = manager.saveAutosaveAsync();
    await Promise.resolve(); await Promise.resolve();
    useSessionStore.getState().setProjectName('Second');
    finish();
    await first;
    expect(useSessionStore.getState().status).toBe('saving');
    expect(manager.saveAutosave()).toBe(true);
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    expect(storage.write.mock.calls.map(([session]) => session.meta.name)).toEqual(['First', 'Second']);
    expect(JSON.parse(localStorage.getItem(manager.SESSION_STORAGE_KEY)!).meta.name).toBe('Second');
  } finally { stop(); }
});

it('falls back to local storage on async storage failure and flushes a dirty page on exit', async () => {
  const manager = await import('./sessionManager');
  const { useSessionStore } = await import('../store/sessionState');
  storage.write.mockRejectedValue(new Error('Storage unavailable'));
  const stop = manager.startSessionPersistence();
  try {
    useSessionStore.getState().setProjectName('Fallback');
    expect(await manager.saveAutosaveAsync()).toBe(true);
    expect(useSessionStore.getState().status).toBe('saved');
    useSessionStore.getState().setProjectName('Exit edit');
    window.dispatchEvent(new Event('beforeunload'));
    expect(JSON.parse(localStorage.getItem(manager.SESSION_STORAGE_KEY)!).meta.name).toBe('Exit edit');
  } finally { stop(); }
});

it('debounces ordinary saves and waits for an idle slot before snapshotting', async () => {
  vi.useFakeTimers();
  let idle: IdleRequestCallback | undefined;
  vi.stubGlobal('requestIdleCallback', vi.fn((callback: IdleRequestCallback) => { idle = callback; return 1; }));
  vi.stubGlobal('cancelIdleCallback', vi.fn());
  const manager = await import('./sessionManager');
  const { useSessionStore } = await import('../store/sessionState');
  const stop = manager.startSessionPersistence();
  try {
    useSessionStore.getState().setProjectName('Idle save');
    await vi.advanceTimersByTimeAsync(750);
    expect(storage.write).not.toHaveBeenCalled();
    idle!({ didTimeout: false, timeRemaining: () => 10 });
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    expect(storage.write).toHaveBeenCalledTimes(1);
  } finally { stop(); }
});
