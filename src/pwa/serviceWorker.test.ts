// @vitest-environment node
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';

const source = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8').replace('__KASYNC_BUILD_ID__', 'test-release');

function harness() {
  const stores = new Map<string, Map<string, Response>>();
  const handlers = new Map<string, (event: unknown) => void>();
  const key = (request: Request | string) => typeof request === 'string' ? request : new URL(request.url).pathname;
  const fetch = vi.fn(async (request: Request | string) => new Response(key(request) === '/.vite/manifest.json'
    ? JSON.stringify({ entry: { file: 'assets/app-hash.js', css: ['assets/app-hash.css'] } }) : `release:${key(request)}`));
  const caches = {
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
    open: async (name: string) => {
      let store = stores.get(name);
      if (!store) { store = new Map(); stores.set(name, store); }
      const entries = store;
      return {
        addAll: async (requests: Request[]) => { for (const request of requests) entries.set(key(request), await fetch(request)); },
        add: async (request: Request) => { entries.set(key(request), await fetch(request)); },
        match: async (request: Request | string) => entries.get(key(request))?.clone(),
        put: async (request: Request | string, response: Response) => { entries.set(key(request), response); },
      };
    },
  };
  // Browsers accept same-origin relative Request URLs; Node requires absolute URLs.
  class BrowserRequest extends Request {
    constructor(url: string, options?: RequestInit) { super(new URL(url, 'https://kasync.test'), options); }
  }
  const claim = vi.fn();
  runInNewContext(source, { self: { location: { origin: 'https://kasync.test' }, clients: { claim },
    addEventListener: (name: string, handler: (event: unknown) => void) => handlers.set(name, handler) },
    caches, fetch, Request: BrowserRequest, Response, URL });
  return { stores, caches, fetch, claim,
    lifecycle: async (name: string) => {
      let pending = Promise.resolve();
      handlers.get(name)!({ waitUntil: (promise: Promise<void>) => { pending = promise; } });
      await pending;
    },
    request: async (path: string, navigate = false) => {
      let response: Promise<Response> = Promise.resolve(Response.error());
      const waits: Promise<unknown>[] = [];
      handlers.get('fetch')!({ request: { method: 'GET', url: `https://kasync.test${path}`, mode: navigate ? 'navigate' : 'cors' },
        respondWith: (promise: Promise<Response>) => { response = promise; }, waitUntil: (promise: Promise<unknown>) => waits.push(promise) });
      const result = await response;
      await Promise.all(waits);
      return result;
    },
  };
}

it('precaches the fixed worker, async chunks and model for offline use', async () => {
  const app = harness();
  await app.lifecycle('install');
  const cache = app.stores.get('kasync-shell-test-release')!;
  expect(cache.has('/hand-tracking.worker.js')).toBe(true);
  expect(cache.has('/hand_landmarker.task')).toBe(true);
  expect(cache.has('/assets/app-hash.js')).toBe(true);
  app.fetch.mockRejectedValue(new Error('offline'));
  expect(await (await app.request('/hand-tracking.worker.js')).text()).toBe('release:/hand-tracking.worker.js');
  expect(await (await app.request('/', true)).text()).toBe('release:/index.html');
});

it('keeps navigation and fixed assets on one release and cleans only old app caches', async () => {
  const app = harness();
  app.stores.set('kasync-shell-v2', new Map([['/hand-tracking.worker.js', new Response('stale worker')]]));
  app.stores.set('other-app', new Map());
  await app.lifecycle('install');
  app.fetch.mockResolvedValue(new Response('next release'));
  expect(await (await app.request('/index.html', true)).text()).toBe('release:/index.html');
  expect(await (await app.request('/hand-tracking.worker.js')).text()).toBe('release:/hand-tracking.worker.js');
  await app.lifecycle('activate');
  expect(app.stores.has('kasync-shell-v2')).toBe(false);
  expect(app.stores.has('other-app')).toBe(true);
  expect(app.claim).toHaveBeenCalled();
});

it('rejects an incomplete release instead of installing a shell without tracking assets', async () => {
  const app = harness();
  const fetch = app.fetch.getMockImplementation()!;
  app.fetch.mockImplementation(async request => {
    if (typeof request !== 'string' && new URL(request.url).pathname === '/hand-tracking.worker.js') throw new Error('worker download failed');
    return fetch(request);
  });
  await expect(app.lifecycle('install')).rejects.toThrow('worker download failed');
  expect(app.claim).not.toHaveBeenCalled();
});
