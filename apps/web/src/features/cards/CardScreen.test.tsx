import { act, fireEvent, screen, within, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { useMarks } from '../review/api';
import { jsonResponse, problem, renderWithProviders } from '../../test-utils';
import { sessionFixture } from '../session/fixtures';
import { mockRoutes } from '../session/testApi';
import { CardScreen } from './CardScreen';

const session = sessionFixture({ done: 2 });
const mark = {
  id: 'mark-1',
  session_id: session.id,
  word_from: 0,
  word_to: 1,
  at_ms: 11000,
  note: null,
  source: 'manual',
  status: 'confirmed',
  created_at: '2026-10-23T00:00:00Z',
};
const card = {
  audio_status: 'ready' as string,
  id: 'card-1',
  session_id: session.id,
  slot: 1,
  mark_id: mark.id,
  written_form: 'could have',
  heard_form: 'kuduv',
  at_ms: 11000,
  content_id: session.content_id,
  source_url: '/contents/clip-1?at_ms=11000',
  created_at: '2026-10-23T00:00:00Z',
};
const path = `/sessions/${session.id}/cards`;
const listPath = `/cards?session_id=${session.id}`;
beforeEach(() => vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {}));
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
function fillHeard(value: string) {
  fireEvent.change(screen.getByRole('textbox', { name: 'Heard form' }), { target: { value } });
}
function setup(
  cards = [] as (typeof card)[],
  extraRoutes: Parameters<typeof mockRoutes>[0] = {},
  retry = false,
) {
  const saved = [...cards];
  const routes = mockRoutes({
    [`GET /sessions/${session.id}/marks`]: jsonResponse(200, { marks: [mark] }),
    [`GET /sessions/${session.id}/transcript`]: jsonResponse(200, {
      lines: [
        {
          words: [
            { index: 0, text: 'could' },
            { index: 1, text: 'have' },
          ],
        },
      ],
    }),
    [`GET ${listPath}`]: () =>
      jsonResponse(200, { cards: saved, remaining: 2 - saved.length, next_cursor: null }),
    [`POST ${path}`]: ({ body }) => {
      const added = { ...card, ...(body as object), id: `card-${saved.length + 1}` };
      saved.push(added);
      return jsonResponse(201, added);
    },
    'DELETE /cards/card-1': () => {
      saved.splice(0, 1);
      return new Response(null, { status: 204 });
    },
    [`POST ${path}/complete`]: new Response(null, { status: 204 }),
    [`POST /sessions/${session.id}/steps/card/skip`]: jsonResponse(
      200,
      sessionFixture({ done: 3, skipped: ['card'] }),
    ),
    ...extraRoutes,
  });
  const rendered = renderWithProviders(
    <CardScreen session={session} progress={<p>Progress</p>} />,
    { retry },
  );
  return { ...rendered, ...routes };
}

test('blocksThirdCardWithoutDefinition and deletion frees its slot (AT-5, D14)', async () => {
  const { calls } = setup();
  await screen.findByRole('option', { name: /could have/ });
  fireEvent.change(screen.getByRole('combobox', { name: 'Marked phrase' }), {
    target: { value: mark.id },
  });
  expect(screen.getByRole('textbox', { name: 'Written form' })).toHaveValue('could have');
  expect(screen.queryByLabelText(/definition|translation/i)).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole('textbox', { name: 'Heard form' }), {
    target: { value: 'kuduv' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
  await screen.findByText('1 left');
  fireEvent.change(screen.getByRole('textbox', { name: 'Heard form' }), {
    target: { value: 'kuduv' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
  await screen.findByText('0 left');
  expect(screen.getByRole('button', { name: 'Save card' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
  expect(calls.filter((c) => c.method === 'POST' && c.path === path)).toHaveLength(2);
  fireEvent.click(screen.getAllByRole('button', { name: /Delete card/ })[0]);
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByRole('button', { name: 'Keep card' })).toHaveFocus();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete card' }));
  await screen.findByText('1 left');
  expect(screen.getByRole('link', { name: /Source at 00:11/ })).toHaveAttribute(
    'href',
    card.source_url,
  );
});

test('creates a card and completes the step', async () => {
  const { calls } = setup();
  await screen.findByRole('option', { name: /could have/ });
  fireEvent.change(screen.getByRole('combobox'), { target: { value: mark.id } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Heard form' }), {
    target: { value: 'kuduv' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
  await screen.findByText('1 left');
  fireEvent.click(screen.getByRole('button', { name: 'Finish Card' }));
  await waitFor(() => expect(calls.some((c) => c.path.endsWith('/cards/complete'))).toBe(true));
});

test('forms expose the 1 to 100 character limits', async () => {
  setup();
  await screen.findByRole('option', { name: /could have/ });
  for (const name of ['Written form', 'Heard form']) {
    const field = screen.getByRole('textbox', { name });
    expect(field).toBeRequired();
    expect(field).toHaveAttribute('maxlength', '100');
    expect(field).toHaveAttribute('minlength', '1');
  }
});

test('skip asks for confirmation and Escape returns focus', async () => {
  const { calls } = setup();
  const skip = await screen.findByRole('button', { name: 'Skip Card' });
  skip.focus();
  fireEvent.click(skip);
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  await waitFor(() => expect(skip).toHaveFocus());
  expect(calls.some((c) => c.path.includes('/skip'))).toBe(false);
  skip.focus();
  fireEvent.click(skip);
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Skip Card' }));
  await waitFor(() => expect(calls.some((c) => c.path.includes('/skip'))).toBe(true));
});

test('a refused create keeps the forms and refreshes the count', async () => {
  setup();
  await screen.findByRole('option', { name: /could have/ });
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    if (init?.method === 'POST')
      return problem(409, 'card_limit_reached', 'This session already has two cards.');
    if (String(input).includes('/cards?'))
      return jsonResponse(200, {
        cards: [card, { ...card, id: 'card-2' }],
        remaining: 0,
        next_cursor: null,
      });
    return jsonResponse(200, {});
  });
  fireEvent.change(screen.getByRole('combobox'), { target: { value: mark.id } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Heard form' }), {
    target: { value: 'kuduv' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('This session already has two cards.');
  expect(screen.getByRole('textbox', { name: 'Heard form' })).toHaveValue('kuduv');
  await screen.findByText('0 left');
});

test('save remains blocked while the authoritative count refreshes', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { calls } = setup();
  await screen.findByRole('option', { name: /could have/ });
  await screen.findByText('2 left');
  const original = vi.mocked(fetch).getMockImplementation()!;
  let release!: (response: Response) => void;
  const pendingList = new Promise<Response>((resolve) => {
    release = resolve;
  });
  vi.mocked(fetch).mockImplementation(async (input, init) =>
    String(input).includes('/cards?') ? pendingList : original(input, init),
  );
  fireEvent.change(screen.getByRole('combobox'), { target: { value: mark.id } });
  fillHeard('kuduv');
  fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
  // A slot is still free, so only the unfinished refresh can block the next save.
  await screen.findByText('1 left');
  await act(() => vi.advanceTimersByTimeAsync(1000));
  const save = screen.getByRole('button', { name: 'Saving…' });
  expect(save).toHaveAttribute('aria-disabled', 'true');
  fillHeard('another sound');
  fireEvent.click(save);
  expect(calls.filter((call) => call.method === 'POST' && call.path === path)).toHaveLength(1);
  release(jsonResponse(200, { cards: [card], remaining: 1, next_cursor: null }));
  expect(await screen.findByRole('button', { name: 'Save card' })).toHaveAttribute(
    'aria-disabled',
    'false',
  );
});

test('a saved card stops showing Saving when restarted count reads hang', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { calls, queryClient } = setup([], {}, true);
  await screen.findByRole('option', { name: /could have/ });
  await screen.findByText('2 left');
  const original = vi.mocked(fetch).getMockImplementation()!;
  let reads = 0;
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    if (!String(input).includes('/cards?')) return original(input, init);
    reads += 1;
    return new Promise<Response>(() => {});
  });
  const posts = () => calls.filter((call) => call.method === 'POST' && call.path === path);
  // What useLiveEvents does on each reconnect, faster than any read can finish or fail.
  const reconnects = async () => {
    for (let elapsed = 0; elapsed < 6000; elapsed += 1000) {
      await act(async () => {
        void queryClient.invalidateQueries({ queryKey: ['cards'] });
        await vi.advanceTimersByTimeAsync(1000);
      });
    }
  };
  fireEvent.change(screen.getByRole('combobox'), { target: { value: mark.id } });
  fillHeard('kuduv');
  fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
  await screen.findByText('1 left');
  await reconnects();
  expect(reads).toBeGreaterThan(5);
  expect(screen.getByRole('button', { name: 'Save card' })).toHaveAttribute(
    'aria-disabled',
    'false',
  );
  // Without a confirmed count, the two-card limit still holds.
  fillHeard('another sound');
  fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
  await screen.findByText('0 left');
  await reconnects();
  const save = screen.getByRole('button', { name: 'Save card' });
  expect(save).toHaveAttribute('aria-disabled', 'true');
  fillHeard('a third sound');
  fireEvent.click(save);
  expect(posts()).toHaveLength(2);
});

test('a failed count refresh after the second save still blocks a third card', async () => {
  const { calls } = setup([card]);
  await screen.findByRole('option', { name: /could have/ });
  await screen.findByText('1 left');
  const original = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    if (String(input).includes('/cards?')) return problem(503, 'unavailable', 'Cards unavailable');
    return original(input, init);
  });
  fireEvent.change(screen.getByRole('combobox'), { target: { value: mark.id } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Heard form' }), {
    target: { value: 'kuduv' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
  await screen.findByText('Cards unavailable');
  expect(screen.getByText('0 left')).toBeVisible();
  const save = screen.getByRole('button', { name: 'Save card' });
  expect(save).toHaveAttribute('aria-disabled', 'true');
  fireEvent.change(screen.getByRole('textbox', { name: 'Heard form' }), {
    target: { value: 'another sound' },
  });
  fireEvent.click(save);
  expect(calls.filter((call) => call.method === 'POST' && call.path === path)).toHaveLength(1);
});

test('a saved card stops showing Saving once the count refresh first fails', async () => {
  // Reconnecting live events restart the refresh, so its retries may never settle.
  setup([], {}, true);
  await screen.findByRole('option', { name: /could have/ });
  await screen.findByText('2 left');
  const original = vi.mocked(fetch).getMockImplementation()!;
  let reads = 0;
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    if (!String(input).includes('/cards?')) return original(input, init);
    reads += 1;
    return reads === 1
      ? problem(503, 'unavailable', 'Cards unavailable')
      : new Promise<Response>(() => {});
  });
  fireEvent.change(screen.getByRole('combobox'), { target: { value: mark.id } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Heard form' }), {
    target: { value: 'kuduv' },
  });
  const form = screen.getByRole('combobox').closest('form')!;
  fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
  await screen.findByText('1 left');
  await waitFor(() => expect(reads).toBe(2), { timeout: 3000 });
  expect(form).toHaveAttribute('aria-busy', 'false');
  expect(screen.getByRole('button', { name: 'Save card' })).toBeVisible();
});

test('a replay after a lost response does not consume another cached slot', async () => {
  setup();
  await screen.findByRole('option', { name: /could have/ });
  const original = vi.mocked(fetch).getMockImplementation()!;
  const keys: string[] = [];
  let saved = card;
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    if (init?.method === 'POST') {
      keys.push((init.headers as Record<string, string>)['Idempotency-Key']);
      if (keys.length === 1) {
        saved = await (await original(input, init)).json();
        throw new TypeError('Response lost');
      }
      return jsonResponse(201, saved);
    }
    if (keys.length === 2 && String(input).includes('/cards?'))
      return problem(503, 'unavailable', 'Cards unavailable');
    return original(input, init);
  });
  fireEvent.change(screen.getByRole('combobox'), { target: { value: mark.id } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Heard form' }), {
    target: { value: 'kuduv' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
  await screen.findByText('1 left');
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
  await screen.findByText('Cards unavailable');
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBe(keys[0]);
  expect(screen.getByText('1 left')).toBeVisible();
  expect(
    within(screen.getByRole('list', { name: 'Saved cards' })).getAllByRole('listitem'),
  ).toHaveLength(1);
  expect(screen.getByRole('button', { name: 'Save card' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
});

test('an uncertain save stays blocked until the failed list read recovers', async () => {
  const { calls } = setup([card]);
  await screen.findByRole('option', { name: /could have/ });
  await screen.findByText('1 left');
  const original = vi.mocked(fetch).getMockImplementation()!;
  let unavailable = true;
  let writes = 0;
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    if (init?.method === 'POST') {
      writes++;
      throw new TypeError('Response lost');
    }
    if (unavailable && String(input).includes('/cards?'))
      return problem(503, 'unavailable', 'Cards unavailable');
    return original(input, init);
  });
  fireEvent.change(screen.getByRole('combobox'), { target: { value: mark.id } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Heard form' }), {
    target: { value: 'kuduv' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
  await screen.findByText('Cards unavailable');
  const save = screen.getByRole('button', { name: 'Save card' });
  expect(save).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(save);
  expect(writes).toBe(1);
  unavailable = false;
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(save).toHaveAttribute('aria-disabled', 'false'));
  expect(calls.filter((call) => call.path === listPath)).toHaveLength(2);
  expect(screen.getByRole('textbox', { name: 'Heard form' })).toHaveValue('kuduv');
});

// #98: Transcript reads the marks once and then keeps its own working copy, so the cached
// read is the list as Transcript opened. Card opens in the same render that closes
// Transcript, and must still show the marks made since.
test('card_lists_marks_made_in_transcript_when_it_replaces_transcript', async () => {
  let saved: (typeof mark)[] = [];
  mockRoutes({
    [`GET /sessions/${session.id}/marks`]: () => jsonResponse(200, { marks: saved }),
    [`GET /sessions/${session.id}/transcript`]: jsonResponse(200, {
      lines: [
        {
          words: [
            { index: 0, text: 'could' },
            { index: 1, text: 'have' },
          ],
        },
      ],
    }),
    [`GET ${listPath}`]: jsonResponse(200, { cards: [], remaining: 2, next_cursor: null }),
  });
  function TranscriptStandIn() {
    const marks = useMarks(session.id);
    return <p>{marks.data ? `Transcript with ${marks.data.marks.length} saved marks` : '…'}</p>;
  }
  function Step({ open }: { open: 'transcript' | 'card' }) {
    return open === 'transcript' ? (
      <TranscriptStandIn />
    ) : (
      <CardScreen session={session} progress={null} />
    );
  }
  let setOpen: (open: 'transcript' | 'card') => void = () => undefined;
  function Plan() {
    const [open, set] = useState<'transcript' | 'card'>('transcript');
    setOpen = set;
    return <Step open={open} />;
  }
  renderWithProviders(<Plan />);
  await screen.findByText('Transcript with 0 saved marks');
  saved = [mark]; // the learner marks a phrase; Transcript keeps it locally and saves it
  act(() => setOpen('card'));
  expect(await screen.findByRole('option', { name: /could have/ })).toBeInTheDocument();
  expect(screen.queryByText(/No marks in this session/)).not.toBeInTheDocument();
});

test('empty marks and unavailable transcript still allow finishing', async () => {
  mockRoutes({
    [`GET /sessions/${session.id}/marks`]: jsonResponse(200, { marks: [] }),
    [`GET /sessions/${session.id}/transcript`]: problem(409, 'transcript_failed', 'Unavailable'),
    [`GET ${listPath}`]: jsonResponse(200, { cards: [], remaining: 2, next_cursor: null }),
  });
  renderWithProviders(<CardScreen session={session} progress={null} />);
  expect(await screen.findByText(/No marks in this session/)).toBeVisible();
  expect(await screen.findByText(/marked words are unavailable/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Finish Card' })).toHaveAttribute(
    'aria-disabled',
    'false',
  );
});

test('list and marks failures expose retry controls', async () => {
  const { calls } = mockRoutes({
    [`GET /sessions/${session.id}/marks`]: problem(429, 'rate_limited', 'Marks unavailable'),
    [`GET /sessions/${session.id}/transcript`]: jsonResponse(200, { lines: [] }),
    [`GET ${listPath}`]: problem(429, 'rate_limited', 'Cards unavailable'),
  });
  renderWithProviders(<CardScreen session={session} progress={null} />);
  await screen.findByText('Cards unavailable');
  await screen.findByText('Marks unavailable');
  for (const retry of screen.getAllByRole('button', { name: /Try again/ })) fireEvent.click(retry);
  await waitFor(() => expect(calls.filter((call) => call.path === listPath)).toHaveLength(2));
});

test('delete and finish refusals remain visible and deletion can be cancelled', async () => {
  setup([card]);
  await screen.findByRole('button', { name: /Delete card:/ });
  const original = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    if (init?.method === 'DELETE' || init?.method === 'POST')
      return problem(409, 'step_locked', 'Try the current step.');
    return original(input, init);
  });
  fireEvent.click(screen.getByRole('button', { name: /Delete card:/ }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete card' }));
  await within(screen.getByRole('dialog')).findByRole('alert');
  fireEvent.click(screen.getByRole('button', { name: 'Keep card' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Finish Card' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Try the current step.');
});

test('plays saved card audio and reports playback failure accessibly', async () => {
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  setup([{ ...card, audio_status: 'ready' }]);
  const button = await screen.findByRole('button', { name: 'Play audio: could have' });
  fireEvent.click(button);
  await waitFor(() => expect(play).toHaveBeenCalled());
  const audio = document.querySelector('audio')!;
  expect(audio).toHaveAttribute('src', '/api/v1/cards/card-1/audio');
  fireEvent.error(audio);
  expect(await screen.findByRole('alert')).toHaveTextContent(/audio could not play/i);
});

test('pending audio has a focusable reason and never starts playback', async () => {
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  setup([{ ...card, audio_status: 'pending' }]);
  const button = await screen.findByRole('button', { name: 'Play audio: could have' });
  expect(button).toHaveAttribute('aria-disabled', 'true');
  expect(button).toHaveAccessibleDescription(/preparing/i);
  fireEvent.click(button);
  expect(play).not.toHaveBeenCalled();
});

test('failed audio offers a retry and reports a refused retry', async () => {
  setup([{ ...card, audio_status: 'failed' }]);
  fireEvent.click(await screen.findByRole('button', { name: 'Retry audio: could have' }));
  expect(await screen.findByRole('alert')).toBeInTheDocument();
});

test('removing the card screen stops its playing audio', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  const { unmount } = setup([{ ...card, audio_status: 'ready' }]);
  fireEvent.click(await screen.findByRole('button', { name: 'Play audio: could have' }));
  unmount();
  expect(pause).toHaveBeenCalled();
});

test('a lost retry response reloads the authoritative pending state', async () => {
  let status = 'failed';
  setup([{ ...card, audio_status: status }], {
    [`GET ${listPath}`]: () =>
      jsonResponse(200, {
        cards: [{ ...card, audio_status: status }],
        remaining: 1,
        next_cursor: null,
      }),
    'POST /cards/card-1/audio/retry': () => {
      status = 'pending';
      return problem(503, 'unavailable', 'Response lost');
    },
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Retry audio: could have' }));
  expect(await screen.findByText('Preparing audio…')).toBeVisible();
});

test('pending audio polls and announces when it becomes playable without an event', async () => {
  let reads = 0;
  setup([{ ...card, audio_status: 'pending' }], {
    [`GET ${listPath}`]: () =>
      jsonResponse(200, {
        cards: [{ ...card, audio_status: ++reads > 1 ? 'ready' : 'pending' }],
        remaining: 1,
        next_cursor: null,
      }),
  });
  expect(await screen.findByText('Preparing audio…')).toBeVisible();
  expect(await screen.findByText('Audio ready: could have', {}, { timeout: 5000 })).toHaveAttribute(
    'role',
    'status',
  );
  expect(screen.getByRole('button', { name: 'Play audio: could have' })).toHaveAttribute(
    'aria-disabled',
    'false',
  );
});

test('playing audio can be paused and its ended state returns to Play', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  setup([card]);
  fireEvent.click(await screen.findByRole('button', { name: 'Play audio: could have' }));
  const element = document.querySelector('audio')!;
  fireEvent.playing(element);
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Pause audio: could have' })).toHaveAttribute(
      'aria-busy',
      'false',
    ),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Pause audio: could have' }));
  expect(pause).toHaveBeenCalled();
  fireEvent.pause(element);
  expect(screen.getByRole('button', { name: 'Play audio: could have' })).toBeVisible();
  fireEvent.playing(element);
  fireEvent.ended(element);
  expect(screen.getByRole('button', { name: 'Play audio: could have' })).toBeVisible();
});

test('a refused play promise is announced and loading blocks duplicate presses', async () => {
  let reject!: (error: Error) => void;
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(
    () =>
      new Promise<void>((_resolve, no) => {
        reject = no;
      }),
  );
  setup([card]);
  const button = await screen.findByRole('button', { name: 'Play audio: could have' });
  fireEvent.click(button);
  expect(button).toHaveAttribute('aria-busy', 'true');
  fireEvent.click(button);
  expect(play).toHaveBeenCalledTimes(1);
  reject(new Error('Playback refused'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Audio could not play');
  expect(button).toHaveAttribute('aria-busy', 'false');
});

test('older cards explain unavailable audio without offering a retry', async () => {
  setup([{ ...card, audio_status: 'unavailable' }]);
  expect(await screen.findByText('Audio is unavailable for this older card.')).toBeVisible();
  expect(screen.queryByRole('button', { name: /Retry audio/ })).not.toBeInTheDocument();
});

const second = { ...mark, id: 'mark-2', word_from: 2, word_to: 2, at_ms: 30000, tag: null };
const suggestionsPath = `GET /sessions/${session.id}/cards/suggestions`;
function suggestionRoutes(suggestions: object[]) {
  return {
    [`GET /sessions/${session.id}/marks`]: jsonResponse(200, { marks: [mark, second] }),
    [`GET /sessions/${session.id}/transcript`]: jsonResponse(200, {
      lines: [
        {
          words: [
            { index: 0, text: 'a lot' },
            { index: 1, text: 'of' },
            { index: 2, text: 'cats' },
          ],
        },
      ],
    }),
    [suggestionsPath]: jsonResponse(200, { suggestions }),
  };
}
const reduction = {
  mark_id: mark.id,
  phrase: 'a lot of',
  suggested: true,
  reasons: ['multi_word', 'reduction'],
};
const plain = { mark_id: second.id, phrase: 'cats', suggested: false, reasons: [] };

test('shows a tagged reduction among labelled suggestions, ahead of other marks (FR-CA-4)', async () => {
  setup([], suggestionRoutes([reduction, plain]));
  const suggested = await screen.findByRole('group', { name: 'Suggested phrases' });
  expect(within(suggested).getByRole('option', { name: /a lot of/ })).toBeInTheDocument();
  const others = screen.getByRole('group', { name: 'Other marks' });
  expect(within(others).getByRole('option', { name: /cats/ })).toBeInTheDocument();
  expect(screen.getByText(/Suggestions are only a nudge/)).toBeVisible();
  const options = screen.getAllByRole('option').map((option) => option.textContent);
  expect(options[0]).toBe('Choose a mark');
  expect(options[1]).toMatch(/a lot of/);
});

test('suggestions choose nothing: no card is created until the learner saves (FR-CA-4)', async () => {
  const { calls } = setup([], suggestionRoutes([reduction, plain]));
  await screen.findByRole('group', { name: 'Suggested phrases' });
  expect(screen.getByRole('combobox', { name: 'Marked phrase' })).toHaveValue('');
  expect(screen.getByRole('textbox', { name: 'Written form' })).toHaveValue('');
  fireEvent.click(screen.getByRole('button', { name: 'Save card' }));
  expect(calls.filter((call) => call.method === 'POST' && call.path === path)).toHaveLength(0);
});

test('choosing a suggestion explains why it was suggested and fills the written form', async () => {
  setup([], suggestionRoutes([reduction, plain]));
  await screen.findByRole('group', { name: 'Suggested phrases' });
  fireEvent.change(screen.getByRole('combobox', { name: 'Marked phrase' }), {
    target: { value: mark.id },
  });
  expect(screen.getByRole('textbox', { name: 'Written form' })).toHaveValue('a lot of');
  expect(screen.getByRole('combobox', { name: 'Marked phrase' })).toHaveAccessibleDescription(
    'Suggested: several words, tagged reduction.',
  );
});

test('with no suggested mark every mark is listed without a suggestions group', async () => {
  setup([], suggestionRoutes([{ ...plain }, { ...plain, mark_id: mark.id, phrase: 'a lot' }]));
  expect(await screen.findByRole('option', { name: /cats/ })).toBeInTheDocument();
  expect(screen.queryByRole('group')).not.toBeInTheDocument();
  expect(screen.queryByText(/Suggestions are only a nudge/)).not.toBeInTheDocument();
});

test('when suggestions are unavailable the marks are listed as before', async () => {
  setup([], {
    ...suggestionRoutes([]),
    [suggestionsPath]: problem(503, 'unavailable', 'Suggestions unavailable'),
  });
  expect(await screen.findByRole('option', { name: /a lot of/ })).toBeInTheDocument();
  expect(screen.queryByRole('group')).not.toBeInTheDocument();
  expect(screen.queryByText(/Suggestions are only a nudge/)).not.toBeInTheDocument();
});

test('when every mark is suggested no empty Other marks group is shown', async () => {
  setup([], suggestionRoutes([reduction, { ...plain, suggested: true, reasons: ['linking'] }]));
  await screen.findByRole('group', { name: 'Suggested phrases' });
  expect(screen.queryByRole('group', { name: 'Other marks' })).not.toBeInTheDocument();
});

test('marks wait for the suggestions answer instead of regrouping under the learner', async () => {
  let answer: (response: Response) => void = () => {};
  setup([], {
    ...suggestionRoutes([]),
    [suggestionsPath]: () => new Promise<Response>((resolve) => (answer = resolve)),
  });
  await waitFor(() => expect(screen.getByRole('option', { name: 'Loading marks…' })).toBeVisible());
  expect(screen.queryByRole('option', { name: /cats/ })).not.toBeInTheDocument();
  answer(jsonResponse(200, { suggestions: [reduction, plain] }));
  const suggested = await screen.findByRole('group', { name: 'Suggested phrases' });
  expect(within(suggested).getByRole('option', { name: /a lot of/ })).toBeInTheDocument();
});

test('suggested phrases show even when the transcript cannot be read', async () => {
  setup([], {
    ...suggestionRoutes([reduction, plain]),
    [`GET /sessions/${session.id}/transcript`]: problem(503, 'unavailable', 'Unavailable'),
  });
  const suggested = await screen.findByRole('group', { name: 'Suggested phrases' });
  expect(within(suggested).getByRole('option', { name: /^a lot of · / })).toBeInTheDocument();
});
