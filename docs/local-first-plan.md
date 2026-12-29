# Local-first plan

Prepared 2026-12-28 from `main` at `4452797` (after PR #278). The owner wants to use ListenUp on
a local machine first and go public later. This plan sorts the remaining work into what a single
local user needs, what is nice to have locally, and what waits for the public launch. It is a
planning document: no code, migration or ADR changed, and TDD does not apply (documentation only,
`docs/testing.md` "Applicability").

Issue states were read from GitHub on 2026-12-29. The plan was reviewed that day against the code;
the stack had not yet been run locally.

## Summary

Running locally first removes most of the remaining work. The production deploy, legal review,
launch acceptance run, load and speed gates, real-device checks and formal AI calibration all
belong to the public launch.

The practice path (upload, transcript, Blind, Dictation, Transcript marks, Cards, Shadow
recording) is built and runs through the local Compose stack. For daily personal use three things
are missing:

- **A checked local setup.** Nobody has run the full stack end to end on the owner's machine.
- **Gist feedback.** No text-AI provider is enabled, so every gist shows "Feedback unavailable".
  The self-hosted Ollama entry can be enabled locally without a key, but it needs a Compose
  override and a speed check first (Stage 1, step 5).
- **Shadow feedback and YouTube links.** Both are unbuilt and optional for local use. Shadow
  feedback is required for the public launch (Stage 2).

## What "usable locally" means

1. `docker compose up --build` starts the backend, and `pnpm dev` serves the web app at
   http://localhost:5173.
2. Sign-up works with email and signs you in at once; the app sends no verification email. Other
   mail, such as a password reset, arrives in Mailpit at http://localhost:8025.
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
- **Tools.** Docker Desktop on WSL 2, Node, and the pnpm version pinned in `apps/web/package.json`.
- **Network.** The local passwords are public in this repository, so the ports must be private. That
  depends on #301, which publishes them on 127.0.0.1 only; until it is merged, `main` publishes them
  on every network interface. Do not run `pnpm dev --host`. The microphone also needs `localhost`: browsers
  refuse it on a plain-HTTP network address.
- **The first start is slow.** `media-models` downloads the Whisper and wav2vec2 models, and
  `media-signatures` downloads the ClamAV signatures.
- **Internet is needed regularly, not once.** The models are downloaded once, but the scanner refuses
  virus signatures older than seven days (ADR 0049). An upload that cannot be scanned is refused and
  its original is deleted, so it must be uploaded again. After a week or more offline, connect and
  let `media-signatures` update before uploading.
- **Memory and CPU.** WSL 2 gets about half of the machine's memory by default. On a 16 GB
  machine, raise it in `%UserProfile%\.wslconfig` (about 10 GB). The
  `worker-media` cap of 18 GB is a ceiling, not a reservation; lowering it adds no memory. The
  speech models need about 2.8 GB per process, or about 5.6 GB for two (ADR 0034). The media
  worker has two job slots, so two speech jobs can run at once. `llm` is capped at 6 GB, so two
  speech processes and `llm` can together exceed 10 GB. Check them running together.
- **Data.** Use `docker compose down`; `down -v` deletes the database, the clips and any backup in
  local storage.
- **Sign-in.** Google sign-in is optional; leave the Google variables empty and use email.
- **Sample data.** `cd apps/api && uv run python scripts/seed_dev.py`.

## AI and speech providers locally

| Role | Today (`ai.yaml`) | Local option |
| --- | --- | --- |
| Transcription | `faster-whisper` `small.en`, local | Works as is, no key |
| Alignment | `wav2vec2-ctc`, local | Works as is, no key |
| Key points and gist grading | `groq` and `ollama` both disabled | Enable `ollama` (`qwen3:4b-instruct`) in a local config file and start the `llm` profile. No key; nothing leaves the machine |
| Shadow feedback text | Disabled (same entries) | None yet: no code calls `shadow_feedback` until #84 |
| Speech assessment | `fake-assessment` only, disabled (exception E2) | No real provider yet (#80); see Stage 1b |

Groq cannot be enabled by configuration alone. `ai/policy.py` makes a hosted entry eligible only
when the call's `CallContext` carries consent, a region and a population listed on the entry, and
the text tasks in `modules/grading/jobs.py` call `text_tasks.run_task` without a context. Using
Groq locally would need a code change and an API key, and would send gists to Groq.

## Stage 1: the local milestone, in order

1. **Prepare the machine.** Install Docker Desktop and pnpm and set the WSL memory limit.
2. **Safe defaults before the first run.** Merge #301. It publishes ports on loopback only and adds
   `.gitattributes` to keep Unix line endings (a Windows checkout otherwise changes the hash-locked
   AI prompts). #299, which replaces a Vite version with a critical advisory, is merged. #297, #298,
   #283 and #287 have failing checks, so fix or close them one at a time; none blocks local use.

   **On an existing Windows checkout, check the files out again.** Pulling #301 does not rewrite
   files that are already on disk, and neither does `git checkout -- .`. After pulling it, run this
   in each existing checkout. `git reset --hard` discards uncommitted changes to tracked files, so
   continue only if `git status --short` shows none:

   ```sh
   git status --short
   git rm -r -q --cached .
   git reset --hard
   git ls-files --eol    # no line should contain "w/crlf"
   ```
3. **Bring the stack up.** Let the models download, sign up, and take one upload through the whole
   plan. Fix what breaks.
4. **Real backups, before relying on it.** The `backup` profile writes to the same storage volume
   as the clips, and it covers the database only (ADR 0032). Copy the dumps and the storage data to
   another drive, and test one restore.
5. **Local gist feedback.**
   - `infra/compose/compose.yml` does not pass `LISTENUP_AI_CONFIG` to the containers, so a local
     Compose override must set it for `api` and `worker` and mount the file. The shipped `ai.yaml`
     stays unchanged.
   - Set `enabled: true` and `accepted: true` on the `ollama` entry, and start the `llm` profile.
   - Measure before accepting it. A call is limited to 30 s in configuration, but the AI lane stops
     a job at 60 s in code (`platform/jobs.py`), and feedback shows as unavailable after 30 s
     (`gist_feedback_timeout_seconds`). Two CPUs may be too slow for a 4B model: raise
     `LISTENUP_LLM_CPUS` first. If it still does not fit, a code change to the lane limit is needed.
6. **A personal check of gist feedback.** Five to ten of the owner's own gists. This is a light
   stand-in for the teacher golden set (#106) and provider acceptance (#109), which stay launch
   gates.
7. **Optional (new item).** One start command that also serves the built web app, in place of a
   separate `pnpm dev`.

## Stage 1b: nice to have locally

- **Shadow feedback.** Optional here, but required for the public launch (Stage 2). #291 (speed spike), then #80 (real speech provider), then #82 and #83
  (merged, kept open until a real provider exists), #84 (feedback and the learner retry, gap G-9),
  #85 and #86. The launch target is under 50 s per round; B3 measured a p95 of 81.9 s on two
  threads ([report](spikes/21-b3-round-latency.md)). A slower round may be acceptable for one
  local user, so #291 need not block #80 locally. `modules/grading/jobs.py` refuses every provider
  except the fake one (exception E2), so #80 must also lift that check. #22 (B4) is closed, but its
  last comment says the benchmark itself had not been run; settle that first.
- **Score trends across sessions** (#88), once there are scores to show.
- **YouTube links.** #17, #37, #38, #46, #40, in that order (`docs/workflow.md`).
  `youtube_intake_enabled` stays off by default and can be set locally once the chain exists. The
  legal question (OQ-6) still applies to private use; the owner decides.

## Stage 2: the public launch

- **Server and deploy:** #112 (reinstall Docker on the stage 0 host and deploy a release
  candidate), production configuration, HTTPS, SMTP, live Google sign-in (#158).
- **Launch checks:** #114 and decisions D-1 to D-6, #155, #94, #216, #232, #233,
  #234, #99, #98, #118. The nightly cross-browser run has not passed since 2026-10-31: Firefox fails
  the keyboard paths.
- **Shadow scoring, a launch requirement** ([owner decision of 2026-11-23, #119](https://github.com/abubakar1010/ListenUp/issues/119#issuecomment-7104062123)):
  - Speed: #291 brings a round under 50 s on the stage 0 host, or the owner picks a fallback (a
    relaxed target, more CPU or a GPU).
  - Filler words: the #22 benchmark (B4) passes, or filler counts ship labelled "estimate". The
    issue is closed, but the benchmark has not been recorded as run.
  - Real provider: #80, which also lets #82 and #83 close.
  - Features: #84 (written feedback), #85 (three-round comparison) and #86 (patterns and exercises).
  - Quality: #107, #110 and #111 below. The #107 recordings have the longest lead time.
- **AI quality for other learners:** #106, #107, #109, #110, #111, and proposals P-1, P-2 and P-4 in
  the [#114 test map](validation/114-acceptance-test-map.md#proposed-issues-not-created).
- **YouTube intake:** #17, #37, #38, #46, #40, in that order. It is in scope for launch behind its
  flag, which stays off in production until the legal review clears it (`docs/workflow.md`). #19
  still needs its hand-labelled check before creator captions can be used (ADR 0056); until then,
  captioned videos are transcribed like any other.
- **Design:** #117, the remaining reviews of the built screens against the final design.
- **Release images:** #231 (amd64 and arm64). A nice-to-have, because the stage 0 host is x86 (#119).
- **Legal:** #102, #103, #113, #181, and the YouTube halves of #105 and #93. Written legal advice is
  needed before the beta.
- **Operations:** alerts and observability (ADR 0031), off-site nightly backups and the first
  restore test.
- **Beta:** #115.

Multi-user isolation is already built (row-level security, `test_access_cross_learner.py` on
every route); the public stage adds only the live checks.

## Decisions for the owner

Recommended answers, from the 2026-12-29 review:

1. Gist feedback locally: try Ollama, and keep it only if it is fast enough.
2. Shadow feedback locally: wait. Use the app for a week or two first.
3. YouTube links for private use: stay upload-only for now.
