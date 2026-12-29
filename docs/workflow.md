# How a story is built

One story, one session, one pull request. The aim is the fewest tokens for work that is right the first time: rework is the most expensive thing a session can do, so quality checks sit where they are cheapest, and every session stays small.

The same process applies to Claude Code and Codex. `CLAUDE.md` holds shared
project rules; `AGENTS.md` makes them discoverable to Codex. A fresh session in
either tool can build or review a story using the prompts below.

## The steps

1. **Ready (owner).** The issue has acceptance criteria and its dependencies are merged. A story whose blocker is open waits; it is not built around the gap. Actual-server performance validation may be deferred under the development/staging policy below; implementation dependencies remain blockers.
2. **Plan (complex stories only).** A story that adds a module, changes the data model, or touches security, privacy or AI grading starts with a plan of 10 to 15 lines: files to change, data changes and migration, risks, and the tests that prove each acceptance criterion. The owner approves or corrects it before any code.
3. **Build with TDD.** Follow [the testing policy](testing.md): write and run a focused failing test before implementing each behavior, make it pass, then refactor with tests green. Bug fixes start with a failing regression test. Record actual red/green evidence and acceptance-criterion-to-test mappings as you work. Run targeted tests during each cycle; run the full applicable checks once before the pull request (the checklist below). Prepare one pull request for the story; open it when requested, following `CLAUDE.md`.
4. **CI.** Every pull request, and every push to `main`, runs the full suites, coverage reporting and the vulnerability scan. Pull requests build the backend images only when an image build input changed; `main` always builds them. Pull requests also require at least 90% coverage of changed executable lines in each application. A red build is fixed in the same pull request.
5. **Review.** A fresh session in Claude Code or Codex reviews the pull request using the review prompt below. In Claude Code, `/code-review <number> medium` is available when that command is installed. Its findings and the owner's answers to policy questions are fixed in the same pull request, followed by the affected checks. Re-review material changes; required CI checks must pass before merge. Review actual red/green evidence, assertion quality, uncovered branches and relevant failure cases per `docs/testing.md`; CI cannot establish test-first chronology.
6. **Merge (owner).** Merge, close the session, and start the next story from `main`.

For #95 only, the owner approved upload-only completion without the unimplemented
#38 dependency during PR #172 review remediation. #38 remains outside scope and
future YouTube processing must inherit the sandbox before it ships (ADR 0049).
This exception does not waive functional/security validation or enable YouTube.

For #57 only, the owner has resolved the open #48 dependency as satisfied by its
merged implementation, while #48 remains open for NFR-USE-1 validation under #118
([ADR 0043](adr/0043-transcript-dependency-readiness.md)). This does not mark the
usability criterion passed, waive it, or extend the actual-server performance
deferral to usability. Other unresolved dependencies retain the Ready rule above.

Owner decisions of 2026-10-28 (backlog index #119):

- #113 depends on #102 (the OQ-6 legal review). That dependency is treated as
  satisfied for the build, as for #95 and #57 above. #102 and #103 are assumed
  cleared for the build; the #103 texts are drafts on `main` and need no new
  session. Nothing in the build waits on them.
- The assumption does not clear the launch gates. Written legal advice is still
  needed before the beta (#115), before launch, and before `youtube_intake_enabled`
  is switched on in production (see `docs/legal/README.md`). YouTube intake stays
  in scope for launch behind that flag (D10) and the repository default stays off.
- Other open dependencies keep the Ready rule above. In particular the YouTube
  chain runs in order (#17, #37, #38, then #46 and the YouTube halves of #93 and #105, then #40 and #113), and Shadow grading
  (#80, then #82 to #86) waits on #21 and #22. Under exception E4 below, #21 and
  #22 run on GitHub's Arm runners and no longer wait for the host (#16).

Run two or three sessions at once on stories that touch different areas. Each has its own branch and pull request, so nothing needs merging by hand.

For #80, owner exception E2 (approved 2026-10-28) permits the speech assessment
port, output schema, `ai.yaml` registration and a fake second provider (AT-22)
without #21 or #22. The real-model local provider and B3 budget criterion still
wait for both. #82–#86 may be built against the fake provider only after the port
is merged; other dependencies still apply. This does not close #80. See
[ADR 0074](adr/0074-speech-assessment-contract-split.md).

Owner exception E4 (approved 2026-11-01, [#119 comment](https://github.com/abubakar1010/ListenUp/issues/119#issuecomment-6559104401))
moves the speech benchmarks off the stage 0 host: #21 (B3), #22 (B4), the B1 to
B4 rerun in #233 and the open #232 criteria run on the GitHub-hosted
`ubuntu-24.04-arm` runner from a `workflow_dispatch` workflow, in parallel with
#16 and outside the host lock. The method in that comment is required: record the
runner facts, limit each run to 2 threads in a `--cpus=2` container without swap,
run each benchmark on at least 3 workflow runs and judge the worst run's p95, and
label every result "CI-runner evidence (E4)". The repository is public, so only
openly licensed or consented-for-release audio may be used, never learner,
golden-set, YouTube or voice-consent recordings; #22 stops and asks the owner if
no suitable open corpus exists. #17, B5 and the load test (#94, #216), the gate
#155, the deploy #112, and #233's B5 run, `mem_limit` and learner capacity stay on
the real host; one spot check there confirms or replaces the runner figures once
the host exists. E4 amends ADR 0073 decision 3.

Each cloud task already has an isolated checkout; use it without creating a
worktree unless the owner asks. Start a new story from current `main` on one
unused branch, or use the owner's named branch. At the start of every session,
validate the current branch with `.github/scripts/check-branch-name.sh` and apply
the mandatory `<type>/<readable-kebab-purpose>` policy in `CLAUDE.md`; rename an
invalid local-only branch before editing. Continue PR fixes on that PR's branch.
Report the branch at the start; never carry unrelated changes into a PR.

Verify setup in the actual environment. Claude Code may run its session-start
hook; Codex follows saved environment installation/startup instructions. Neither
a hook configuration nor a saved script proves services are running. Check the
dependencies, database and storage needed by the story before validation.

## Development checks and the pre-launch performance gate

Development may be completed locally or with GitHub Actions before a cloud server
is provisioned ([ADR 0039](adr/0039-performance-validation-before-launch.md)). All
applicable functional, security, integration, migration, coverage and independent
review requirements still apply. Required CI must be green before merge.

GitHub-hosted performance checks detect regressions on the recorded runner; they
do not establish latency on the eventual deployment. No additional benchmark job
is introduced by this policy. Existing uninstrumented performance checks remain
required when applicable. When available, Actions may also orchestrate measurements
on the actual stage-0 host, for example through a self-hosted runner; the execution
host, workload and real adapters determine whether the result qualifies.

Only actual-server performance criteria may move from a story's development gate
to the mandatory **pre-launch gate**. Record each as **deferred until staging —
unverified**, link its unchanged target and evidence requirements to the open
[launch validation tracker #155](https://github.com/abubakar1010/ListenUp/issues/155),
and retain the gap in the story's validation record and PR. A development story may
then close without claiming that criterion passed. Missing functional evidence,
security tests, implementation dependencies or model-quality validation cannot be
waived through this exception.

Before public launch, provision the server (#16), deploy the release candidate
(#112), run the applicable System Design §12 benchmarks and end-to-end §1 targets,
and independently review the recorded evidence. The release owner verifies tracker
#155 is satisfied; an absent server, failed result or missing evidence blocks launch.
This is a documented release gate, not an automated GitHub deployment protection.

## Choosing the model

| Story | Plan step | Claude Code | Codex |
| --- | --- | --- | --- |
| Contained UI, CRUD endpoints, tests, documentation | No | Sonnet | Available coding model, standard/medium reasoning |
| New module or data model change | Yes | Opus to plan, Sonnet to build | Strongest available coding model with high reasoning to plan; standard/medium reasoning to build the approved plan |
| Security, privacy, AI grading, cross-module | Yes | Opus | Strongest available coding model with high reasoning for plan and implementation |
| Review of a pull request | No | Opus | Strongest available coding model with high reasoning, in a fresh session |

These are task recommendations, not automatic model switches or claims that
Claude and Codex models are equivalent. Select a model your account offers;
reasoning controls and labels vary by client. When a control is unavailable,
use the most capable available model for complex work and reviews. Changing
models does not replace plan approval or independent review.

`.claude/agents/` holds reusable specialist guidance (backlog planning, UX, UI
design and document synchronization). Claude Code can use those agent definitions;
Codex can read the relevant file as instructions and apply it with its available
tools. The files do not automatically register Codex agents, skills or slash
commands. Read `.claude/agents/docs-sync.md` when synchronizing design documents.
Keep sessions focused; delegate only when the owner requests it.

## Prompt template for a story session

```
Story: #<number> <title>. Read the issue first.
Tool: <Claude Code or Codex>. Branch: <compliant named branch, or create one from main>.
Area: <module and directories>. Do not change: <areas owned by other open work>.
ADR range: <owner-assigned range, or none if no new ADR is needed>.
The session prompt controls ADR assignments; #119 records them. Follow
docs/adr/README.md: check open PRs and unmerged branches before using a number.
If no range is assigned, ask the owner before work requiring a new ADR.
Plan first: <yes or no>. If yes, stop after the plan and wait for approval.
Read CLAUDE.md and docs/workflow.md; in Codex also follow AGENTS.md.
Read docs/conventions.md for the areas you touch. Read the design documents only
where an acceptance criterion needs them.
Follow docs/testing.md: failing test first, minimal implementation, green, refactor.
Record actual red/green outcomes and map acceptance criteria to named tests.
Done means every applicable item of the checklist in docs/workflow.md. Prepare
one PR for the story; open it when requested, including an explicit done criterion
of one PR (CLAUDE.md). Do not merge; the owner merges after review and passing CI.
```

## Prompt template for a review session

Start a new session so the reviewer does not inherit the builder's conversation.
It may use either tool; changing tools is optional.

```
Review PR #<number> in abubakar1010/ListenUp against its base branch.
Read CLAUDE.md, docs/workflow.md and the conventions for the changed areas;
in Codex also follow AGENTS.md. Read the issue's acceptance criteria and cited
design sections/ADRs. For design synchronization, read .claude/agents/docs-sync.md.
Check correctness, security, regressions, scope, acceptance criteria and validation.
Check actual red/green evidence, assertion quality and uncovered branches per
docs/testing.md; CI cannot prove test-first chronology.
Report actionable findings with severity, file/line, impact and suggested fix.
List policy contradictions as questions for the owner; do not invent decisions.
Distinguish confirmed findings from assumptions and checks you could not run.
Review only: do not edit, commit, push or merge. If there are no findings, say so
and identify any remaining validation gaps.
```

The builder addresses the review findings and the owner's decisions in the same
PR. A review-only session remains read-only unless the owner changes its task.

## Done checklist

Before opening the pull request:

- [ ] Every acceptance criterion maps to a named test, including relevant boundary, denial and failure cases, or an appropriate documentation-only check; unmet criteria are listed and block completion of the story, except actual-server performance criteria explicitly deferred and tracked under the policy above.
- [ ] Each behavior change has actual red/green evidence; bug fixes have a regression test observed failing before the fix. Applicability notes follow `docs/testing.md`.
- [ ] Changed-code coverage meets the gate; uncovered branches and assertion quality have been reviewed. Skipped or blocked checks are disclosed and required checks must pass before merge.
- [ ] Backend changed: `uv run ruff format --check .`, `uv run ruff check .`, `uv run mypy`, `uv run lint-imports`, then the full coverage and uninstrumented performance commands in `docs/testing.md` with PostgreSQL and S3 required for integration tests.
- [ ] Migrations (when the schema changed): `uv run alembic upgrade head`, `uv run alembic check`, `uv run alembic downgrade -1` and back up; a new table with `user_id` has the `own_rows` policy and explicit grants.
- [ ] API changed: `uv run python scripts/export_openapi.py` and `pnpm api:generate`, with the generated files committed; each new route is in `tests/integration/access_registry.py`.
- [ ] Web changed: `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm test:coverage`, `pnpm build`, `pnpm size`, and `pnpm e2e`.
- [ ] A significant decision has an ADR in `docs/adr/`; a new convention for an area is added to `docs/conventions.md`.
- [ ] Commits follow the rules in `CLAUDE.md`.
- [ ] The PR describes the resulting behavior, relevant checks and outcomes, skipped/unrun checks with reasons, and any owner decisions still needed. Mark unrelated checks not applicable; do not claim unrun checks passed.

Before merge: required CI is green, fresh-session review is complete, findings
are addressed and policy questions are resolved. The owner merges. Model choice
and a passing local check do not replace these gates.

## Avoid

- One long session that coordinates many helpers: each step resends the whole history, and helpers start cold.
- Pull requests that carry several stories: they are slow to review and hide bugs.
- Repeating the full suites while working: CI runs them on every pull request update.
- Assuming Claude hooks, slash commands or GitHub event wakeups exist in Codex. Check CI when handing off or when the owner resumes work; use event-driven follow-up only where it is configured.
