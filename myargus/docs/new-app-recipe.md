# Adding an app to example.invalid

The recipe from [ADR-012](decisions/adr-012-edge-layout.md) (decision 6 and "A new app"), spec issue. Adding an app is: **add registry entries, land the change, read the plan it posts, promote.** No Cloudflare dashboard click is part of it, and nothing here deploys: a deploy is the owner's Approve on the ops hub.

`pnpm --filter @myargus/edge complete` checks that the repo holds what this recipe asks for ([the check](#the-completeness-check)). `pnpm check` and CI run it as part of the edge tests.

## Decide the address and the audience

| The app is | Its address | Registry entry |
|---|---|---|
| a UI of its own | `<host>.example.invalid` | a `hosts` entry in `edge/apps.yaml` |
| a machine endpoint (API, MCP server, webhook) | `api.example.invalid/<app>/…` | an `api.apps` entry in `edge/apps.yaml` |
| a module of a PWA (`example.invalid`, `ops.example.invalid`) | a route inside the PWA's host | a `modules.yaml` entry only; no host, no Cloudflare resource |

Everything is owner-only behind Cloudflare Access unless declared otherwise, so the default audience is `owner` for a UI and `machine` for the api host. A `public` or `app` (app-managed auth) host, and a bypass, are legal only in `edge/exposed.yaml`, each with a written `reason`; an `app` entry needs `signup: invite`, and a bypass is only ever `api.example.invalid/<app>/webhook/*` (`verify: hmac`) or `/<app>/mcp` (`verify: bearer`). The header comment of each file in `edge/` is its field reference.

## The steps

1. **Reserve the name.** Add the entry with `status: planned`. A planned entry applies nothing, so it is safe to land before any code exists. For a Worker UI: `platform: worker`, `target: <worker name>`. For a Pages project: `platform: pages`, `target: <project>`. For an api app: `worker: <worker name>`.
2. **Add the app's code.** A Worker in `workers/<app>/` with a `wrangler.toml` whose `name` is the entry's `target` (or `worker`). A Pages project's config carries `pages_build_output_dir`. The config carries **no** `route`, `routes` or `custom_domain`: the registry alone binds hostnames, and `pnpm --filter @myargus/edge routes` fails one that does. A self-hosted-backed UI copies [`workers/ops-ui`](../workers/ops-ui/README.md): static assets with SPA fallback, `/api/*` forwarded over a Workers VPC binding by [`@myargus/edge-proxy`](../packages/edge-proxy/README.md), `workers_dev = false` and `preview_urls = false` so the address that bypasses Access does not exist. Code deployed from another repo has no config here: list it in [`packages/edge/external-targets.txt`](../packages/edge/external-targets.txt) with the reason.
3. **Check it locally.** `pnpm --filter @myargus/edge complete`, then `pnpm --filter @myargus/edge links` (the generated links file follows the registry) and `pnpm check`.
4. **Land it and read the plan.** The `edge-plan` workflow runs on a pull request (the plan is one comment on it) and on a push to `main` (the plan is in the run's job summary, there being no pull request). Read the plan, not the YAML: creates, updates, deletes, the drift it leaves alone, and how the exposure list changed. The same plan is stored as the artifact `edge-plan-<tree hash of edge/>`.
5. **Deploy the code, then flip to `live`.** An entry may be `live` only once its Worker or Pages project is deployed (`target-not-deployed` otherwise), unless its target is listed in `packages/edge/external-targets.txt`; so the code goes out first, by the app's own deploy workflow on `deploy`. Then a second change sets `status: live` and the plan shows what applying it creates: the DNS record, the domain binding or Worker route, the Access app. Read it again.
6. **Promote.** The owner's Approve on the hub's promotion card fast-forwards `deploy` to the commit. A push to `deploy` that touches `edge/**` runs the apply job, which recomputes the plan and aborts if it differs from the stored one (issue, not built yet: until it is, a `live` entry's plan is read and nothing applies it). After the apply, probe the new host.

A change to an existing app follows the same shape. Retiring one: mark it `retired` (the only status that deletes) once its `callers:` list is empty and a snapshot shows no hit for 14 days.

## The completeness check

An app is the code Cloudflare serves (a `wrangler` config in this repo) plus its entries. The check fails when one half is missing; it reads the registry and the configs only, calls no Cloudflare API and needs no token.

```bash
pnpm --filter @myargus/edge complete    # exit 0 complete, 1 findings, 2 a usage or read problem
```

| Code | Fails when | Fix |
|---|---|---|
| `app-not-registered` | a config deploys a Worker or Pages project that no entry targets (a host's `target`, an api app's `worker`) | step 1: add the entry, `planned` is enough |
| `entry-without-code` | an entry that serves (`live`, `alias`, `redirect`) targets a Worker or Pages project with no config in this repo | step 2: add the config, or list the target in `external-targets.txt` |
| `config-no-name`, `config-unreadable` | a config has no `name`, or does not parse | name it, or fix the syntax |
| `external-bad-line` | a line of `external-targets.txt` is not `<pages\|worker> <target>  # <reason>`, has no reason or is repeated | fix the line |
| `external-stale` | a listed target now has a config here, or no entry targets it | delete the line: the list only shrinks |
| `registry-invalid` | the registry fails validation: nothing is compared against it | read the `plan` errors ([packages/edge README](../packages/edge/README.md)) |

`planned` and `retired` entries ask for no code (a reserved name has none yet, and a retired one may already be deleted), but a config in the repo is satisfied by an entry of any status. What the registry must satisfy by itself (a reason on every exposure, a bypass only under the api host, no duplicates) is `plan()`'s validation, not this check.
