# Local gist feedback with Ollama

Opt-in, for one local machine. The self-hosted `qwen3:4b-instruct` model extracts key points
and grades gists (FR-BL-6); no key is needed and gists stay on the machine (NFR-AI-7).
Without this, every gist shows "Feedback unavailable".

**Not run live yet.** Only the configuration has been checked (`docker compose config` and
`tests/unit/test_compose_ollama.py`). Whether the model is fast enough is unknown.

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
  after 30 s; a later result still appears. These limits are unchanged and must be measured
  against real gists.
- `llm` gets 2 CPUs and 6 GB. If it is slow, raise `LISTENUP_LLM_CPUS` (or `LISTENUP_LLM_MEMORY`)
  in the shell before starting.
- `llm` publishes no port; only the containers of the stack reach it.
- `infra/compose/ai.ollama.yaml` marks the model as accepted although its golden set has not
  passed (NFR-AI-6). That is for local use only: `ai.yaml` and production stay as they are.
- After editing that file, restart `api` and `worker`; they read it once.
