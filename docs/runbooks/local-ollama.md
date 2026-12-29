# Local gist feedback with Ollama

Opt-in, for one local machine. The self-hosted `qwen3:4b-instruct` model extracts key points
and grades gists (FR-BL-6); no key is needed and gists stay on the machine (NFR-AI-7).
Without this, every gist shows "Feedback unavailable".

**Speed not accepted yet.** On 2026-12-29 the override started and the model returned one valid
key-points result, but far too slowly for the time limits (see "First live run"). Gist grading
has not completed live, so expect "Feedback unavailable" for now.

## Start

From the repository root:

```sh
docker compose -f compose.yaml -f infra/compose/compose.ollama.yml --profile llm up --build
```

The first start downloads the model (a few GB) into the `ollama-models` volume. Feedback can work
once `llm-pull` has exited with code 0:

```sh
docker compose --profile llm ps -a llm-pull
```

For a gist that showed "Feedback unavailable" earlier, choose **Retry feedback**.

## Stop, or go back to the default

Use the same files and profile to stop, so that `llm` stops too. The model and your data stay
(do not add `-v`):

```sh
docker compose -f compose.yaml -f infra/compose/compose.ollama.yml --profile llm down
```

Then `docker compose up --build` starts the usual stack, with text AI off.

## Limits

- One call may take 30 s, a job on the AI lane 60 s, and the page shows "Feedback unavailable"
  after 30 s; a result that finishes later still appears. These limits are unchanged.
- `llm` gets 2 CPUs and 6 GB. If it is slow, raise `LISTENUP_LLM_CPUS` (or `LISTENUP_LLM_MEMORY`)
  in the shell before starting.
- `llm` publishes no port; only the containers of the stack reach it.
- `infra/compose/ai.ollama.yaml` marks the model as accepted although its golden set has not
  passed (NFR-AI-6). That is for local use only: `ai.yaml` and production stay as they are.
- After editing that file, restart `api` and `worker`; they read it once.

## First live run

One `extract_key_points` call, 2026-12-29, 118-word synthetic passage, `LISTENUP_LLM_CPUS=8`, 6 GB
limit. The PC was heavily loaded (CPU 78 to 100%, memory paging), so these are not benchmark
figures. The client time limit was raised for this call only.

| Measure | Result |
| --- | --- |
| Whole call, including loading the model | 165.9 s |
| Reading the prompt (430 tokens) | 17.4 s |
| Writing the answer (175 tokens) | 65.7 s |
| Memory used by `llm` | about 4.7 GiB |

Even without loading the model, the call missed both the 30 s and the 60 s limit.

Ollama started 9 threads although `llm` was limited to 8 CPUs, and it was throttled heavily. It
seems to count the CPUs it can see, not the Compose limit, so the default of 2 CPUs may suffer
more. No fix has been tested.

Still to measure on a quiet PC: a call with the model already loaded, `grade_gist`, and the
default 2 CPUs.
