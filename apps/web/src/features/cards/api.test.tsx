import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';

import { createQueryClient } from '../../app/queryClient';
import { jsonResponse, problem } from '../../test-utils';
import { useCards, useCreateCard, type NewCard } from './api';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const newCard: NewCard = { mark_id: 'mark-1', written_form: 'could have', heard_form: 'kuduv' };
const count = (remaining: number) => jsonResponse(200, { cards: [], remaining, next_cursor: null });

/** Save a card with the given answer to the count refresh, and count what the save left behind. */
async function saveCard(refresh: () => Promise<Response>) {
  let saved = false;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
    if (init?.method === 'POST') {
      saved = true;
      return jsonResponse(201, { id: 'card-1', audio_status: 'ready' });
    }
    return saved ? refresh() : count(2);
  });
  const client = createQueryClient();
  // Keep React Query's own garbage-collection and staleness timers out of the timer count.
  client.setDefaultOptions({
    queries: { ...client.getDefaultOptions().queries, gcTime: Infinity, staleTime: Infinity },
    mutations: { ...client.getDefaultOptions().mutations, gcTime: Infinity },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result, unmount } = renderHook(
    () => ({ cards: useCards('session-1'), create: useCreateCard('session-1', () => {}) }),
    { wrapper },
  );
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(result.current.cards.data?.remaining).toBe(2);

  const cache = client.getQueryCache();
  const subscribe = cache.subscribe.bind(cache);
  const subscriptions = new Set<symbol>();
  vi.spyOn(cache, 'subscribe').mockImplementation((listener) => {
    const id = Symbol('subscription');
    const unsubscribe = subscribe(listener);
    subscriptions.add(id);
    return () => {
      subscriptions.delete(id);
      unsubscribe();
    };
  });
  act(() => result.current.create.mutate({ body: newCard, key: 'key-1' }));
  await act(() => vi.advanceTimersByTimeAsync(100));
  return { result, unmount, subscriptions };
}

test.each([
  ['succeeds', async () => count(1)],
  ['is refused', async () => problem(404, 'session_not_found', 'No session')],
])('a count refresh that %s leaves no timer or subscription', async (_name, refresh) => {
  const { result, subscriptions } = await saveCard(refresh);
  expect(result.current.create.isPending).toBe(false);
  expect(subscriptions.size).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
});

test('a count refresh that keeps failing leaves only its own retry timer', async () => {
  const { result, subscriptions } = await saveCard(async () =>
    problem(503, 'unavailable', 'Cards unavailable'),
  );
  expect(result.current.create.isPending).toBe(false);
  expect(subscriptions.size).toBe(0);
  expect(vi.getTimerCount()).toBe(1); // React Query's retry delay
});

test.each([
  ['on screen', false],
  ['after leaving the screen', true],
])('a hanging count refresh is cleaned up after 5 s, %s', async (_name, leave) => {
  const { result, unmount, subscriptions } = await saveCard(() => new Promise(() => {}));
  expect(result.current.create.isPending).toBe(true);
  expect(subscriptions.size).toBe(1);
  if (leave) unmount();
  await act(() => vi.advanceTimersByTimeAsync(5000));
  if (!leave) expect(result.current.create.isPending).toBe(false);
  expect(subscriptions.size).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
});
