import {
  hashKey,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { api } from '../../api/client';
import type { components } from '../../api/schema';
import { POLL_INTERVAL_MS } from '../../events/useLiveEvents';
import { sessionKey, SESSIONS_LIST_KEY } from '../session/api';
import { LIBRARY_KEY } from '../library/useLibrary';

export type Card = components['schemas']['Card'];
export type NewCard = components['schemas']['NewCard'];
export type CardSuggestion = components['schemas']['CardSuggestion'];
type CardList = components['schemas']['CardList'];
export const cardsKey = (id: string) => ['cards', id] as const;
export function useCards(id: string) {
  return useQuery({
    queryKey: cardsKey(id),
    refetchInterval: (query) =>
      query.state.data?.cards.some((card) => card.audio_status === 'pending') ? 1000 : false,
    queryFn: () =>
      api<components['schemas']['CardList']>(`/cards?session_id=${encodeURIComponent(id)}`),
  });
}
export const suggestionsKey = (id: string) => ['card-suggestions', id] as const;
/** FR-CA-4: marks ordered with likely connected speech first; the screen works without it. */
export function useCardSuggestions(id: string) {
  return useQuery({
    queryKey: suggestionsKey(id),
    retry: false,
    // Marks are fixed once Transcript is done and earlier sessions are older still.
    staleTime: 5 * 60_000,
    queryFn: () =>
      api<components['schemas']['CardSuggestions']>(
        `/sessions/${encodeURIComponent(id)}/cards/suggestions`,
      ),
  });
}
/**
 * How long a save waits for the count refresh. While live events are down the refresh is
 * restarted every POLL_INTERVAL_MS, so a read slower than that may never finish or fail.
 */
const REFRESH_WAIT_MS = POLL_INTERVAL_MS;
/**
 * Refresh the saved cards. Resolves when the read succeeds or first fails, or after
 * REFRESH_WAIT_MS. The read itself carries on. Ending the wait early is safe: the confirmed
 * write has already updated the count, and the server enforces the two-card limit.
 */
function refreshCards(client: QueryClient, id: string): Promise<void> {
  const queryKey = cardsKey(id);
  const queryHash = hashKey(queryKey);
  return new Promise((resolve) => {
    const unsubscribe = client.getQueryCache().subscribe((event) => {
      if (
        event.type === 'updated' &&
        event.query.queryHash === queryHash &&
        event.action.type === 'failed'
      ) {
        settle();
      }
    });
    const timer = setTimeout(settle, REFRESH_WAIT_MS);
    function settle() {
      clearTimeout(timer);
      unsubscribe();
      resolve();
    }
    void client.invalidateQueries({ queryKey }).then(settle);
  });
}
export function useCreateCard(id: string, onCreated: () => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ body, key }: { body: NewCard; key: string }) =>
      api<Card>(`/sessions/${id}/cards`, {
        method: 'POST',
        body,
        headers: { 'Idempotency-Key': key },
      }),
    onSuccess: (card) => {
      // A confirmed write stays visible even if the following read fails.
      // A replay may already be present after a lost response and refetch.
      client.setQueryData<CardList>(cardsKey(id), (previous) => {
        if (!previous || previous.cards.some((saved) => saved.id === card.id)) return previous;
        return {
          ...previous,
          cards: [card, ...previous.cards],
          remaining:
            previous.remaining == null ? previous.remaining : Math.max(0, previous.remaining - 1),
        };
      });
      onCreated();
      return refreshCards(client, id);
    },
    onError: () => {
      void client.invalidateQueries({ queryKey: cardsKey(id) });
      void client.invalidateQueries({ queryKey: sessionKey(id) });
    },
  });
}
export function useDeleteCard(id: string, onDeleted: () => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (card: string) => api<void>(`/cards/${card}`, { method: 'DELETE' }),
    onSuccess: (_data, cardId) => {
      // Remove the opener before closing its dialog, so focus falls back to main.
      client.setQueryData<CardList>(cardsKey(id), (previous) => {
        if (!previous || !previous.cards.some((saved) => saved.id === cardId)) return previous;
        return {
          ...previous,
          cards: previous.cards.filter((saved) => saved.id !== cardId),
          remaining: previous.remaining == null ? previous.remaining : previous.remaining + 1,
        };
      });
      onDeleted();
      void client.invalidateQueries({ queryKey: cardsKey(id) });
    },
    onError: () => {
      void client.invalidateQueries({ queryKey: cardsKey(id) });
    },
  });
}
export function useFinishCards(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api<void>(`/sessions/${id}/cards/complete`, {
        method: 'POST',
        headers: { 'Idempotency-Key': `cards-complete-${id}` },
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: sessionKey(id) });
      void client.invalidateQueries({ queryKey: SESSIONS_LIST_KEY });
      void client.invalidateQueries({ queryKey: LIBRARY_KEY });
    },
    onError: () => {
      void client.invalidateQueries({ queryKey: sessionKey(id) });
    },
  });
}

export function useRetryCardAudio(sessionId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/cards/${id}/audio/retry`, { method: 'POST' }),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: cardsKey(sessionId) });
    },
  });
}
