# Conventions by area

Read the section for the area you are changing before you change it. The rules every change needs are in `CLAUDE.md`; these add what a single area needs. When you add a convention, put it here under its area, not in `CLAUDE.md`.

## Jobs (ADR 0015, 0029, 0036)

- A `unique_key` holds while a job with that key waits or runs: `enqueue` returns None meanwhile. A job that also runs on a schedule passes `schedule="<cron>"` to `@job`. A job whose worker died is settled by `platform.recover_stalled_jobs` (back to the queue, or `on_give_up` after its last attempt), so a handler must be safe to run again after doing part of its work.
- Handlers settle their own permanent refusals before raising `PermanentError`
  (including before sandbox exit 65); `on_give_up` also covers exhausted transient
  failures and supervisor resource failures. A resource that allows retry before
  the old queue row settles uses a new cycle key and fences old callbacks against
  the current generation.

## Email (ADR 0017)

- Email goes only through `modules/notifications/service.py` and is sent from background jobs. Never put a secret token in job arguments, because the queue keeps them (ADR 0017). Settings are `LISTENUP_SMTP_*`; tests swap the transport with `notifications.service.use_transport`.

## Uploads, media and the library (ADR 0020, 0022, 0027)

- Uploads go straight from the browser to storage (ADR 0020): `POST /uploads` records a row in `content.uploads` and returns a PUT URL signed for the exact type and size; `POST /contents` confirms it. Limits are `LISTENUP_UPLOAD_*` settings. `Storage` has `head` and `delete`; tests swap `app.state.uploads.storage` for the fake in `tests/integration/intake_helpers.py`.
- Media files of an upload live under `users/<user id>/media/<media id>/` (`playback.mp4`, `peaks.json`); the conversion job `content.convert_upload` (ADR 0022) runs ffprobe and ffmpeg as async subprocesses in `LISTENUP_MEDIA_SCRATCH_DIR`. The browser plays media through `GET /api/v1/media/{media_object_id}` (and `/peaks`), which checks for the caller's content item and redirects (307) to a signed storage URL; never put storage URLs in cached API bodies.
- Intake admission (ADR 0027): new audio counts per UTC day in `ops.rate_counters` (`intake:user:<id>`), at most 15 minutes a clip, added when the conversion job makes the clip playable; clips still being prepared reserve 15 minutes each. `POST /uploads` and `POST /contents` refuse with 429 `daily_audio_limit`. At most `LISTENUP_INTAKE_RUNNING_LIMIT` of a learner's conversions are on the intake lane; the rest wait with `content.uploads.queued_at` NULL until one ends. The conversion job records `media_objects.stage` and publishes `job.progress`; a removed duplicate answers 410 `duplicate_upload`. The storage cap counts `playback_bytes` once a clip is playable.
- List endpoints page by keyset: an opaque `cursor` (`content/domain/cursor.py`) and `next_cursor` in the response, never OFFSET.

- Content deletion (#89, ADR 0085) is orchestrated by `library` through module services.
  A confirmed DELETE marks the parent and transactionally records an exact private
  manifest plus `library.delete_content`. Snapshot without child locks in the API:
  mode writes lock session before content. The worker drains conversion/card
  registrations, removes storage, then cascades rows. Completed manifests remain
  pointers for hourly late-upload reconciliation; analytics and shared YouTube
  caches survive. The seven-day orphan sweep belongs to #93.
- Session deletion (#90, ADR 0100) reuses that pattern with `scope = 'session'` and
  `library.delete_session`. A query that reads `practice.sessions` for the learner
  must filter `deleting_at IS NULL`, so a deleted session disappears at once.
  Deleting one Shadow recording reads the round without a lock, deletes the file,
  then clears the four recording columns conditionally; never call storage while
  holding a row lock. It writes a `scope = 'recordings'` deletion request that
  `library.delete_recordings` sweeps once more after the signed-URL lifetime.
  `export.collect` drops rows tied to a session being deleted.
- Conversion PUTs use `content.writes.registered_write` and `store`: register under
  account/content locks, drain cancellation, and retain uncertain registrations.
  Do not infer remote completion from registry age or queue status. Stop and settle
  old media workers before migrating; see [the runbook](runbooks/content-deletion.md).

## Plans and modes (ADR 0021, 0023 to 0025)

- Session writes carry the version the client last saw: `PATCH /sessions/{id}/entry` and `POST /sessions/{id}/steps/{step}/skip` take `version` in the body (409 `session_changed`). Plans start only on playable clips through `practice.service.start_plan` (409 `content_not_ready`, ADR 0023).
- Blind (ADR 0024): the heartbeat rules are the pure `judge` in `modules/blind/domain/listen.py`, and the gist sentence rule is `domain/gist.py` (mirrored in `apps/web/src/features/blind/gist.ts`). Routes take the time from the `server_now` dependency, which tests override. Blind media goes only through `GET /blind/attempts/{id}/media/{token}`, a redirect signed with `signed_download(..., ttl_seconds=...)` for the attempt's window.
- Dictation drafts save with `PUT /dictation/attempts/{id}/draft` and the `draft_version` the client last saw (409 `draft_conflict` with the current draft); `POST /sessions/{id}/dictation/attempts` resumes the live attempt instead of voiding it (ADR 0025).
- Dictation submit (#54, ADR 0042): `POST /dictation/attempts/{id}/submit` stores the text as `waiting_transcript`, completes the step and queues `dictation.score_attempt`; the job computes the initial score (idempotent conditional update, then `dictation.scored`). Reference words come only from `transcript.service.reference_for_scoring`, with the learner's overlays applied, and reach a response only inside `result.items`. A mode that must wait for the passage words registers with `transcript.service.on_passage_ready` (and `on_passage_failed`) from its `jobs.py`; hooks run in their own learner-scoped transaction after `transcript.ready` is committed, so a failing hook retries the job and never takes the event with it; `transcript.jobs` imports no mode (`practice` would reach it, `lint-imports`). Disputes synchronously re-score with the same pure function (ADR 0059).

- Blind's first network recovery must arrive before five minutes after its last accepted heartbeat (ADR 0024). `Listen.abandonment_deadline()` is shared by heartbeat validation and worker expiry. Granting a resume queues the shorter expiry check; a completed listen is preserved. Dictation's analytics callback runs on media `playing`, not `play`.

## AI layer (ADRs 0028, 0037, 0041)

- Speech assessment E2 (#80, ADR 0074): `fake-assessment` is a second synthetic
  provider with nonempty sound/pause/filler/pitch signals; it never reads audio.
  The packaged `ai.yaml` registers it disabled. Enable only in non-production;
  production rejects every `fake` entry and any enabled `fake-assessment` entry. Configure `local: true`,
  `trains_on_inputs: false`, `accepted: true` for synthetic contract calls.
  #82–#86 must wait for the port merge and use fakes only until #21/#22 unblock
  the real-model provider. Synthetic results establish neither model quality nor B3.

- Evaluations (ADR 0052): `ai-evals` uses `listenup.ai.evals`; dataset/report format
  version 1 and commands are documented in `ai-evals/README.md`. Keep threshold
  values in configuration and synthetic limits scoped to synthetic data. Every AI
  inference uses the public gateway with its eligibility and accounting. Synthetic
  Shadow numeric samples check report mechanics only; live Shadow is unavailable
  until a public scoring service exists. Never treat fixture PASS, fake output,
  fallback-only success or an incomplete run as provider-acceptance evidence.

- B2 alignment benchmarks import the production pure text helper from `ai/providers/alignment_text.py`; never expand contractions or normalize accents differently in the harness. Boundary validation matches text before measuring timestamps, reports unmatched coverage, and cannot pass incomplete hand labels. Alignment provenance includes window size and quantization, since both can change output for the same model (ADR 0034, NFR-AI-5).

- AI (ADR 0028): callers use `get_gateway()` from `listenup.ai.gateway` and the types in `listenup/ai/ports.py`. Only `grading` and `transcript` may import `listenup.ai`, and vendor libraries only `ai/providers/` (import-linter and `tests/architecture/test_ai_boundaries.py`). Providers per role are listed in `listenup/ai/ai.yaml` (`LISTENUP_AI_CONFIG` overrides it; `ai.fake.yaml` selects the fakes, which production refuses). A new provider is one adapter in `ai/providers/` plus one line in `ai/registry.py`; contract tests replay `tests/contract/recordings/*.json`, recorded with `scripts/record_ai_contract.py`. Speech adapters decode audio with ffmpeg (`ai/providers/audio.py`) and hand samples to the library, never a file path to the library's own decoder (ADR 0034). Model sizes and settings are chosen by the spikes in `spikes/` and recorded in an ADR; a recording is made with the models and options in `ai.yaml`.

- Gateway safeguards (ADR 0041): every attempt reserves persistent quotas before inference and logs content-free provenance. Use `CallContext` for eligibility, audio budgets, round and queue delay, never learner identity; optional `Usage` counts cache/reasoning inside input/output totals. Keep adapter output caps consistent with `ProviderEntry`. Text task overrides reference role provider IDs. `AIUnavailable.reason == "template_feedback"` asks grading to use deterministic templates; other unavailable results retain data for retry. `ai.maintain` refreshes quota metrics and monthly partitions. Accounting failure never permits unmetered calls.

- Token quota caps are supported only for text AI. Speech-role configuration with a `tokens` cap fails before adapter creation, including zero caps and provider IDs shared with text AI. Add a bounded speech token reservation contract before enabling token-metered speech (ADR 0041).

- Register content-free deployment version resolvers in `Registry.versions`; never use an inference response as the source of a log version. Unregistered adapters log NULL versions, and registered versions must match result provenance. Normalize Whisper timestamp jitter only inside its adapter (at most 100 ms per timestamp); the gateway keeps strict containment checks. Assessment words must match reference indexes/text, and sounds must remain ordered inside their word (ADR 0041).

- Text AI (#66, ADR 0046): call a task with `text_tasks.run_task(gateway, name, input, Model)`, which reads the version from the active prompt file, trims reference text to `gateway.text_input_budget(name)` and never trims learner text; do not call `generate` with a literal version or unfitted input. Record the returned `trimmed` fields with the result. Prompts are `ai/prompts/<task>/<version>.md` with its own `<version>.schema.json`; changing a released file, schema included, needs a new version and `write_manifest()`, and `tasks.py` must match the active version's schema. Learner text goes only in the delimited data block, only through fields the prompt file lists, shaped by the task's input model in `tasks.py` (`TASK_INPUTS`; pass key point ids as `kp1` to `kp6`, never stored ids). A new OpenAI-compatible server is a provider id in `registry.OPENAI_COMPATIBLE` plus an `ai.yaml` entry (`base_url`, `api_key_env` naming a `LISTENUP_AI_<NAME>_API_KEY` variable, never a key; https unless `local: true`, which must name this host or the private network as plain ASCII and resolve there at request time, connecting to the checked address; the adapter ignores proxy variables and sends only the active prompt version, and tests that build a local adapter pass a fake `resolver`, see ADR 0046), disabled and unaccepted until its golden set passes (the opt-in local copy `infra/compose/ai.ollama.yaml` is the only exception; it must match `ai.yaml` apart from the two `ollama` switches, see [the runbook](runbooks/local-ollama.md)). AI tests make no network call (`tests/network_guard.py`); record a real reply with `scripts/record_ai_contract.py text_ai`.

## Grading references (ADR 0053)

- Gist grades (#68, ADR 0054): queue through `grading.service.queue_gist` in the
  submission transaction. The job reads Blind data through `blind.service` and
  original transcript words through `transcript.service`; never import their
  repositories. Use the per-attempt queue lock, update pending rows conditionally
  and publish `grade.ready` with the attempt id in that result transaction.
  Overall scores and level thresholds come from the active prompt version's
  `<version>.rubric.json`; a rubric change needs a new version and manifest.
  Preserve provider/model/deployment/prompt/rubric versions and reference trimming.

- Key points are prefetched by the transcript-ready hook on the `ai` lane. Queue
  media id and exact passage bounds only; use the passage key for both producer
  deduplication and the execution lock, and check the versioned cache under that
  lock before inference. Call `text_tasks.run_task` and persist its prompt version
  and provider/model/version provenance, with returned trimming field names in
  `provider_info.trimmed_fields`. Shared references use original transcript
  words through `transcript.service.key_points_reference`, never learner overlays.
  That reference boundary and raw cache rows remain worker-only; never grant the
  API role direct cache access or return raw reference objects. The owned gist-grade
  response is a projection governed by D4 (see Gist feedback below): key-point text
  and captured/missed labels are disclosed immediately for Blind-only, and only
  after Transcript opens when Dictation follows. Cache rows belong to media and
  cascade only with media deletion.

## Transcripts (ADR 0038)

- Queue passage transcription through `transcript.service.queue_passage` in the plan-start transaction. Jobs use intake, a per-session unique key and per-media lock; all AI calls remain inside `transcript` through the existing gateway.
- Cache spans and word timings are absolute, half-open milliseconds. Only ready spans cover audio; process missing windows, preserve committed gaps on retry, and retain each span's provenance. Never weaken the database exclusion constraint to resolve a race.
- Transcript reads go through `transcript.service.read_passage` with the learner's RLS session and an explicit worker-role database. Ownership and `require_reached(TRANSCRIPT)` precede privileged reads. No direct API-role grant on the cache.
- Learner correction overlays use `(user_id, passage_transcript_id, word_index)` in `content.transcript_corrections` (ADRs 0044, 0059). Read/write them through `transcript.service` in the learner's RLS transaction after the gate; never mutate the cache. Preserve original sentence boundaries, word indices and timings, including empty replacements. Scoring and disputes take `lock_corrections` before reading overlays; disputes retain the owned content parent through commit. The API has correction CRUD but no cache access. The content-delete trigger cleans up that learner's overlays even when shared cache rows survive. Export corrections through `transcript.service.export_data`.
- `sentence_starts` follows sentence-ending punctuation across provider chunks; do not equate acoustic segments with sentences. Ready cache rows require provider/model/version provenance and valid confidence/sentence-index arrays.
- `transcript.ready` and `transcript.failed` carry session IDs only. They are invalidation signals and may repeat after retries. Do not expose text through progress events.

- Dictation disputes (#56, ADR 0059) use `run_once`, re-score only the named scored
  attempt with pure `score_dictation`, and publish `dictation.scored` atomically.
  Preserve saved marks and notes/status; only score candidates change. Future initial
  scoring uses the learner overlay. Transcript's existing edited marker shows it;
  `dictation.scored` refreshes both result and Transcript queries across tabs.

- Limited original profiles (#76, ADR 0061) belong to `transcript`: queue from the
  committed transcript-ready hook on intake, deduplicate by transcript cache id and
  processing fingerprint, and never apply learner corrections. Alignment stays on
  the ADR 0034 gateway/model/settings; Parselmouth supplies pitch and intensity only.
  Preserve actual model/runtime/settings provenance and explicit unknown frames.
- Serialize subscription and finish transactions with the same media lock; never
  hold a transaction through inference. Profile events carry authorized session ids
  only and commit with complete results. Ready cache reuse queues no processing job.
  `reference_profile` checks ownership/reached Shadow before worker-cache access;
  pending/failed profiles must not gate playback, recording or plan completion.

## Data export (ADR 0030)

- Expiry handlers raise `Reschedule(deadline)` when not due; the worker postpones the job without producer deduplication or failure-budget consumption. Exhausted export builds queue independent `export.cleanup_archive` work; exhausted cleanup cycles schedule another cycle an hour later, preserving cleanup after restoration or purge.

- Rejected export archives are removed by their deterministic storage key on every build retry, including after the request is marked `account_deleted` and the account is restored or purged. A failed storage deletion must not become an early-return success on the next attempt.

- Data export (ADR 0030): a module that owns learner data offers `export_data(session, learner) -> ExportPart` (from `listenup.platform.export`) in its `service.py`, using `learner_rows(..., omit=(secret columns,))`, and is listed in `modules/export/collect.py`; `test_export.py` fails while a table with `user_id` is missing from the export. YouTube media files are never exported. `POST /me/exports` queues `export.build_archive`; the archive is reached only through `GET /me/exports/{id}/download` (a 307 to a short-lived signed link) and is deleted after `LISTENUP_EXPORT_KEEP_DAYS`.

## Accounts and deletion (ADR 0017, 0029)

- Every way of signing in ends in `Accounts.complete_sign_in` (`modules/identity/service.py`), which owns the restore step of an account waiting for deletion (409 `account_pending_deletion` until the learner sends `restore: true`). Google sign-in (#32) must call it too.
- A disabled account reaches nothing: `identity.resolve_auth_session` returns a learner only while `users.status = 'active'`. Background work that must not run for a deleted account checks `identity.service.account_is_active` (the export build does).
- The purge (`identity.purge_account`) deletes storage under `users/<id>/` first, then the `identity.users` row, then performs a final prefix sweep before it marks the request completed. A failed final sweep leaves the request at `storage_deleted`; retries preserve its earlier row-count report. Every learner table must be deleted with the user (a foreign key to `identity.users`, or to a parent that has one, with `ON DELETE CASCADE`), so a new table needs no purge code; `test_account_deletion.py` fails while any row with the learner's `user_id` survives. A module that keeps a learner's files outside `users/<id>/` needs its own step in the purge. Rate counters about a learner use keys ending in `:user:<id>` (`user_key` in `platform/rate_limit.py`), which the purge removes.
- Consents (#104, ADR 0048): every account is created with terms and privacy rows for the current `LISTENUP_TERMS_VERSION` and `LISTENUP_PRIVACY_VERSION`; a new sign-up path calls `Accounts.check_sign_up_consent` before creating the account and `record_sign_up_consent` after. A newer label reaches the learner as `Me.consents_required` and is accepted with `POST /me/consents`; until then `CurrentLearner` refuses with 403 `consent_required`. Only routes a learner who declines still needs (profile, consents, export, deletion, events) take `SignedInLearner`; every other route uses `CurrentLearner`. A module that records voice checks `identity.service.require_voice_consent(session, learner, settings)` with the app's settings (403 `voice_consent_required`) before each new round; only `voice_recording` can be withdrawn. Never write `identity.consents` from another module.
- Legal texts (#103, ADR 0051): each version is a file `docs/legal/<kind>-<year>-<n>.md` named by its label; never change a deployed label's text in meaning. A new version adds the file, its entry in `apps/web/src/features/legal/texts.ts` and the label in `config.py`, and updates `docs/legal/README.md`, which cites the source of every value the texts state. Production refuses a label containing `placeholder`.
- The sign-in lockout (D17, ADR 0057) counts an account under `user:<id>` and any other address under `email:<digest>` (`identity/domain/lockout.py`), so the answers never reveal whether an account exists; every login `invalid_credentials` carries `attempts_left` and `lock_minutes`. Never add a sign-in answer that differs for unknown addresses.
- Password reset and account deletion both lock live reset-token rows before the learner's `identity.users` row. Keep that order when either flow changes; the concurrency regression in `test_account_deletion.py` proves they cannot deadlock.

## Analytics (ADR 0035)

- Product events (PRD 8.2) are recorded on the server through `modules/analytics/service.py`, one call per place where the event happens, inside the request transaction that makes the change. Never insert into `ops.analytics_events` directly, and never put personal data or learner text in an event (a mark keeps only a learner-scoped HMAC of its normalised phrase). A repeat of the same (event, subject, step) is ignored, so callers need no checks of their own. Dictation records `listen_started` through its authenticated endpoint on the first successful media play; opening the screen is not a listen. Marks, cards, Shadow rounds and Dictation submission call `record_mark_created`, `record_card_created`, `record_shadow_round_completed` and `record_dictation_replays` when they are built. Blind queues a delayed expiry check so a vanished browser is still voided and recorded. The analytics module imports no other module. The success-metrics report is `scripts/analytics_report.py`, run as `listenup_readonly`, and refuses ranges that extend beyond `--as-of`.

## Operations: telemetry and backups (ADR 0031, 0032)

- Spans and instruments live only in `listenup.platform.telemetry`, written by hand on an attribute allowlist (no contrib auto-instrumentation: our paths carry signed media tokens). Off unless `LISTENUP_OTEL_ENABLED`; tests use `tests/telemetry_helpers.capture()`. Never put an email, free text, a URL with a token or an exception message on a span, a metric label or a log line; the log formatters replace email-shaped text with `[email]`.
- `enqueue` stores the request id and the W3C trace context in the job's arguments (`_request_id`, `_trace`); the `@job` wrapper pops both before the handler runs, so handlers never see them. A new job needs nothing for tracing or job metrics.
- The AI gateway (#64) calls `record_ai_call` and `record_ai_quota`, and grading jobs call `record_grading`; the alert rules already read those metrics. A new alert goes in `infra/observability/alerts.yml` with a case in `alerts.test.yml` (it fires, and stays quiet just below the threshold), a `runbook` entry in `docs/runbooks/alerts.md`, and a row in ADR 0031.
- Backups are `python -m listenup.ops.backup` (the `backup` image target). A backup is complete only with its `manifest.json`; the restore test is a monthly run recorded in the log at the end of `docs/runbooks/backups.md`. A migration that adds a schema or role must keep a restore into a database with the roles in place working (`tests/integration/test_backup.py`).
- Retention sweeps live in `listenup/ops/retention.py` (ADR 0087): select at most 1,000 rows with `FOR UPDATE SKIP LOCKED` in short transactions and return a count. Storage calls run outside transactions; retain immutable recording keys until conditional finalization commits, so crash retries and overlapping workers converge safely. Register schedules in `tests/unit/test_worker_modules.py`. Media and default pools sweep their own disk through `platform.scratch`: only owned entries in its private namespace with an acquirable exclusive lifetime lock are candidates. Do not sweep legacy files by name or age alone. Shadow recording retention is `LISTENUP_SHADOW_RECORDING_RETENTION_DAYS`. Scratch directories come from `platform.scratch.directory` (no `/proc`, so it runs on macOS), but isolated media-pool jobs need Linux or Docker.
  Scratch scans must avoid recursion and keep descriptor use independent of tree
  depth. Reopen each component relative to the pinned entry with `O_NOFOLLOW`;
  never replace that traversal with a joined path that could follow intermediate
  symlinks. Preserve the entry and marker identity checks before deletion.

## Deployment (ADR 0066)

- Production is `infra/compose/compose.prod.yml` at one immutable tag (`sha-<12 hex>` or `r<n>`), deployed by `infra/deploy/deploy.sh` and described in `docs/runbooks/deploy.md`. A new setting goes into the services that read it as `${NAME:?set in .env}` (or `${NAME:-default}`) and into `infra/deploy/env.example`; never a literal secret, and never into a service that does not use it. `tests/unit/test_compose_prod.py` checks roles, credentials, ports and the media sandbox.
- Keep the previous release deployable: migrations stay expand-only within a release, and a change to `compose.prod.yml` must also run the previous release's images, because a rollback changes images only.
  `rollback.sh` refuses a release older than the previous one without `--force`.
- A new image target is added to the `images` matrix in `.github/workflows/release.yml` and to the compose file; only `edge` publishes ports, and the API is reached only through the `api-via-edge` alias.
- The media worker reaches the managed database and storage only through `db-relay`; do not attach it to another network or give it another route.

## Admin (ADR 0045)

- Usage reports (ADR 0052) use `LISTENUP_ADMIN_REPORT_DATABASE_URL`, a separate
  login granted only `listenup_readonly`. Never fall back to the API or worker
  connection. Read AI accounting only; quota configuration is allowlisted metadata,
  with no AI-layer import. Keep hypothetical costs, reserved usage, current
  calendar quotas and the 30-day UTC history distinct. Zero, uncapped and unknown
  allowances have different meanings.

- Admin routes live in `modules/admin/api.py` under `/admin` and take `CurrentAdmin` from `modules/admin/service.py`: a learner who is not an admin gets 404 `not_found`, the answer of a path that does not exist. Admins are the verified accounts whose email is in `LISTENUP_ADMIN_EMAILS`. Register admin routes as `Admin(...)` in `tests/integration/access_registry.py`.
- Admin answers carry counts, ids, names and times only: never job arguments, learner media or text (SRS 2.2). Failed jobs are retried as new jobs with `platform.jobs.retry_failed_job`. The web page is `/admin/jobs` (`src/features/admin/JobsPage.tsx`); on 404 it shows the ordinary "Page not found".
- Takedowns (#105, ADR 0098; [runbook](runbooks/takedowns.md)) name a source without a learner id (`upload:<sha256>`). `POST /admin/takedowns` records it and queues `admin.apply_takedown`, which follows content deletion's order: a committed barrier (media `removed`, card audio `unavailable`, `content.ready` to each owner), then a wait for registered writers, then storage, then `actioned_at`. Rows stay, so sessions, marks and cards stay. Code that serves or reads a clip's files must treat `removed` like any non-playable status (`GET /media` answers 410 `media_removed`); intake checks `content.repository.source_taken_down` before the duplicate check and again where it makes a clip playable. The administrator's `reason` never reaches a learner; learners read the `grounds` sentence in `content/domain/takedown.py`.

## Web client (ADR 0018, 0025, 0026)

- Account transitions use `auth/session.changeSession`: cancel outstanding reads before publishing sign-in, sign-out or a completed password reset. The query client clears private queries and mutation results whenever `/me` identifies a different learner or signs out (NFR-SEC-2). The protected subtree is keyed by learner id so account replacement also drops private notices and closes the previous live-events connection. Do not replace `me` directly from an authentication mutation; an older `/me` response could otherwise undo the transition.
- Only authentication mutations that synchronously publish their own session use `meta: { changesSession: true }`. Other mutations keep their originating account generation through completion; stale success, error and settlement callbacks are suppressed. Keep cache writes in the synchronous part of callbacks; a callback that awaits additional work must independently check its account scope before later writes. Regression tests cover response ordering, callback settlement and reuse of mutation options.
- Confirmations use `ConfirmDialog` (`src/components/ConfirmDialog.tsx`): focus starts on the safe action, stays inside, and Escape cancels. Session data lives under the `['sessions']` query key (`src/features/session/api.ts`).
- Routes live in `src/App.tsx` (lazy pages; guards `RequireAuth` and `RedirectIfSignedIn` in `src/app/guards.tsx`). Design tokens are Tailwind theme variables in `src/index.css` (`bg-surface-raised`, `text-ink-muted`, `text-title`). Show API errors with `ErrorPanel` (ADR 0018). Live events map to query keys in `queryKeysForEvent` in `src/app/eventKeys.ts`. A live event that ends the stream (`account.disabled`) is listed in `STREAM_ENDING_EVENTS` on the server, so a replay ends it too.
- The passage picker (#42, ADR 0026) draws the server's peaks without wavesurfer.js: the rules are pure functions in `src/features/session/passage.ts`, the state is the reducer in `passageState.ts`, and the handles are `role="slider"` elements in `Waveform.tsx`. Playwright does not follow redirects for routed requests, so e2e fakes answer `/api/v1/media/{id}` and `/peaks` directly.
- Drafts and marks save through `src/lib/autosave` (`useAutosave`, `SaveStatus`): a local copy at once, a server save 2 s after the last edit on the server's version, `SaveConflict` on a stale version (ADR 0025). The Dictation player's control policy is `src/features/dictation/policy.ts`; Blind's playback policy and heartbeat protocol are in `src/features/blind/listen.ts`, and it reports a leave with `api(..., {keepalive: true})` because sendBeacon cannot send the CSRF header.
- Clip notices (`src/features/content/ClipNotices.tsx`) turn `content.ready` into a polite live-region notice that never takes focus and waits while a `/sessions/` page is open. Upload refusals map to messages in `src/features/library/refusals.ts`.
- Account settings live at `/settings` (`src/features/account/SettingsPage.tsx`); each section is its own component (`DataExportSection.tsx`, `ConsentsSection.tsx`, `DeleteAccountSection.tsx`). `RequireAuth` shows `auth/ConsentPrompt.tsx` instead of a signed-in page while `me.consents_required` is not empty, except `/settings` and `/settings/delete-account`, and on a `/sessions/` page only after a request was refused with `consent_required` (ADR 0048); consent hooks live in `src/auth/consentApi.ts`.
- Every route and main state has an entry in `e2e/a11y/states.ts`; `pnpm e2e:a11y` runs axe on each at 1280 px, 360 px and in the dark theme and fails on serious or critical WCAG 2.1 A/AA violations (#98). Each state must reach the screen it names: an unanswered request or an unexpected alert fails it, and fixtures are typed against `src/api/schema.ts`. Fix violations in the change that adds them; only a screen owned by #70, #73 or #79 may get an `e2e/a11y/allowlist.ts` entry, with a reason and that story's issue.
- At 360 px the scan also fails any control whose hit area is under 44 px (UX-15; `e2e/a11y/targets.ts`); transcript words (`data-inline-target`) and links in running text are exempt, and a code area another story owns goes in `KNOWN_SMALL_TARGETS` with its reason, which fails once fixed. `e2e/keyboard-paths.spec.ts` runs each plan path by keyboard alone against the stateful `e2e/keyboard/planServer.ts`: reach controls with `tabTo`/`activate` from `e2e/keyboard/keys.ts`, never `focus()` or a click, and answer every new request a step makes in the plan server (#98).
- On arrival at the next step `SessionPage` puts focus on the page's h1 unless the step placed focus itself, and follows a loading-to-content swap for up to 3 s. Within that window focus that a closing `ConfirmDialog` puts on `<main>` (its opener gone with the step) also goes to the h1. A screen that replaces the focused control in place (a submitted form) moves focus to the new content's heading. A late result that fills in on screen is announced from a live region that was mounted before it arrived (UX-04).

## Google authentication (ADRs 0039, 0040)

- Google callbacks use Authlib and finish through `Accounts.complete_sign_in`.
  Resolve `(provider, subject)` before a verified-email link; a known subject must
  never move between users because its email changed. Google-verified email may
  link a locally unverified password account (owner-approved policy).
- OIDC callbacks, restoration continuations and deletion proofs use expiring,
  browser-bound database flows. Consume before external calls/account changes;
  never put provider tokens, restore proofs or deletion proofs in URLs, logs,
  exports or browser storage. Reauthentication must match the current linked
  subject and session, and deletion still needs the final explicit confirmation.
- Supply `LISTENUP_GOOGLE_CLIENT_ID`, `LISTENUP_GOOGLE_CLIENT_SECRET` and the exact
  registered `LISTENUP_GOOGLE_REDIRECT_URI` through the API environment. Google
  sign-in bypasses password lockout, retains IP limits and never silently restores.

- Google cannot be instructed to reauthenticate. Deletion confirmation requests
  the essential signed `auth_time` claim and requires the existing fresh-time
  boundary; `select_account`, consent and token issue time are never evidence of
  freshness. Operators must enable Google's Session age claims for a published,
  verified app. Stale sessions require separate Google sign-out followed by a new
  flow and Google sign-in; never weaken the check to make an old session pass.
- Expected full-page callback refusals redirect to `/auth/google-error` using only
  fixed reason/intent codes. Keep consumption single-use, roll back business
  writes on refusal, and expose an accessible control that starts a new flow.

## Transcript review (ADR 0044)

- Review composes `transcript.service.read_passage`; its worker-role database comes
  from `LISTENUP_TRANSCRIPT_READ_DATABASE_URL`. Keep the request connection on the
  API role and never grant it cache access. See ADR 0044 for the local/Compose setup.
- Transcript lines are sentences with absolute word timings and passage-global
  indices. Correction overlays belong inside the authorized transcript service (#56),
  before review groups words; review does not own correction persistence or autosave.
- Passage transport, controls and policy live in `features/media`; Dictation keeps
  compatibility exports. Transcript supplies sentence replay and keyboard handling.
  Readiness/failure events invalidate the named review query; pending reads also poll.
- Marks (#58, ADR 0047): `review` owns `practice.marks`; other modules reach marks only
  through `review/service.py`. Every Transcript mark route calls
  `require_reached(TRANSCRIPT)` first.
  A new mark carries a browser-made id and is one `INSERT ... ON CONFLICT DO NOTHING`, so
  a resend answers 200 with the same mark; never wrap it in `run_once`. The server
  derives `at_ms` and the phrase from the passage words. Tags (#61), the list and count
  (#60) and Dictation pre-fill (#55, #59) extend this service, schemas and
  `features/review/markSync.ts`, which keeps unsent changes per session in localStorage.
  There, only a refused *new* mark is taken back; a refused note change or removal puts the
  server's version back, and a create that was ever sent is removed with a DELETE even when
  its answer was lost; a note written after a lost answer follows the resend as a PATCH.
  Test fakes of the marks API answer a resent create with the stored mark, as the API
  does. The limits (at most 20 words; not only removed words) are kept in both
  `domain/marks.py` and `selection.ts`.
- Dictation marks (#55, ADR 0055): the scored diff stores `mark_candidates` (diff
  version 2), and `POST /dictation/attempts/{id}/marks` adds candidate words or runs
  through `review.service.add_dictation_marks` (`source = 'dictation'`, `suggested`),
  with no Transcript gate and no passage read. Words already marked give back their mark
  rather than `mark_exists`. The run rule is `dictation/domain/marks.candidate_range` and
  `features/dictation/marks.ts`; the 20-word limit stays review's `check_length`.
  `candidate_range` refuses a range longer than the diff's candidates before walking it,
  so no request walks further than the diff. Beside an open transcript the Dictation
  panel reads and adds through Transcript's `MarkSync` (`markList`, `takeSaved`), so the
  page keeps one mark list.
- Confirm or remove Dictation marks (#59, ADR 0058): `PUT .../marks/{id}/status`
  confirms in place; removal is the ordinary DELETE, and no `removed` status exists, so
  readers of marks need no filter for rejected marks. In `MarkSync`, an `update` op sends
  whatever differs from the server (note, then confirmation); confirm and remove are sent
  at once, without the debounce. Undo of a removed Dictation mark is `undoRemove`, which
  adds the words again through the Dictation marks route so the mark keeps its source.
  Show a mark's source in text (description and list label), never by colour alone.

- Mark list/count (#60) read the same `useMarkSync` snapshot as word highlights.
  List rows use native buttons for playback; E opens the note, Delete removes with
  Undo. Keep the list outside the sticky selection panel so it can grow at 360 px.
  The list and the keyboard help sit in the practice side panel (beside the text from
  1024 px, after Finish below it); the selection panel stays above the lines (#200).
  `POST /sessions/{id}/transcript/complete` calls `review.service.finish_transcript`,
  which uses `practice.service.require_step` and `complete_step` in the request
  transaction. The browser waits for mark sync before finishing and reloads the
  authoritative plan after completion (or a lost completion response).
  Completion follows the existing submission idempotency rule: the browser sends
  `transcript-{sessionId}` as its `Idempotency-Key`; the route wraps the shared
  transition in `run_once` and returns a bodyless 204 on first success and replay.
  Authentication, ownership and CSRF still apply. Finish uses guarded
  `aria-disabled` with a focusable, linked reason while saving or completing.
  Mark counts update visually at once; their counter announcement is debounced
  one second in the panel's single polite region (UX-22). Undo cancels only a
  deletion that was never sent; an attempted deletion may need recreation after
  a lost response. Refused deletions preserve the known saved mark and note.
- Mark tags (#61, ADR 0067): the four tags live in `review/domain/marks.MARK_TAGS`
  (the `practice.marks.tag` CHECK holds the same values) and `features/review/tags.ts`.
  `PUT .../marks/{id}/tag` sends the whole tag (null clears it) and needs no `run_once`;
  the service refuses any other value with 422 `mark_tag_invalid`. A create may carry
  the tag. In `MarkSync` the tag joins the note's debounced `update` (note, then tag,
  then confirmation). Set it with `TagSelect`, a native select, in the mark panel and
  each list row; show the tag in words in the list and in the word's description.
  Persist tag-write uncertainty before the PUT starts and recover it even if the
  initial GET matches the local tag; that GET may predate the old PUT's commit.
  Undo of an unsent removal must keep an uncertain tag update queued.

## Media sandbox and scanning (ADR 0049)

- Uploads call `content.scanner.Scanner.scan` before fingerprint deduplication or
  ffprobe/ffmpeg. The default is fail-closed ClamAV with fresh signatures. Caller
  tests inject a fake; the Docker contract exercises the real engine with a tiny
  EICAR database and separately checks production freshness refusal.
- All media-pool jobs, including future jobs, run through the platform process
  supervisor. Keep CPU work and tools in that job's process group; detaching is
  denied. `LISTENUP_MEDIA_JOB_MEMORY_MB` and `LISTENUP_MEDIA_JOB_CPU_SECONDS` set
  budgets; wall time comes from the job's lane spec. A killed job settles through
  `on_give_up` immediately; transient errors retain normal retries. Temporary
  files belong under `LISTENUP_MEDIA_SCRATCH_DIR`, which is unique per job.
- Deploy media with Docker Engine 28+ using the Compose `media-data` isolated
  internal bridge. Do not attach the API, an egress proxy, or the host network to
  it. Only scratch is writable; provision model/signature volumes using their
  separate services and mount them read-only for workers. Run
  `python infra/scripts/check-media-sandbox.py <media-image>` after infra changes
  on a disposable/local stack; it starts dev DB/storage and an API canary on :8000.

- Media launchers retain orphan CPU as child subreapers and deny SIGCHLD disposition
  changes as well as detachment. Do not bypass this with auto-reaping. `/dev/shm`
  and `/dev/mqueue` must stay read-only. Media telemetry uses queued OTLP export
  through DB to the default pool; never add a collector route to media-data.


## Cards (ADRs 0060, 0064)

- Cards read marks only through `review.service.list_marks`. Creation and completion
  lock the session row before calling `practice.service.require_step(..., Step.CARD)`;
  completion calls `complete_step` in that transaction. Two live slots are enforced
  independently by the database. Deletion frees a slot (D14).
- Keep `at_ms` from the selected mark as a source-time snapshot. A deleted mark sets
  `mark_id` to NULL while the saved forms and time remain. Source links use
  `/contents/{id}?at_ms={absolute_ms}`.
- Snippets (#73, ADR 0064) snapshot authorized word timings on creation. Refuse
  phrases longer than six seconds before inserting a card. Generation uses the
  intake lane and deterministic learner/card storage keys; never resolve audio
  through source playback after it is ready. Card JSON exposes status only.
- Deletion records a cleanup tombstone through a trigger, including cascades.
  Background cleanup removes the tombstone only after successful object deletion;
  the minute sweep recovers missed/exhausted cleanup jobs. Before upload, generation
  commits a `card_snippet_writes` registration under the account/card locks, then
  rechecks both before writing. Cleanup skips registered writers, and the guard
  registered through `identity.service.on_account_purge` postpones account purge
  before its first sweep. The writer FK uses RESTRICT to preserve that barrier.
  Never expire registrations by age or job status; reconcile killed/uncertain
  writers using [the runbook](runbooks/card-snippet-writers.md).
- A retry creates a fresh internal `audio_generation` UUID and unique enqueue key,
  with the same per-card execution lock. Generation and terminal callbacks check
  the UUID, so an old job cannot change a newer attempt. Exports omit this UUID
  and writer identity/owner fields. Upload cancellation drains before releasing
  the registration; an uncertain S3 response retains it.
  S3 writes run in their own eight-thread pool (`platform/storage.py`) on a write
  client with a 3 s connect timeout, a 10 s read timeout and one retry; reads, deletes
  and signing keep botocore's defaults. A cancelled write drains, so a stopping worker
  takes `worker.SHUTDOWN_GRACE_SECONDS` plus `storage.write_drain_seconds()` (two
  stalled requests, as a multipart upload's failed request and its abort, 70 s) on
  storage that has stopped answering. The worker services' `stop_grace_period` in both
  Compose files must cover that sum; `test_storage_limits.py` checks it. These are idle
  bounds: storage that keeps trickling bytes holds a write until the stop timeout.
- Cards-local playback pauses on unmount; pending cards poll and readiness/failure
  events invalidate `['cards', sessionId]`. Keep shared-player behavior unchanged.
- A save waits for the count refresh to succeed or first fail, for at most
  `POLL_INTERVAL_MS`: while live events are down each poll restarts the read, so a slower
  one may never settle. The confirmed write has already updated the cached count.

## Gist feedback (ADR 0054, #69)

- `blind.service.read_grade` authorizes the attempt and derives D4 disclosure from
  the current plan. With Dictation in the plan and Transcript still locked, the
  response omits written feedback, gist and key-point identities/text entirely.
  Blind-only and reached Transcript reads include the saved gist even while
  grading is pending; score and feedback appear when ready.
- `grading.service.read_gist_grade` reads the grade's exact shared reference through
  the existing worker-role `transcript_database`, after the learner's attempt has
  been authorized. Never grant the API role access to `grading.key_points`.
- Web grade keys include the display context so the Blind summary cannot mask
  Transcript details. `grade.ready` and reconnect invalidate gist-grade queries;
  pending reads also poll. Submission keeps the result visible until Continue
  refreshes both the session and its Blind attempt, including a fresh cached
  completed listen. Render the saved gist independently of grading readiness.
  Recovery (#70, ADR 0062): `pending` becomes `unavailable` at the configured
  30-second deadline or exhausted failures; a quota `delayed` state takes precedence.
  Both remain eligible for a late ready result. `wait_ms` is server-relative.
  `POST /grades/{attempt_id}/retry` returns 202 with `status: accepted`; it reuses
  waiting/running work and leaves ready grades unchanged. New cycles update the
  deadline only after unique queue admission. Deadline checks match the cycle's
  stored deadline. Retry invalidates grade queries without invalidating practice
  progress. Missing references and quota waits postpone work without using up
  grading failures. The normal authentication, consent, CSRF, ownership and D4
  rules apply to every read and retry.
  Exhausted reference work clears worker-only quota metadata. When a missing
  reference is no longer quota-delayed, its waiting gist leaves `delayed` and
  applies the original deadline, restoring retry after expiry. Do not reset that
  deadline or overwrite a ready grade while settling dependency failures.
  A non-quota gist failure (including invalid output and timeout cancellation)
  likewise clears stale `delayed` state and applies the original deadline in a
  separate transaction, then re-raises for the lane's normal bounded retries.

## Shadow segments (ADR 0057)

- `shadow/domain/segment.py` owns proposal and span validation. Marks are read only
  through `review.service.list_marks`; mode endpoints require `Step.SHADOW`.
  Saved segments use absolute, half-open media milliseconds. The shared session
  waveform accepts optional `boundsFor` and `label`, preserving passage defaults.
- `locked_at` is the database boundary set atomically by round 1 insertion (#79).
  Once set, the segment is immutable, including its lock. Do not clear it to adjust
  a selection. The parent session/account cascade is still allowed.

## Shadow playback rounds (ADR 0063)

- `shadow.service.change_round` serializes numbered starts and playback-ended writes
  through `practice.service.lock_session`, then `require_step(Step.SHADOW)`. The
  database also enforces sequential rounds 1–3 and locks the segment on insertion
  of round 1. Round identity and an ended playback cannot be reset.
- Round start/end submissions use `run_once` but store only bodyless 204 results.
  `GET /sessions/{id}/shadow/rounds` includes segment text only while the current
  round is 1; round 2/3 omit it entirely, including history. Reference words come
  only through `transcript.service`, never through its repository. All responses
  use private/no-store; cancel pending reads and clear transcript before client
  mutations and again at settlement, before invalidating queries. Hide cached
  transcript after failed reads until a successful authoritative refresh.
- Shadow controls enforce 1x in preview and rounds. Numbered playbacks have a
  three-second count-in and explicit advancement. Stop, hidden pages and reload
  restart the same unended round; native buttons support Enter/Space. Keep round
  status inside Shadow; use the shared busy button to preserve focus. Shadow uses
  native Tab/Enter/Space controls rather than the general UX-07 transport keys.
- `playback_status = ended` is not recorded/uploaded success: leave `recorded_at`
  unset, do not emit `record_shadow_round_completed` and do not complete the step.
  #78/#81/#87 add microphone/consent, recording/upload and completion respectively.
  No reference-profile readiness check gates playback (ADR 0050).

## Shadow microphone and consent (ADR 0069)

- Require current voice consent at the owned Shadow round-start boundary before
  idempotency replay. Use the existing identity service and app settings.
- Readiness is page-local: check transient sound, release capture on hide/leave,
  and fail closed on missing legal text or consent-read failure. Do not persist a
  microphone-ready boolean as proof of recording.
- ShadowScreen owns the single polite status region (UX-22); segment, readiness
  and playback children report through `onStatus`. Acceptance uses focus and
  consumes the checkbox selection on submission so refusal requires a fresh choice.
- #81 must authorize each capture (including restart) through the start boundary;
  its upload/finalization and recording lifecycle remain separate from playback.

## Saved review (ADR 0068)

- `/cards` reuses the merged learner-scoped deck list and private audio endpoint.
  Review players use neutral labels until reveal; only a completed snippet unlocks
  the written/heard forms. Do not fall back to whole-source audio.
- `cards` owns append-only `practice.card_reviews`. Save through the idempotent
  reviews route, with learner RLS and a composite card/learner foreign key. Recent
  history is bounded to 50 rows; exports contain all rows. Results do not schedule
  another review or change session progression.
- `review.service.saved_marks` reads marks across sessions using a newest-first
  keyset and derives source URLs from the owning session and absolute `at_ms`.
  This read has no Transcript step gate and exposes no transcript cache content.
  It has no dependency on tags or suggested phrases.

## Shadow plan completion (ADR 0050 option a, ADR 0021)

- Recording finalization takes the client's session `version`; new writes refuse
  stale versions with `session_changed`. A recorded round is a no-op on repeat,
  including after completion. Ownership and voice consent still apply.
- After all three rounds have `recorded_at`, call
  `practice.service.complete_step` in the same transaction. Finalization sets it
  only after upload succeeds; retention preserves it while clearing `uploaded_at`
  and the recording file fields. Expired recordings therefore still count toward
  completion. Playback alone never
  completes Shadow; no grading job, profile or provider gates this transition.
- Completed (done) Shadow sessions retain read-only segment/round state and replay.
  Skipped sessions retain the existing step refusal. The web refreshes session
  queries after upload finalization and shows unavailable feedback on completion.
- Signing an upload for a round of a done Shadow answers 409 `recording_exists`, so a
  lost final response is retried safely. The web's completion key includes the session
  version it sends, because the body (and so the idempotency fingerprint) changes once
  completion bumps the version.
- A round that was played but never saved cannot be recorded again in the UI (the blob
  lives in memory, ADR 0070); Shadow then completes only by skipping. Owner decision on
  #242 review: accepted, and the round-3 copy says so.

## Shadow delivery scores (ADR 0092, #82)

- `grading/domain/delivery.py` computes timing, fluency, filler words and
  completeness as pure code over plain `Word`/`Interval` values; it never imports
  `listenup.ai`. The caller converts the assessment and the reference profile and
  places the original's words on the recording's clock.
- Every threshold and weight lives in `grading/domain/shadow_delivery.v<N>.json`
  (`provisional`, `calibrated`). Change a value only in a new version, and store
  `parameters_version` with each result. Do not copy spike or notebook transforms
  into this file as approved policy (ADR 0050).
  The loader refuses unknown keys; add a key to `SECTION_KEYS` with its validation.
- An unobservable measure returns `score=None` with a reason and is left out of the
  overall score; never substitute 0 or 100. Accent never enters the overall.
  Fluency with no judged gap and no restart is null too.
- Ask `listenup.ai.gateway.is_synthetic(provenance)` whether output is synthetic;
  never import a provider adapter for it.
- Filler counts are an estimate until `count_validated` is true (B4, #22). An echo
  check without a leakage signal is `unchecked`, never clean.

- The E2 round job accepts only the configured `fake-assessment` entry, with no
  real-provider fallback. Store its synthetic marker and keep learner projections
  unavailable. `grade.ready` uses the round id and the result transaction.
- Queue via `grading.service.queue_round` in recording completion. Retry admission,
  result writes and deadline/give-up callbacks use the stored generation; live work
  coalesces on the round key. The 120-second deadline and failures never undo a
  recording or block plan completion. A late result in the same generation is valid.
- Missing playback offsets disable timing only (`playback_offset_unknown`). Original
  transcript cache identities map profile words to assessment indices; learner text
  corrections never become the scoring reference. Echo stays `unchecked` without a
  detector signal, regardless of `echo_detected=false`.

## Shadow speech measures and word labels (ADR 0099, #83)

- `grading/domain/speech_measures.py` computes pronunciation, articulation, accent,
  word labels and the whole round (`grade_round`) as pure code over plain `Sound`,
  `SpokenWord` and `Prosody` values; `round_inputs.round_result` converts the
  assessment and stores the result. Thresholds and weights live in
  `shadow_speech.v<N>.json`; change a value only in a new version. Store both
  `parameters_version` and `speech_parameters_version`, plus the overall weights.
- `delivery.overall_score(measures, weights)` is the only overall rule. The overall
  weight set must name exactly the six scored measures, so accent can never enter it
  (D11); unobservable measures are left out, never 0 or 100.
- Articulation and the word markers share one sound annotation; add a new sound
  issue there so both flag the same sounds. Compare times and lengths after
  rounding to nine places. Reference profile pitch frames are centred
  (`prosody_from_frames`). Accent stays `experimental` and
  "compared with this speaker"; its vowel component is null until the reference
  profile has phone scores (#80).
- Learner projection: `grading.service.LEARNER_GRADES_RELEASED` stays `False` until
  the owner turns grading on (#21, #22, #106, #107, #109, #110); it is a code
  constant, never a setting. Even when on, only non-synthetic `scored`/`ready`
  rows with all seven measures, graded with calibrated delivery and speech
  parameters, are shown. Tests that need the projection monkeypatch the constant.
- Web: `features/shadow/RoundFeedback.tsx` reads each recorded round's grade (also
  after its recording is deleted) and keeps "Feedback unavailable." for an
  unavailable or failed read. Word markers use a line style or glyph plus a hidden
  label and a plain-words reason list, never colour alone (UX-01, UX-12), and hide
  from when the next round opens until its playback ends. `grade.ready` refreshes `ROUND_GRADE_KEY`. E2E fakes
  answer `GET /shadow/rounds/{id}/grade` with `unavailable`.
