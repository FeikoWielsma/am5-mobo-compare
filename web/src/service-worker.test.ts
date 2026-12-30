import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('$service-worker', () => ({
  build: ['/_app/immutable/entry/app.js'],
  files: [
    '/favicon.png',
    '/icon-192.png',
    '/manifest.webmanifest',
    '/img/boards/example_board.webp',
    '/img/io/example.webp',
    '/data/boards.json'
  ],
  version: 'test'
}));

beforeEach(() => {
  vi.resetModules();
  vi.unstubAllGlobals();
});

it('pre-caches the app shell without downloading the image collection or data', async () => {
  const listeners = new Map<string, (event: unknown) => void>();
  const addAll = vi.fn(async (_assets: string[]) => {});
  const skipWaiting = vi.fn();

  vi.stubGlobal('self', {
    addEventListener: (name: string, listener: (event: unknown) => void) =>
      listeners.set(name, listener),
    skipWaiting
  });
  vi.stubGlobal('caches', { open: vi.fn(async () => ({ addAll })) });

  const workerModule = './service-worker';
  await import(workerModule);

  let installation: Promise<void> | undefined;
  listeners.get('install')?.({
    waitUntil: (promise: Promise<void>) => {
      installation = promise;
    }
  });
  await installation;

  expect(addAll).toHaveBeenCalledOnce();
  expect(addAll.mock.calls[0][0]).toContain('/_app/immutable/entry/app.js');
  expect(addAll.mock.calls[0][0]).toContain('/favicon.png');
  expect(addAll.mock.calls[0][0]).not.toContain('/img/boards/example_board.webp');
  expect(addAll.mock.calls[0][0]).not.toContain('/img/io/example.webp');
  expect(addAll.mock.calls[0][0]).not.toContain('/data/boards.json');
  expect(skipWaiting).toHaveBeenCalledOnce();
});

it('caches a board image only after the browser requests it', async () => {
  const listeners = new Map<string, (event: unknown) => void>();
  const response = new Response('image');
  const match = vi.fn(async () => undefined);
  const put = vi.fn(async () => {});
  const fetchImage = vi.fn(async () => response);

  vi.stubGlobal('self', {
    addEventListener: (name: string, listener: (event: unknown) => void) =>
      listeners.set(name, listener)
  });
  vi.stubGlobal('caches', { open: vi.fn(async () => ({ match, put })) });
  vi.stubGlobal('fetch', fetchImage);

  const workerModule = './service-worker';
  await import(workerModule);

  expect(fetchImage).not.toHaveBeenCalled();

  const request = new Request('https://example.test/img/boards/example_board.webp');
  let imageResponse: Promise<Response> | undefined;
  listeners.get('fetch')?.({
    request,
    respondWith: (promise: Promise<Response>) => {
      imageResponse = promise;
    }
  });

  expect(await imageResponse).toBe(response);
  expect(fetchImage).toHaveBeenCalledOnce();
  expect(put).toHaveBeenCalledWith(request, expect.any(Response));
});
