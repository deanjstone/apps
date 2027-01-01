# CI on Blacksmith: the pattern, and how to copy it

myargus moved to the `deanjstone` organisation and Blacksmith runners on 17 Nov 2026
(issue 1463), and its CI was then tuned for speed (issue 519). This page is what the
next repo to move should copy, and what the measurements were.

## What is shared across the organisation

- **Free minutes:** 3,000 2-vCPU minutes a month for the whole organisation. A 4 vCPU runner
  uses 2 minutes per minute and an 8 vCPU runner 4. After that, $0.004 per 2-vCPU minute.
- **Concurrency:** one pool of runners for every repo.

So a repo's runner size is a cost to every other repo. The owner's rule (17 Nov 2026): stay
on 2 vCPU, and get the speed from the cache, the job shape and the setup. Ask for a bigger
runner only with measured numbers that show 2 vCPU cannot reach the target.

## Repo variables

Set per repo with `gh variable set <NAME> --repo deanjstone/<repo> --body '<value>'`.

| Variable | Value on Blacksmith | What reads it |
|---|---|---|
| `CI_RUNS_ON` | `["blacksmith-2vcpu-ubuntu-2404"]` | every CI job: `runs-on: ${{ fromJSON(vars.CI_RUNS_ON \|\| '"ubuntu-latest"') }}` |
| `DEPLOY_RUNS_ON` | `["blacksmith-2vcpu-ubuntu-2404"]` | deploy jobs |
| `PNPM_SETUP` | `action` | forces `pnpm/action-setup` and setup-node's pnpm cache: a Blacksmith runner reports `self-hosted` but has no pnpm |
| `CI_BUILD_RUNS_ON` | unset | sizes the heavy job alone, falling back to `CI_RUNS_ON`. Leave it unset unless the owner agrees to a bigger runner |

Runner labels live only in these variables, never in a workflow file.

## What Blacksmith gives with no setup

- **Turbo remote cache.** The runner exports `TURBO_API`, `TURBO_TEAM` and `TURBO_TOKEN`, so
  `turbo run` reads and writes a shared cache. Nothing to configure and no secret to add. The
  first run after a move is cold; from the second on, a push re-runs only the tasks whose
  inputs changed. Do not point `TURBO_CACHE_DIR` at a host directory: the VM is thrown away.
- **Faster `actions/cache`.** `setup-node` with `cache: pnpm` restores in 3 to 4s.

A cached test is only sound when its hash covers everything the test reads. myargus guards
that with `scripts/tests/turbo-cache-keys.bats`; copy the guard with the cache.

## The job shape

1. **One job for lint, typecheck, build and test.** Each extra job claims a runner, waits
   about 6s for it and repeats about 20s of checkout and install.
2. **No job that only decides whether another job runs.** myargus had a `Changes` job for
   the docs-only question; `Build` waited about 15s for it on every push. The question is now
   `Build`'s first step, and each later step skips on its answer.
3. **One concurrency group per commit on main,** never cancelled: every SHA needs its own
   verdict (trunk-health and verify-claim read it). Cancel in progress only on pull requests.
4. **Match test parallelism to the cores.** `CHECK_TEST_CONCURRENCY=auto` in
   `scripts/check.sh` runs one workspace per core, and CI passes it only on a Blacksmith
   runner, which the job has to itself.
5. **No retries.** A dedicated runner has no noisy neighbour to blame.

## Pieces to copy

| File | What it does | Repo-specific? |
|---|---|---|
| `scripts/ci-budget.sh` + `.github/ci-budget.json` | the job's last step reports the run, waiting, setup and each `check.sh` phase against a budget (phase times come from `check.sh` itself, because the API lags the last steps); a warning, not a failure, until `CI_BUDGET_ENFORCE=1` | only the budget file |
| `scripts/hooks/pre-push` + the root `prepare` script | lints changed files and typechecks affected workspaces before every push | needs oxlint and turbo |
| `scripts/check.sh` | the one list of steps the local check and CI both run | the workspace names at the top |
| `scripts/ci-docs-only.sh`, `scripts/main-check-reuse.sh` | the docs-only skip and the deploy push's reuse of main's run | no |
| `scripts/release-gate.sh` + `.github/workflows/daily-full.yml` | Release's gate: main's green (scoped) CI on the SHA plus a green daily full run under 24 hours old, so a push to main tests only what it touched and the deploy push runs no suite (issue 521) | the `RELEASE_GATE_*` env in `release.yml` |

## What was measured (myargus, 17 Nov 2026)

All 9 workspaces' tests, every test forced, coverage on, two or three samples each:

| Tests | 2 vCPU | 4 vCPU | 8 vCPU |
|---|---|---|---|
| One workspace at a time, 2 workers | 90s, 95s, 96s | 105s, 68s | 54s, 52s, 63s |
| Workspaces in parallel, 2 workers each | 93s, 92s, 113s | 60s, 53s | 24s, 22s, 32s |
| Workspaces in parallel, 1 worker each | 92s, 94s | 67s, 56s | 27s, 26s |
| One vitest run with every workspace as a project | 86s, 99s | 68s, 50s | 24s, 23s |
| Without coverage, one at a time | 76s | 70s | 45s |

- **2 vCPU is out of CPU:** no arrangement moves the tests off about 90s. Only cores do.
- **Coverage costs about 15%.** It stays: the thresholds are a check.
- **`isolate: false` was rejected.** It was no faster on 8 vCPU (30s against 32s), and on
  2 vCPU its 65 to 87s came with failing tests: stockade's files share mocked modules, so one
  file's `vi.mock` reaches the next. Files stay isolated.
- **Shuffled test order** found tests that depend on the order within a file. Those are bugs
  in the tests, and both are fixed: the shell's `App.test.tsx` and the reader's
  `lib/search.test.ts` each asserted a mock was never called while it still held an earlier
  test's calls. CI runs in file order.

Push to verdict on 2 vCPU:

| Push | Before (first Blacksmith run) | After |
|---|---|---|
| Misses every cache (lockfile, `tsconfig.base.json`) | 2m56s | 2m29s (every task forced, run 44076697715) |
| Typical: one app or a workflow changed | (cache was cold) | 1m10s to 1m29s (six runs) |
| Everything cached | (cache was cold) | under 1 minute |
| Docs only | two jobs | one job (not yet measured) |

The target was under 2 minutes at the median and under 3 at p95. The median is met. A push
that misses every cache stays over 2 minutes on 2 vCPU; on 8 vCPU it would be about 1m15s for
about 1.7 times the minutes.

## The deploy path, proven by a dry run

Two scratch workflows, generated from `ci.yml` and `release.yml` with the deploy and release
jobs cut out, ran on a scratch branch (deleted afterwards) against main's green run of
`090c894`:

| Path | Result |
|---|---|
| CI as a deploy push, main's run green | reuse `green`; bats, lint, typecheck and tests skipped; Build a cache hit; deploy outputs assembled and uploaded. 29s (run 44076697665) |
| Release gate, main's run green | install and check skipped (run 44076697715) |
| Release gate, no main run | the full forced check ran and passed in 2m03s (same run) |
| A push with nothing releasable | both gate jobs skipped (run 44076634311) |

`deploy-reader-api.yml`, `deploy-jobs-api.yml`, `deploy.sh` and `scripts/promote.sh` were not
changed.
