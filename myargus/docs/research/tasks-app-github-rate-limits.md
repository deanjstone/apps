# Cross-repo GitHub Tasks view: query strategy & rate-limit budget

Research for issue, child of wayfinder map issue ("Cross-repo GitHub Tasks view").

Scope: pick a query strategy (REST vs GraphQL, batching, incremental vs full poll) for a Cloudflare Worker + Cron Trigger that pulls issues/PRs/check-runs/reviews across all `example-owner/*` repos into the shared myargus Supabase project, using a fine-grained PAT, without hitting GitHub rate limits or Cloudflare Worker limits.

**Verified 2026-07-26.**

---

## 1. Repo count (verified live)

```
gh repo list example-owner --limit 100 --json name | jq length
```

**64 total repos** owned by `example-owner` as of 2026-07-26.

Breakdown (`gh repo list example-owner --limit 100 --json name,isPrivate,isFork,isArchived`):

| Category | Count |
|---|---|
| Total | 64 |
| Forks | 12 |
| Archived | 32 |
| **Non-archived, non-fork ("active own repos")** | **27** |

A Tasks dashboard almost certainly wants only the 27 active, non-fork repos — archived repos are dead, and forks (`t3code`, `wiki`, `obsidian-cadence`, `clean-code-javascript`, etc.) aren't repos example-owner is triaging issues/PRs in day-to-day. All cost estimates below use **N = 27** as the working number, with the full 64 shown for contrast. The Worker should filter `gh repo list`/GraphQL's `viewer.repositories` by `isFork: false, isArchived: false` at collection time rather than hardcoding a repo list, so the count self-adjusts as repos are archived/created.

---

## 2. Rate limits (verified against GitHub's own docs)

Source: https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api and https://docs.github.com/en/graphql/overview/resource-limitations (fetched 2026-07-26).

**REST API:**
- Authenticated requests: **5,000 requests/hour** per user/token.
- GitHub Enterprise Cloud org members get a higher 15,000/hour limit — not applicable here (personal account).
- The docs do **not** differentiate fine-grained PATs from classic PATs on rate-limit numbers — both are "authenticated user" tokens and share the same 5,000/hour bucket. (Fine-grained PATs differ in *scoping*, not *quota*.)

**GraphQL API:**
- **5,000 points/hour** per user (same as REST's 5,000/hour headline number, but a completely separate bucket/currency — GraphQL cost is not "1 point = 1 request").
- GitHub App installations get 5,000 pts/hr (non-Enterprise) or 10,000 pts/hr (Enterprise Cloud) — not applicable, this is a PAT, not a GitHub App.
- `GITHUB_TOKEN` inside Actions is capped much lower (1,000 pts/hr/repo) — irrelevant here since the Worker uses its own PAT, not an Actions token.
- **Node-cost formula** (from GitHub's own docs): for each query, sum the `first`/`last` argument of every connection field used in the call, then **divide by 100 and round to the nearest whole number**. **Minimum cost per call is 1 point**, regardless of how small the query is.
- Confirmed live via `gh api graphql` (`rateLimit { limit cost remaining resetAt }` on a trivial single-repo query): `limit: 5000`, and a small single-connection query costs `1` point — consistent with the documented formula and its floor.

**Practical implication:** GraphQL's per-call cost floor is 1 point no matter how much you pack into one call (as long as the summed connection `first` args stay under ~100), which makes it dramatically cheaper than REST for this workload — REST charges 1 request per list-fetch *per repo per resource type*, GraphQL can fold many repos and resource types into a handful of 1-point calls via aliasing.

---

## 3. Query shape (GraphQL, minimized round trips)

REST would need, per repo, per poll: `GET /issues` (list, paginated), `GET /pulls` (list), then **per PR** a separate `GET /commits/{sha}/check-runs` and `GET /pulls/{n}/reviews` call — that's `2 + 2*openPRs` REST requests per repo, fanning out badly (a repo with 10 open PRs = 22 requests just for that repo).

GraphQL avoids the PR fan-out entirely: `PullRequest.reviewDecision` gives the aggregate review status (`APPROVED` / `CHANGES_REQUESTED` / `REVIEW_REQUIRED` / `null`) as a plain scalar field — no `reviews` connection traversal needed for a dashboard-level status. `Commit.statusCheckRollup.state` gives the aggregate CI status (`SUCCESS`/`FAILURE`/`PENDING`/`ERROR`/`EXPECTED`) for the PR's head commit in one nested field — no per-check-run connection needed either. Both were confirmed live via schema introspection (`gh api graphql -f query='{ __type(name: "PullRequest") { fields { name } } }'`) — `reviewDecision` and `statusCheckRollup` are real top-level fields, not something that has to be assembled from `checkSuites`/`reviews` connections.

### Per-repo query (single repo, full resource set)

```graphql
query RepoTasks($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    nameWithOwner
    issues(states: OPEN, first: 50, orderBy: {field: UPDATED_AT, direction: DESC}) {
      totalCount
      nodes {
        number
        title
        state
        url
        createdAt
        updatedAt
        assignees(first: 5) { nodes { login } }
        labels(first: 10) { nodes { name color } }
      }
    }
    pullRequests(states: OPEN, first: 50, orderBy: {field: UPDATED_AT, direction: DESC}) {
      totalCount
      nodes {
        number
        title
        state
        url
        createdAt
        updatedAt
        isDraft
        assignees(first: 5) { nodes { login } }
        labels(first: 10) { nodes { name color } }
        reviewDecision
        commits(last: 1) {
          nodes {
            commit {
              statusCheckRollup { state }
            }
          }
        }
      }
    }
  }
}
```

Point cost: connection `first` args here sum to `50 + 50 + 5+10 (per issue, only counted once for the *field*, not per node — GitHub's formula counts the connection field's own `first` arg, not a multiplication across parent nodes) + 5+10+1` ≈ well under 100 → **rounds to the 1-point floor.** One repo's full issue+PR+check+review data costs **1 GraphQL point**, in **1 HTTP round trip**.

### Batched multi-repo query (aliasing, fewer round trips)

GraphQL lets you alias multiple `repository()` calls into a single request body:

```graphql
query MultiRepoTasks {
  repo0: repository(owner: "example-owner", name: "myargus") { ...RepoFields }
  repo1: repository(owner: "example-owner", name: "watchtower") { ...RepoFields }
  repo2: repository(owner: "example-owner", name: "budget") { ...RepoFields }
  # ... up to ~10 repos per request, kept conservative to stay well clear of
  # GitHub's secondary/abuse rate limits (undocumented exact threshold;
  # GitHub's guidance is "keep concurrent/large queries modest")
  rateLimit { cost remaining resetAt }
}
fragment RepoFields on Repository {
  nameWithOwner
  issues(states: OPEN, first: 50, orderBy: {field: UPDATED_AT, direction: DESC}) {
    nodes { number title state url createdAt updatedAt
      assignees(first: 5) { nodes { login } }
      labels(first: 10) { nodes { name color } } }
  }
  pullRequests(states: OPEN, first: 50, orderBy: {field: UPDATED_AT, direction: DESC}) {
    nodes { number title state url createdAt updatedAt isDraft
      assignees(first: 5) { nodes { login } }
      labels(first: 10) { nodes { name color } }
      reviewDecision
      commits(last: 1) { nodes { commit { statusCheckRollup { state } } } } }
  }
}
```

Batching **10 repos per request** brings a full 27-repo poll down to **3 HTTP round trips** total (10+10+7), each still costing ~1 point (sums stay under the 100-divisor even with 10 repos aliased in, since the formula sums `first` args across the whole document — 10 repos × ~131 = 1310 → `/100` → 13 points, still trivial). Always include a top-level `rateLimit { cost remaining resetAt }` field (as done above) — free to add, and gives the Worker a live read of remaining budget to log/alert on without spending a separate REST call on `GET /rate_limit`.

---

## 4. Cost estimate for a full poll cycle (N = 27 active repos)

Using the batched-by-10 shape above:

- **Requests:** `ceil(27 / 10)` = **3 HTTP round trips per poll**.
- **GraphQL points:** each batched request of ~10 repos costs roughly `(10 repos × ~131 summed connection args) / 100` ≈ **13 points**, rounded — so **~35–40 points total per full poll cycle** across all 27 repos. Even a conservative doubling for headroom (label/assignee lists that turn out larger than estimated, or bumping `first: 50` → `first: 100` on issues/PRs) stays under **100 points per poll**.
- Against the **5,000 points/hour** budget, that's **under 2% of the hourly budget per poll**, meaning the Worker could poll **every single minute** and never approach the GraphQL limit on cost alone (would still need the CF Cron minimum-interval and CPU-time constraints checked separately — see §6).
- If REST were used instead: 27 repos × (1 issues-list + 1 PRs-list + 2 requests per open PR for check-runs/reviews) — with a realistic ~5 open PRs/repo average, that's `27 × (2 + 5×2)` = **324 REST requests per poll**, i.e. **~6.5% of the 5,000/hour REST budget per poll**. Still technically fine at low cadence, but an order of magnitude more expensive than GraphQL and it scales linearly with open-PR count rather than staying flat — GraphQL is the clear choice.

**Conclusion: GraphQL, batched ~10 repos/request, costs on the order of tens of points per full poll — nowhere close to the 5,000/hour ceiling at any reasonable cadence.**

---

## 5. Incremental (since-timestamp) polling vs. full re-fetch

Given the cost estimate above (a full poll of all 27 repos costs roughly **1% of the hourly GraphQL budget**), incremental polling buys essentially nothing on the *GitHub rate-limit* axis — the bottleneck was never going to be GitHub's API budget at this repo count and this cadence.

Where incremental *would* help:
- **Cloudflare Worker CPU time** — parsing/transforming JSON and building Supabase upsert payloads for 27 repos' full open-issue/PR sets every run costs more *active CPU* than diffing only changed items. This matters more on Workers Free (10ms CPU cap, see §6) than Paid.
- **Supabase write volume** — full re-fetch means re-upserting every open issue/PR every poll (idempotent upserts, but still bandwidth + DB write load), vs. incremental only touching rows that actually changed.
- **GitHub Search API's `updated:>timestamp` qualifier** exists (`search/issues?q=repo:owner/name+updated:>2026-07-26T00:00:00Z`) but that's a REST Search endpoint with its own separate, *stricter* rate limit (30 requests/minute for search, per GitHub's docs, not covered by the general 5,000/hour bucket) and doesn't return check-run/review data anyway — would need a second round trip regardless. **Not worth introducing for this use case.**

**Recommendation: skip since-timestamp incremental polling.** At N=27 repos and the point-costs calculated above, full re-fetch every cycle is simpler, has no state-tracking failure modes (missed cursor, clock skew, "since" watermark drift), and costs a trivial fraction of the GitHub budget. Revisit only if repo count grows an order of magnitude (hundreds of repos) or cadence needs to drop below ~5 minutes — neither is the current shape. The Worker should still do an **upsert-with-diff on write** (Supabase `ON CONFLICT DO UPDATE` keyed on `(repo, number)`, only touching rows whose `updatedAt` actually changed) to keep DB write volume sane, even though the *fetch* itself stays a full re-poll.

---

## 6. Cloudflare Cron Trigger / Worker execution constraints

Sources: https://developers.cloudflare.com/workers/configuration/cron-triggers/ and https://developers.cloudflare.com/workers/platform/limits/ (fetched 2026-07-26 via Cloudflare's own docs).

**Current repo config:** `<checkout>/workers/reader-api/wrangler.toml` is the only Worker in the monorepo today (`myargus` root's `wrangler.toml` is a Pages project, not a Worker). It has no `[triggers]`/`crons` block — **no existing Cron Trigger precedent in this repo** — and no explicit plan-tier declaration (Cloudflare's Free/Paid plan is an **account-level billing setting**, not something `wrangler.toml` states). It does declare a `[browser]` binding (Browser Rendering), which is a signal the account is provisioned for more than the bare Free tier, but this could not be confirmed as "Workers Paid" from repo config alone — **verify directly in the Cloudflare dashboard (Workers & Pages → Plans) before finalizing budget/cadence.**

**Cron expression granularity:** Cloudflare's cron syntax (5-field, Quartz-like) supports per-minute granularity — `* * * * *` (every minute) is a documented example. There is **no explicit "minimum interval" restriction stated in the docs beyond the account's Cron Trigger *count* limit** (below); nothing stops a `*/1` or `*/5` cadence syntactically.

**Account-level Cron Trigger limits** (from the Limits page's table):

| Feature | Workers Free | Workers Paid |
|---|---|---|
| Number of Cron Triggers per account | 5 | 250 |
| CPU time (Cron Trigger invocation) | 10 ms | 30 sec (< 1hr interval) / 15 min (≥ 1hr interval) |
| Subrequests | 50/request | 10,000/invocation (configurable up to 10M) |
| Wall-clock ceiling for Cron Trigger invocations | 15 min | 15 min |
| Requests/day | 100,000/day | No limit |

**This is the real constraint, not GitHub's API.** On **Workers Free**, a Cron-triggered invocation gets only **10ms of active CPU time** and **50 subrequests total**. For this workload: 3 batched GraphQL requests (well under 50 subrequests) is fine on the subrequest axis even on Free — but adding Supabase upserts (likely batched into a handful of REST/PostgREST calls, still under 50) keeps it plausible. The tighter constraint is **CPU time**: 10ms of *active* JS execution (not wall-clock — waiting on `fetch()` I/O doesn't count) has to cover JSON-parsing 3 GraphQL responses (each holding up to 10 repos × 50 issues × 50 PRs of nested JSON) and building Supabase upsert payloads. That is very likely to exceed 10ms of active CPU on Free, even though it would sail through in wall-clock time.

**Recommendation: confirm the account is on Workers Paid before shipping this** (reader-api's Browser Rendering binding suggests it likely already is, but this needs a dashboard check, not an assumption). On Paid, 30 seconds of CPU time and up to 10,000 subrequests per invocation make this workload trivial — no batching-for-CPU-survival tricks needed, and the design in §3–4 (3 round trips, tens of GraphQL points) fits comfortably.

---

## 7. Recommended poll cadence

**Recommendation: every 15 minutes** (`*/15 * * * *`).

Reasoning:
- **GitHub GraphQL budget is not the constraint** — even hourly polling would use ~1% of the 5,000 pts/hr budget; 15-minute polling (4×/hour) still only spends ~4-5% of the hourly GraphQL budget, leaving enormous headroom for manual dashboard refresh clicks, debugging, or adding more repos later.
- **Cloudflare account Cron Trigger count limit is 5 on Free / 250 on Paid** — a single Cron Trigger for this Worker is nowhere near either ceiling, so cadence isn't constrained by *trigger count*, only by *per-invocation* CPU/subrequest budget (§6), which 15-minute spacing doesn't stress any harder than 5-minute spacing would (each invocation's cost is independent of cadence — the constraint is per-run, not cumulative, since Workers don't accumulate CPU budget across invocations).
- **A dashboard replicating "Orca ADE's Tasks sidebar" is a triage tool, not a real-time feed** — issue/PR state doesn't need sub-5-minute freshness for a human glancing at a cross-repo backlog view. 15 minutes balances "feels current" against not over-engineering polling frequency for a low-churn personal-project backlog (27 active repos, not a high-traffic org).
- If it later turns out check-run/CI status freshness matters more (e.g. wanting near-real-time "this PR just went green" signal), that's better solved with a **GitHub webhook** (`pull_request`, `check_suite`, `issues` events → a Worker HTTP endpoint) layered on top of the cron poll as a fast-path, rather than shortening the cron interval — polling every 1-2 minutes to chase near-real-time freshness would be wasteful given webhooks solve that exact problem for free. Out of scope for this ticket, but worth flagging as the natural follow-up if latency becomes a complaint.

**Bottom line strategy:** GraphQL, batched ~10 repos per aliased request (3 requests/poll for 27 active repos), full re-fetch every cycle (no since-timestamp incremental), Supabase upsert-with-diff on write, Cron Trigger every 15 minutes, on **Workers Paid** (confirm via CF dashboard, not assumed from repo config).
