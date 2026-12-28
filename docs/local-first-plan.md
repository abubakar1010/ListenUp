# Local-first plan

Prepared 2026-12-28 from `main` at `4452797` (after PR #278). The owner wants to use ListenUp on
a local machine first and go public later. This plan sorts the remaining work into what a single
local user needs, what is nice to have locally, and what waits for the public launch. It is a
planning document: no code, migration or ADR changed, and TDD does not apply (documentation only,
`docs/testing.md` "Applicability").

Issue states come from the repository's documents as of Nov 23 (the backlog index #119, the
[acceptance test map](validation/114-acceptance-test-map.md) and `docs/workflow.md`). The live
issue list was not re-read for this plan, so one or two states may have changed.

## Summary

Running locally first removes most of the remaining work. The production deploy, legal review,
launch acceptance run, load and speed gates, real-device checks and formal AI calibration all
belong to the public launch.

The practice path (upload, transcript, Blind, Dictation, Transcript marks, Cards, Shadow
recording) is built and runs through the local Compose stack. For daily personal use three things
are missing:

- **A checked local setup.** Nobody has run the full stack end to end on the owner's machine.
- **Gist feedback.** No text-AI provider is enabled, so every gist shows "Feedback unavailable".
  The self-hosted Ollama entry can be enabled locally with a configuration change and no key.
- **Shadow feedback and YouTube links.** Both are unbuilt and optional for local use.

## What "usable locally" means

1. `docker compose up --build` starts the backend, and `pnpm dev` serves the web app at
   http://localhost:5173.
2. Sign-up works with email. The verification email arrives in Mailpit at http://localhost:8025.
3. An uploaded clip converts, and the local `faster-whisper` model writes its transcript.
4. Blind, Dictation, Transcript, Cards and Shadow recording all work.
5. Gists get feedback from a model running on the same machine.
6. Data survives restarts and is backed up.

Shadow rounds keep showing "Feedback unavailable" until the Stage 1b work lands; the plan still
completes (CLAUDE.md, "Grading never blocks the learner").

## Running it locally today

```sh
docker compose up --build                  # database, storage, Mailpit, API, workers
cd apps/web && pnpm install && pnpm dev    # web app on http://localhost:5173
```

- **Docker Engine 28 or newer.** The `media-data` network uses the isolated gateway mode
  (`infra/compose/compose.yml`), which needs Engine 28.
- **The first start is slow.** `media-models` downloads the Whisper and wav2vec2 models, and
  `media-signatures` downloads the ClamAV signatures, so it needs internet once.
- **Memory and CPU.** `worker-media` is capped at 2 CPUs and 18 GB (a ceiling, not a
  reservation). The optional `llm` service adds 2 CPUs and 6 GB. A machine with less memory may
  need a local override with lower caps.
- **Data.** Use `docker compose down`; `down -v` deletes the database and storage volumes.
- **Sign-in.** Google sign-in is optional; leave the Google variables empty and use email.
- **Sample data.** `cd apps/api && uv run python scripts/seed_dev.py`.

## AI and speech providers locally

| Role | Today (`ai.yaml`) | Local option |
| --- | --- | --- |
| Transcription | `faster-whisper` `small.en`, local | Works as is, no key |
| Alignment | `wav2vec2-ctc`, local | Works as is, no key |
| Key points and gist grading | `groq` and `ollama` both disabled | Enable `ollama` (`qwen3:4b-instruct`) in a local config file and start the `llm` profile. No key; nothing leaves the machine |
| Shadow feedback text | Disabled (same entries) | Same `ollama` entry |
| Speech assessment | `fake-assessment` only, disabled (exception E2) | No real provider yet (#80); see Stage 1b |

Groq cannot be enabled by configuration alone. `ai/policy.py` makes a hosted entry eligible only
when the call's `CallContext` carries consent, a region and a population listed on the entry, and
the text tasks in `modules/grading/jobs.py` call `text_tasks.run_task` without a context. Using
Groq locally would need a code change and an API key, and would send gists to Groq.

## Stage 1: the local milestone, in order

1. **Bring the stack up on the owner's machine (new item).** Check the Docker version, let the
   models download, sign up through Mailpit and run one upload through to a transcript. Fix what
   breaks.
2. **Local AI configuration (new item).** A local-only file loaded through
   `LISTENUP_AI_CONFIG` that sets `enabled: true` and `accepted: true` on the `ollama` entry for
   `extract_key_points`, `grade_gist` and `shadow_feedback`, started with
   `docker compose --profile llm up`. Confirm that the model tag pulls. The shipped `ai.yaml`
   stays unchanged.
3. **A personal check of gist feedback.** Five to ten of the owner's own gists. This is a light
   stand-in for the teacher golden set (#106) and provider acceptance (#109), which stay launch
   gates.
4. **Backups.** The existing opt-in profile (`docker compose --profile backup up backup`,
   ADR 0032) or a simple `pg_dump` routine.
5. **Dependency updates.** Merge or close the waiting Dependabot pull requests.
6. **Optional (new item).** One start command that also serves the built web app, in place of a
   separate `pnpm dev`.

## Stage 1b: nice to have locally

- **Shadow feedback.** #291 (speed spike), then #80 (real speech provider), then #82 and #83
  (merged, kept open until a real provider exists), #84 (feedback and the learner retry, gap G-9),
  #85 and #86. The launch target is under 50 s per round; B3 measured a p95 of 81.9 s on two
  threads ([report](spikes/21-b3-round-latency.md)). A slower round may be acceptable for one
  local user, so #291 need not block #80 locally. The B4 benchmark (#22) belongs here.
- **YouTube links.** #17, #37, #38, #46, #40, in that order (`docs/workflow.md`).
  `youtube_intake_enabled` stays off by default and can be set locally once the chain exists. The
  legal question (OQ-6) still applies to private use; the owner decides.

## Stage 2: the public launch

- **Server and deploy:** #112 (reinstall Docker on the stage 0 host and deploy a release
  candidate), production configuration, HTTPS, SMTP, live Google sign-in (#158).
- **Launch checks:** #114 and decisions D-1 to D-6, #155, #94, #216, #232, #233, #99, #98, #118.
- **AI quality for other learners:** #106, #107, #109, #110, #111, and proposals P-1, P-2, P-4.
- **Legal:** #102, #103, #113, and the YouTube halves of #105 and #93. Written legal advice is
  needed before the beta.
- **Operations:** alerts and observability (ADR 0031), off-site nightly backups and the first
  restore test.
- **Beta:** #115.

Multi-user isolation is already built (row-level security, `test_access_cross_learner.py` on
every route); the public stage adds only the live checks.

## Decisions for the owner

1. Gist feedback locally: Ollama on the owner's machine, or off for now.
2. Shadow feedback locally: build it now and accept slower rounds, or wait for #291.
3. YouTube links for private use: build the chain, or stay upload-only.
4. The owner's machine (OS, memory, CPU) decides whether the default resource caps fit.
