# @myargus/edge

The engine for the example.invalid edge registry ([ADR-012](../../docs/decisions/adr-012-edge-layout.md), spec issue): a stateless module that validates the registry in [`edge/`](../../edge) and diffs it against a recorded snapshot of live Cloudflare. `plan()` makes no Cloudflare call and holds no credential. Around it sit the read-only snapshot reader and the plan command and job, below) and, in a later slice, the apply executor.

Why a `packages/` workspace: it is shared logic several later pieces import (reader, executor, drift job), it follows the repo's one-entrypoint rule (`src/index.ts`, resolved by alias, no build step), and turbo already selects and tests it like `@myargus/db`. The registry data stays in `edge/`; a change there selects this workspace in `scripts/check.sh`.

```ts
import { loadRegistry, plan, planMatches } from '@myargus/edge'

const result = plan(loadRegistry('edge'), snapshot) // snapshot: the JSON described below; optional third argument: external targets
```

## The registry

Three YAML files in `edge/`; each carries its field reference in a header comment.

| File | Holds |
|---|---|
| `apps.yaml` | `zone`, the `access` presets (`owner`, `service`; identity names only), `hosts`, and `api` (`host` plus `apps`, each at `<api host>/<app>`) |
| `exposed.yaml` | The only place a `public` or `app` host and an Access bypass may be declared, each with a `reason` |
| `modules.yaml` | In-app routes per UI host (id, path, label). Link-only: no Cloudflare resource |

Statuses: `live`, `alias` (old host still serving; hits tracked), `redirect` (301), `retired` (the only status that deletes), `planned` (applies nothing). Audiences: `owner`, `machine`, `public`, `app`; `guests` is reserved and refused for now. Platforms: `pages` and `worker` (with a target), `routes` (the api host), and adopt-only `tunnel` (DNS and Access only until its phase 4 cutover; it may name the Worker that takes it over as its target, which keeps that Worker's config registered). An api app is `live`, `retired` or `planned`: machine endpoints keep serving on the old host, which is an `alias` host entry.

## `plan(registry, liveSnapshot, externalTargets?)`

Returns `{ creates, updates, deletes, drift, aliases, errors }`, each list sorted (resource kind, then key) so two runs compare by content.

- **Diff by key.** DNS, Pages domain and Worker custom domain by hostname; Worker route by pattern (`<api host>/<app>/*`); Access app by domain (`example.invalid`, `*.example.invalid`, a host, or `<api host>/<app>/mcp`). Only these five kinds are touched.
- **What a host asks for.** `live`, `alias` and `redirect` hosts: a proxied DNS record, the Pages or Worker domain binding, and an Access app (`owner`: the apex's own app, or the wildcard for a subdomain; `machine`: `service`; `public` and `app`: a more specific `bypass` app, since the wildcard is owner-only). A `tunnel` host asks for the DNS record and the Access app only: no target and no domain binding. A live api app: its Worker route. Each declared bypass: a `bypass` Access app, once the api host is serving. `planned` and `retired` hosts ask for nothing.
- **Deletes only for `retired`.** A live resource keyed to a retired entry is a delete. Everything else the registry does not ask for is `drift` (`unowned`: no entry; `unexpected`: an entry, but not this resource) and is never deleted.
- **Alias report** per `alias` host: `lastHit`, `daysQuiet` (against the snapshot's `capturedAt`; a null hit in the window counts as the whole window, no analytics row as unknown), the registered `callers`, `callersLeft` and `safeToRetire` (14 quiet days and no callers).
- **Errors.** Any validation error returns the errors and no changes: no plan from an invalid registry or snapshot can be trusted.

Validation errors (`code`, `file`, `subject`, `message`):

| Code | Fails when |
|---|---|
| `duplicate-host`, `duplicate-path-key` | a hostname, api path key, bypass or module path is listed twice |
| `bad-name` | a host, app, target, worker, module id or path is malformed, or an api path is not `/<app>` |
| `bypass-outside-api`, `bypass-bad-path` | a bypass is not under the api host, or is not exactly `/<app>/webhook/*` or `/<app>/mcp` |
| `bypass-missing-verify`, `bypass-bad-verify` | a bypass has no `verify`, or one other than `hmac` or `bearer` |
| `bypass-outside-exposed` | a `bypass` key appears in `apps.yaml` |
| `exposed-missing-reason` | an `exposed.yaml` entry or bypass has no reason |
| `app-missing-signup` | an `app` entry lacks `signup: invite` |
| `undeclared-exposure`, `exposed-unknown-host`, `exposed-audience-mismatch` | a `public` or `app` host has no `exposed.yaml` entry, or an entry has no host or the wrong audience |
| `bad-status`, `bad-audience`, `audience-reserved`, `bad-platform`, `missing-target` | an enumerated value is wrong, `guests` is used, or a non-planned entry has no platform and target (routes and tunnel need no target) |
| `bad-canonical`, `canonical-not-allowed` | an alias or redirect does not name a `live` canonical host, or another status has one |
| `retire-has-callers`, `retire-not-quiet` | a retired entry still lists callers, or the snapshot shows a hit inside 14 days |
| `bad-transition` | a `planned` entry already has a live resource (that is a step back) |
| `target-not-deployed` | a live host or api app names a Pages project or Worker the snapshot does not list as deployed and the target is not in `packages/edge/external-targets.txt` |
| `api-host-missing`, `api-host-not-live` | `api.host` has no host entry, or a live api app sits on a host that is not live |
| `missing-preset`, `module-unknown-host`, `invalid-shape`, `invalid-snapshot` | a preset is missing, a module names no host, or a document or snapshot has the wrong shape (also an unknown field) |

## The stored-plan check

`planMatches(stored, recomputed)` returns `{ match, differences }`. The PR job stores its plan; the apply job recomputes it for the deploy SHA and aborts unless `match` is true. It compares `creates`, `updates`, `deletes` and `errors`. `drift` and `aliases` describe the world on the day of the snapshot, so they are reported and never compared: a day passing under an alias, or a hand-made resource appearing, does not make a reviewed plan stale.

## The recorded live snapshot

One JSON document, the normalised result of a read-only pass over Cloudflare (`src/reader.ts` writes it; a test fixture is a hand-written one). Fields the engine does not list here are ignored.

```json
{
  "capturedAt": "2026-11-21T00:00:00Z",
  "deployed": { "pages": ["myargus", "reader"], "workers": ["reader-api"] },
  "dns": [{ "name": "reader.example.invalid", "type": "CNAME", "proxied": true }],
  "pagesDomains": [{ "hostname": "reader.example.invalid", "project": "reader" }],
  "workerDomains": [{ "hostname": "ops.example.invalid", "worker": "ops-ui" }],
  "workerRoutes": [{ "pattern": "api.example.invalid/reader/*", "worker": "reader-api" }],
  "access": [
    { "domain": "*.example.invalid", "preset": "owner" },
    { "domain": "api.example.invalid/reader/mcp", "preset": "bypass" }
  ],
  "analytics": { "windowDays": 30, "hosts": { "old-reader.example.invalid": { "lastHit": "2026-11-07T00:00:00Z" } } }
}
```

| Field | Meaning |
|---|---|
| `capturedAt` | ISO date-time of the read. Alias `daysQuiet` is measured against it, so the engine has no clock |
| `deployed` | Names of the Pages projects and Workers that exist: what a `live` entry's target must be in |
| `dns` | One row per record: `name`, `proxied` (the only field compared), optional `type` |
| `pagesDomains`, `workerDomains` | Hostname bindings, with the Pages `project` or the `worker` |
| `workerRoutes` | `pattern` (`host/path*`) and its `worker` |
| `access` | One row per Access app: `domain` (host, `*.zone`, or `host/path`) and a `preset`: `owner`, `service` or `bypass` |
| `analytics` | Optional. `windowDays` is how far back the Analytics read looked; each host's `lastHit` is an ISO time, or `null` for no hit in the window |

Add a scenario by dropping a small JSON into `test/fixtures/` and asserting on `plan()`; never on an internal helper or an API payload shape.

## The snapshot reader and the plan command

`src/cloudflare.ts` is the client the reader uses. It has two methods, `list` (a GET, following pages) and `graphql` (one POST, a query only: a mutation is refused before any request), and no way to change anything; a test asserts that and that the modules name no write verb. `src/reader.ts` builds the snapshot above from it:

| Snapshot field | Cloudflare call | `edge-plan` permission group |
|---|---|---|
| zone id | `GET /zones?name=<zone>` | Zone > Zone > Read |
| `dns` | `GET /zones/{zone}/dns_records` | Zone > DNS > Read |
| `workerRoutes` | `GET /zones/{zone}/workers/routes` | Zone > Workers Routes > Read |
| `workerDomains` | `GET /accounts/{account}/workers/domains` | Account > Workers Scripts > Read |
| `deployed.workers` | `GET /accounts/{account}/workers/scripts` | Account > Workers Scripts > Read |
| `pagesDomains`, `deployed.pages` | `GET /accounts/{account}/pages/projects` (a project's `domains`, minus `*.pages.dev`) | Account > Cloudflare Pages > Read |
| `access` | `GET /accounts/{account}/access/apps` | Account > Access: Apps and Policies > Read |
| `analytics` | `POST /graphql`, `httpRequestsAdaptiveGroups` by `clientRequestHTTPHost` and hour, latest hour per host | Zone > Analytics > Read |

Scope the token to the one zone (`example.invalid`) and the one account. The permission groups were checked against Cloudflare's OpenAPI spec (the `x-api-token-group` of each endpoint) on 26 Nov 2026.

How an Access app becomes a `preset`: a policy with decision `bypass` makes it `bypass`; else `non_identity` (service auth) makes it `service`; else `allow` makes it `owner`; a policy list with none of those (a reusable policy the list does not expand) is `unknown`, which the plan reads as an update, never as a match. One app with several destinations yields one row per domain. A Worker route with no Worker is recorded with an empty `worker`, so it shows as drift. The Analytics read looks back 14 days by default (`--analytics-days`); if it fails, or the zone's plan does not keep that much, the snapshot omits `analytics`, the plan carries a warning, and every alias reads `unknown`, never `safe to retire`. Every other read failing is fatal, because a partial snapshot would hide drift.

**Run it by hand** (needs the minted `edge-plan` token; `pnpm --filter @myargus/edge plan` runs `src/cli.ts`):

```bash
EDGE_PLAN_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... pnpm --filter @myargus/edge plan
pnpm --filter @myargus/edge plan --snapshot packages/edge/test/fixtures/empty-live.json   # no token, no network
```

| Option | Meaning |
|---|---|
| `--registry <dir>` | The registry to plan; default the repo's `edge/` |
| `--external <file>` | The external targets excused from `target-not-deployed`; default `<registry>/../packages/edge/external-targets.txt` |
| `--base-registry <dir>` | The registry before the change: the plan prints how the exposure list differs from it |
| `--snapshot <file>` | Plan against a recorded snapshot instead of reading Cloudflare |
| `--out-json`, `--out-md` | Write the stored plan (below) and the Markdown |
| `--commit`, `--edge-tree` | Recorded in the stored plan |
| `--analytics-days <n>` | How far back the Analytics read looks (default 14) |

It prints the plan as Markdown: the counts, creates, updates, deletes, drift (left alone), the alias report and the **exposure list**, which is `exposed.yaml`: every public or app-auth host and every Access bypass with its reason, and, given a base, what was added, removed or changed. Exit 0 is a plan (with or without changes), 1 a plan with validation errors (no changes proposed), 2 a usage, credential or Cloudflare-read problem. It refuses to run when any variable starting `EDGE_APPLY` is in the environment.

Migration phase 0 is adopting the live state: any entry still `planned` whose resources already exist in Cloudflare reports a `bad-transition` error.

## The plan job

`.github/workflows/edge-plan.yml` runs the command on a pull request to `main` and on a push to `main` that touches `edge/**`, `packages/edge/src/**`, `packages/edge/test/**`, `packages/edge/external-targets.txt` or the workflow file itself (the push run plans the merged commit itself, as the plan the apply job later checks), and on a manual run from `main`. A change to only `packages/edge/package.json` or the lockfile does not run it: a dependency bump is not a registry or engine change. Runner: `CI_RUNS_ON`, never a label in the file. It:

- posts the plan as **one comment**, updated in place (`scripts/edge-plan-comment.sh`, found by a marker line; cut to fit GitHub's size limit), and writes it to the job summary;
- stores the plan as the **artifact `edge-plan-<tree hash of edge/>`** (`git rev-parse HEAD:edge`), containing `edge-plan.json` and `edge-plan.md`, replaced when the same tree is planned again, kept 90 days;
- fails a pull request whose plan has errors (exit 1); a push to `main` only warns, so live drift cannot turn `main` red; a failed Cloudflare read (exit 2) fails the job.

**Where the stored plan lives, and why an artifact.** The apply job runs for a commit on `deploy`, which is a `main` SHA, not the pull request's head, so the plan is keyed by what it was made for: the tree hash of `edge/`, identical on both. A comment is editable by anyone with triage and does not exist for a push to `main`; a branch would give the plan job `contents: write`. An artifact needs no write access, exists for every run, and newest-wins by name. The cost is the 90-day expiry: an apply for a tree with no stored plan aborts, the safe side. If the upload fails (for example a full storage quota), the job warns and passes, so that tree has no stored plan until the workflow runs again. The file is a `StoredPlan` (`src/stored.ts`): `{ version: 1, edgeTree, commit, capturedAt, plan }`; the apply job looks the artifact up by `edge-plan-<edgeTree of the deploy SHA>`, recomputes `plan()`, and aborts unless `planMatches(stored.plan, recomputed).match`.

**Where the token comes from.** The job reads one secret from Bitwarden Secrets Manager with `bitwarden/sm-action` and the repository's existing `BWS_ACCESS_TOKEN`, the same way the deploy workflows read theirs: BWS key `MYARGUS_EDGE_PLAN_TOKEN` in the `actions` project, mapped to `EDGE_PLAN_TOKEN`; the account id comes from the existing `CLOUDFLARE_ACCOUNT_ID` mapping. The action maps by secret id, so the id sits in the repository variable `EDGE_PLAN_SECRET_ID`, which `an owner step (not in this cut) sets after it stores the token. Until it is set the job says so and passes. A repository secret holding the token itself was rejected: a second place for a Cloudflare token to live. The write-scoped token is never in this job's environment: the workflow reads one secret and names no other, a test pins that, and the command refuses to start if `EDGE_APPLY*` is set. Keep the write-scoped token out of the `actions` project, which `BWS_ACCESS_TOKEN` reads.

**Owner step** (issue): mint the token with the permission groups above, then `an owner step (not in this cut) (`--dry-run` first). It prompts for the token with `read -rs`, stores it, sets `EDGE_PLAN_SECRET_ID` and prints only `set` or `not set`.

## The route check

The registry alone owns hostname bindings (ADR-012, decision 6), so an app's `wrangler` config carries no `route`, `routes` or `custom_domain`. `src/routes.ts` reads those fields out of every config and compares them with the registry; it calls nothing and needs no token.

```bash
pnpm --filter @myargus/edge routes     # exit 0 clean, 1 findings, 2 a usage or read problem
```

It reads the repo's `wrangler.toml`, `.json` and `.jsonc` at the root and one level under `apps/`, `packages/` and `workers/` (TOML and JSON with comments; routes under `env.<name>` count too). CI runs it as part of this workspace's tests (`test/run-routes.test.ts` runs it on the committed configs), and `scripts/check.sh` and CI's Select step add this workspace whenever a `wrangler` config changes, because turbo cannot see that the tests read it.

| Code | Fails when |
|---|---|
| `route-in-config` | a config binds a route or custom domain the registry owns: remove it and declare it in `edge/apps.yaml`. A route listed in `legacy-routes.txt` is excused from this one only |
| `route-unregistered` | a config binds a host with no entry, a wildcard host, or an api path that is not the key `api.<zone>/<app>/*` of an api app |
| `route-outside-zone` | a config binds a host outside the zone |
| `route-retired` | the route is to an entry the registry marks `retired` |
| `route-platform-mismatch`, `route-worker-mismatch` | the registry serves that host from Pages, or maps the route to a different Worker than the config's `name` |
| `config-unreadable` | a config does not parse, or a route in it is not a pattern or a table with one |
| `registry-invalid` | the registry fails validation: nothing is compared against it |
| `legacy-route-stale`, `legacy-route-bad-line` | `legacy-routes.txt` lists a route no config carries any more (delete the line: the list only shrinks), or a line is malformed or repeated |

**`legacy-routes.txt`** (`<config path> <route pattern>`, `#` comments) lists the routes that predate the registry and still sit in a config: today `api.<zone>/jobs/*` in `workers/jobs-api` and `api.<zone>/reader/*` in `workers/reader-api`. It excuses "the config must not carry it" and nothing else, so the route must still match a registry entry and Worker. The app's migration (phase 3, machine endpoints) removes the route from its config and the line in one commit. Without this list the check would fail `main` on the day it landed, since wrangler would also have to stop declaring a route live Cloudflare still serves.

## The completeness check

The new-app recipe ([`docs/new-app-recipe.md`](../../docs/new-app-recipe.md)) needs an app's code and its registry entries together. `src/complete.ts` compares the two; it calls nothing and needs no token.

```bash
pnpm --filter @myargus/edge complete    # exit 0 complete, 1 findings, 2 a usage or read problem
```

It reads the same configs as the route check (the repo root and one level under `apps/`, `packages/` and `workers/`). A config with `pages_build_output_dir` is a Pages project; any other is a Worker. A Pages project must be the `target` of a host with `platform: pages`; a Worker the `target` of a host with `platform: worker` or the `worker` of an api app, in any status (a `planned` entry is the first step of the recipe). In the other direction, an entry that serves (`live`, `alias`, `redirect`) needs a config with its target's name, unless `external-targets.txt` lists the target with the reason its code lives in another repo.

| Code | Fails when |
|---|---|
| `app-not-registered` | a config deploys a Worker or Pages project no entry targets |
| `entry-without-code` | a serving entry's target has no config in this repo and is not in `external-targets.txt` |
| `config-no-name`, `config-unreadable` | a config has no `name`, or does not parse |
| `external-bad-line` | a line of `external-targets.txt` is not `<pages\|worker> <target>  # <reason>`, has no reason or is repeated |
| `external-stale` | a listed target now has a config in this repo, or no entry targets it: delete the line, the list only shrinks |
| `registry-invalid` | the registry fails validation: nothing is compared against it |

CI runs it as part of this workspace's tests (`test/run-complete.test.ts` runs it on the committed repo), and `scripts/check.sh` selects the workspace whenever `edge/` or a `wrangler` config changes.

## The generated links file

`generated/links.json` is the edge half of the private-repo links file (the shape of the vendored root `links.json`, frontend ADR-0004) generated from the registry, so the two cannot be typed twice:

```bash
pnpm --filter @myargus/edge links           # write it
pnpm --filter @myargus/edge links --check   # fail when the committed file is not what the registry generates
```

The `test/links.test.ts` run does the `--check` and fails with that command when the file is stale, so a registry change cannot land without it. The mapping:

| Registry | Link entry |
|---|---|
| the apex host | `internal`, path `/`, `routes` from its `modules.yaml` paths |
| any other host except the api host | `external`, id its first label, `routes` from its modules; `pages` hosting for a Pages platform, else `worker` |
| an api app | `api`, id `<app>-api`, host the api host, path `/<app>`, `worker` hosting |
| status `live`, `planned`, `retired` | the same status. `redirect` names its canonical's id. `alias` is a `live` entry whose `note` says what it is an alias of |
| audience `owner` or `machine` | `access: true`; `public` and `app` are `false` |
| `live` UI host that is not machine-only | `switcher: true`; everything else `false` |

Not in the registry, so fixed: the `name` is the id capitalised, there is no `description`, `probe` is `null` and `revision` is 1 (the registry's git history is the revision). The generated file has no `tailnetHost` and no `tailnet` entries: they are not edge resources, and the tailnet host is a private value that stays in the vendored `links.json` only (the Scrub scan allowlists that one file by name).

**Not yet what apps read.** `links.json` at the repo root is still the file `links.sh`, `link-check` and the apps use. It is vendored from frontend and checked against it, and it describes the live layout (path-mounted apps, `mcp.` hosts, probes) while every registry entry is still `planned`. Replacing it needs the frontend links tickets revised for ADR-012 (its `mcp` bucket has no place for `api.<zone>/<app>/mcp`) and migration phase 0 to adopt the live state first. Until then this file is the registry's projection, kept current and checked.

## Tests

`pnpm --filter @myargus/edge test` (vitest, single worker). The scenarios are the six recorded snapshots (`empty-live`, `matching-live`, `drifted-live`, `retired-entry`, `alias-with-callers`, `alias-quiet-14d`), one test per validation rule, the stored-plan check, and the registry committed in `edge/`; the route check over small configs and over the committed ones (`routes`, `run-routes`); the completeness check over small registries and configs and over the committed repo (`complete`, `run-complete`); and the links generator, its command and the committed `generated/links.json` (`links`, `run-links`). The reader and the command are tested over recorded Cloudflare responses in `test/fixtures/cloudflare/` (a fake `fetch`, no network); the workflow, the comment script and the owner step have bats tests in `scripts/tests/` (`edge-plan-workflow`, `edge-plan-comment`, `owner-step`). To add a reader case, drop the recorded response next to the others and assert on the snapshot, never on a request's shape beyond the method and path. `pnpm check` runs them whenever this package or a file under `edge/` changes.
