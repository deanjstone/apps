# Deploying myargus: the deploy branch

Production deploys only from the `deploy` branch. Merging to `main` builds and tests but
deploys nothing. The owner moves `deploy` forward to a commit already on `main`, and that
push runs the production workflows. Model and decisions are kept in the private tracker. Pilot work and owner steps are tracked there too.

## What deploys from where

| Event | `ci.yml` | `deploy-reader-api.yml` | `deploy-jobs-api.yml` | `release.yml` |
|---|---|---|---|---|
| PR (same repo) | build, test, CF Pages **preview** | — | — | — |
| push to `main` | build, test the touched workspaces, **no deploy** | — | — | — |
| daily (`daily-full.yml`, 15:00 UTC) | the whole suite, every workspace | — | — | — |
| push to `deploy` | build, deploy **production**, health check | deploy the Worker if `workers/reader-api/**` changed | deploy the Worker if `workers/jobs-api/**` changed | `Test before release` (`scripts/release-gate.sh`, no suite), then tag the releasable tracks |
| `workflow_dispatch` | — | deploys only when run on `deploy`; skipped on any other ref | same | manual release retry; skipped on any other ref |

Nothing in myargus deploys by hand in normal use. `deploy.sh` (`shell`, `stockade`,
`reader-api`) and `pnpm --filter @myargus/jobs-api deploy` remain as break-glass
paths for a promotion that cannot run.

The CF Pages projects keep `main` as their production branch. A deploy push passes
`--branch=main` to `wrangler pages deploy`, which is what makes it production.

## Versions: cut on promotion

A version is cut by the `deploy` push, never by a `main` merge. `release.yml` first runs `Test before release (main CI plus the daily full run)`, and Release `needs` it, so a blocked gate means no version. The deploy push runs
no test suite.
`scripts/release-gate.sh` passes when both halves hold, and names the one that failed:

1. **main CI half.** Every push run on `main` for the exact promoted SHA is green, and one is a green
   `CI` run. That run may be scoped: a push to main tests the workspaces it touched.
2. **Daily full half.** The latest `daily-full.yml` run on `main` is green and under 24 hours old, and
   its `Daily full suite passed` job succeeded. `daily-full.yml` calls `ci.yml` at 15:00 UTC (02:00
   local time), which builds and tests every workspace and forces the tests. A red or stale run blocks
   promotion until fixed: fix the cause, rerun it or dispatch `Daily full`, then dispatch `Release` on `deploy`.

The deploy push's own `ci.yml` run still looks up main's run of the SHA (`scripts/main-check-reuse.sh`,
issue): all green skips its repeated gate, a red or cancelled run fails it, and no run or one still
going runs the gate in full, forced and uncached, because that job deploys the Pages projects.
Release then runs semantic-release through `scripts/release-with-retry.sh` for each track (vendored from private-repo with `release-gate.sh`, `release-proof.sh`, `release-scripts-check.sh` and `release-scripts.lock`: synced with `scripts/sync-release-scripts.sh`, never edited here; `ci.yml` runs the drift check on every push and PR, and private-repo tests the script bodies), which
re-syncs to the remote tip of `deploy`, retries a rejected push (three attempts), and releases only
while that tip is the tested SHA; a newer promotion has its own run and releases everything since
the last tag. The tracks:
`@myargus/db`, `@myargus/shell`, `@myargus/stockade` (tag `@myargus/<name>-vX.Y.Z`, only
when a commit in the promotion touched that path) and the repo root (`vX.Y.Z`, any commit).
A promotion carrying only `chore`, `docs`, `ci`, `refactor` or `test` commits deploys and
cuts no version. The job is skipped before a runner is claimed when no pushed commit could
release (a `feat`, `fix`, `perf` or `revert` header, a `!` header, or a breaking-change
note).

Release is **tag-only**: it creates the git tag and the GitHub Release, and commits nothing.
`package.json` versions and `CHANGELOG.md` stop moving; the tags and Releases are the record
(last changelog entry: root v1.2.0). A release commit pushed to `deploy` would fork it from
`main`, and promotion is a fast-forward push only. The tag lands on the promoted commit, so a
version is exactly what shipped.

- `deploy` must contain the last release tags (`v1.2.0` is on `8012b66`), so the first
  promotion must be a commit at or after it; an earlier one would re-release the history
  after it.
- A failed run is retried with `gh workflow run release.yml --ref deploy`. Any other ref is
  refused, so a dispatch cannot tag an unpromoted commit.
- A rollback is a revert on `main` plus a promotion, so it cuts a `fix`-class version only
  if the revert is typed `fix` or `revert`.

## See what is merged but not deployed

```bash
git fetch origin && git log --oneline origin/deploy..origin/main
```

## Promote

Run it from a T3 **approval-required** thread or a terminal. The deploy gate asks for live
approval there and denies it in any other permission mode.

```bash
scripts/promote.sh --dry-run <sha>   # what would ship, and the exact push
scripts/promote.sh <sha>             # git push origin <sha>:refs/heads/deploy
gh run list --branch deploy --limit 5
```

`<sha>` is any commit on `origin/main`, not only a release tag. `scripts/promote.sh main`
promotes the tip of `origin/main`. The push is fast-forward only: the script refuses a SHA
that is not on `main` or that would move `deploy` backwards.

It also refuses a commit whose message carries the skip-CI marker (a bracketed skip phrase,
or a `skip-checks: true` trailer), under `--dry-run` too. GitHub runs no workflow for a
push whose head commit carries the marker, and the release bot adds it to the
`chore(release)` commit on `main`, so promoting that commit moves `deploy` and deploys
nothing. The refusal prints the nearest commit below it without the
marker and the command to run, `scripts/promote.sh <that-sha>`. The script never swaps the
SHA itself: the deploy gate approves the literal command, so it must be the SHA you read.
When no such commit is ahead of `deploy`, there is nothing deployable yet.

## Roll back

A rollback is a deploy, and it never force-pushes `deploy`:

1. `git revert <bad-sha>` on a branch, open a PR, merge it to `main`.
2. `scripts/promote.sh <the revert's SHA on main>`.

## Manual deploys

`./deploy.sh <app>` refuses to run unless the checkout's `HEAD` is `origin/deploy` with no
uncommitted changes. Deploy from a checkout of `deploy`:

```bash
git fetch origin deploy && git switch --detach origin/deploy
./deploy.sh shell
```

`./deploy.sh verify <target>` is a read-only health check and is not guarded.

An app that `links.json` marks `access: true` sits behind Cloudflare Access, so an anonymous request gets a 302 to the Access login and the title, bundle and env checks cannot run. For those apps `verify` passes on a 302 whose `Location` is on `cloudflareaccess.com` and checks nothing more: it proves the route is live behind Access, not which build is behind it. An ungated app (stockade) keeps the full check.

## Gotchas

- **A push made with `GITHUB_TOKEN` triggers no other workflow.** A workflow that moved
  `deploy` would move the branch and deploy nothing. Promotion is therefore a local push
  with the owner's own credentials; `promote.sh` refuses to run inside GitHub Actions.
- **A push whose head commit carries the skip-CI marker runs no workflow.** `promote.sh`
  refuses it (above). If a marker commit was pushed to `deploy` anyway, `ci.yml` deploys
  everything on the next promotion, but `deploy-reader-api.yml` and `deploy-jobs-api.yml`
  are path-filtered on that push and the skipped range is lost to them: run each from
  `deploy` with `workflow_dispatch`.
- **Never squash-merge `main` into `deploy`.** It would fork the branches. Promotion is a
  fast-forward push only.
- **`deploy-reader-api.yml` and `deploy-jobs-api.yml` are path-filtered.** A promotion that
  brings no change under `workers/reader-api/` (or `workers/jobs-api/`) does not run the
  matching workflow, which is correct. When `deploy` is first created
  at a commit already on `main`, GitHub may see no changed files and skip it [speculation:
  GitHub's path filter for a newly created branch is not documented for this case]. That is
  harmless while the live Worker already matches `main`.
- **jobs-api needs its secrets set once.** `SUPABASE_JWT_SECRET`, `CF_ACCESS_CLIENT_ID` and
  `CF_ACCESS_CLIENT_SECRET` are Worker secrets (`wrangler secret put`, from
  `workers/jobs-api`); a deploy keeps them. Until they are set, and `JOBS_ORIGIN_HOST` in
  `wrangler.toml` stops being a placeholder, the Worker answers
  `503 {"error":"not_configured"}`.
- **Between merging the retargeted workflows and the first promotion, nothing deploys.**
  Create `deploy` straight after merging that change.
