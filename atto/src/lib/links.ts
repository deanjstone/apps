import { createLinks } from "@/lib/links-core"

// shadcn strips comments when it installs a file, so link-check finds this file by a string in code.
export const VENDORED_BY = "link-check:vendored"

export const REGISTRY = {
  "revision": 3,
  "domain": "app.example.invalid",
  "cookieDomain": "app.example.invalid",
  "tailnetHost": "tailnet-host.example-tailnet.invalid",
  "entries": [
    {
      "id": "shell",
      "name": "myargus",
      "description": "Portal, plans and the system map",
      "bucket": "internal",
      "status": "live",
      "host": "app.example.invalid",
      "path": "/",
      "hosting": "pages",
      "access": false,
      "switcher": true,
      "routes": [
        "/plans",
        "/plans/:slug"
      ],
      "probe": {
        "status": 200
      }
    },
    {
      "id": "reader",
      "name": "Read",
      "description": "Read-later & article library",
      "bucket": "internal",
      "status": "live",
      "host": "app.example.invalid",
      "path": "/reader/",
      "hosting": "pages",
      "access": false,
      "switcher": true,
      "routes": [],
      "probe": {
        "status": 200
      }
    },
    {
      "id": "knowledge",
      "name": "Knowledge",
      "description": "Semantic AI knowledge graph",
      "bucket": "internal",
      "status": "live",
      "host": "app.example.invalid",
      "path": "/knowledge/",
      "hosting": "pages",
      "access": false,
      "switcher": true,
      "routes": [],
      "probe": {
        "status": 200
      }
    },
    {
      "id": "briefings",
      "name": "Briefings",
      "description": "Daily ops briefing and memory review",
      "bucket": "internal",
      "status": "live",
      "host": "app.example.invalid",
      "path": "/briefings/",
      "hosting": "pages",
      "access": false,
      "switcher": true,
      "routes": [],
      "probe": {
        "status": 302
      }
    },
    {
      "id": "jobs",
      "name": "Jobs",
      "description": "Job roles open for review",
      "bucket": "internal",
      "status": "live",
      "host": "app.example.invalid",
      "path": "/jobs/",
      "hosting": "pages",
      "access": false,
      "switcher": true,
      "routes": [],
      "probe": {
        "status": 200
      }
    },
    {
      "id": "budget",
      "name": "Budget",
      "description": "Sample app",
      "bucket": "external",
      "status": "live",
      "host": "app.example.invalid",
      "path": "/",
      "hosting": "tunnel",
      "access": false,
      "switcher": true,
      "routes": [],
      "probe": {
        "status": 200
      }
    },
    {
      "id": "stockade",
      "name": "Stockade",
      "description": "Sample inventory",
      "bucket": "external",
      "status": "live",
      "host": "app.example.invalid",
      "path": "/",
      "hosting": "pages",
      "access": false,
      "switcher": true,
      "routes": [],
      "probe": {
        "status": 200
      }
    },
    {
      "id": "ops",
      "name": "Ops hub",
      "description": "Issues, PRs, waves and the notice board",
      "bucket": "external",
      "status": "live",
      "host": "app.example.invalid",
      "path": "/",
      "hosting": "tunnel",
      "access": true,
      "switcher": true,
      "routes": [
        "/promotions/:owner/:repo"
      ],
      "probe": {
        "status": 302
      }
    },
    {
      "id": "mail",
      "name": "Mail",
      "description": "The shared agent inbox",
      "bucket": "external",
      "status": "live",
      "host": "app.example.invalid",
      "path": "/",
      "hosting": "worker",
      "access": true,
      "switcher": true,
      "routes": [],
      "probe": {
        "status": 302
      }
    },
    {
      "id": "watchtower",
      "name": "Watchtower",
      "description": "Infra health, live from the collector",
      "bucket": "external",
      "status": "live",
      "host": "app.example.invalid",
      "path": "/",
      "hosting": "pages",
      "access": false,
      "switcher": true,
      "routes": [],
      "probe": {
        "status": 200
      }
    },
    {
      "id": "capture",
      "name": "Quick Capture",
      "description": "Phone-first capture into the vault inbox",
      "bucket": "external",
      "status": "live",
      "host": "app.example.invalid",
      "path": "/",
      "hosting": "tunnel",
      "access": true,
      "switcher": false,
      "routes": [],
      "probe": {
        "status": 302
      }
    },
    {
      "id": "taskview",
      "name": "TaskView",
      "description": "Third-party task manager, internals out of scope",
      "bucket": "external",
      "status": "live",
      "host": "app.example.invalid",
      "path": "/",
      "hosting": "tunnel",
      "access": true,
      "switcher": false,
      "routes": [],
      "probe": {
        "status": 302
      }
    },
    {
      "id": "atto1",
      "name": "atto1",
      "description": "EV charging, range and maintenance log",
      "bucket": "external",
      "status": "planned",
      "host": "app.example.invalid",
      "path": "/",
      "hosting": "pages",
      "access": false,
      "switcher": false,
      "routes": [],
      "probe": null,
      "note": ""
    },
    {
      "id": "t3",
      "name": "T3 Code",
      "description": "T3 Code behind Cloudflare, replaced by the tailnet route",
      "bucket": "external",
      "status": "planned",
      "host": "app.example.invalid",
      "path": "/",
      "hosting": "tunnel",
      "access": true,
      "switcher": false,
      "routes": [],
      "probe": null,
      "note": ""
    },
    {
      "id": "board",
      "name": "Notice board",
      "description": "Moved into the ops hub",
      "bucket": "external",
      "status": "redirect",
      "host": "app.example.invalid",
      "path": "/",
      "hosting": "pages",
      "access": false,
      "switcher": false,
      "redirect": "ops",
      "routes": [],
      "probe": {
        "status": 301
      }
    },
    {
      "id": "knowledge-host",
      "name": "Knowledge (old host)",
      "description": "Subdomain the knowledge app left for app.example.invalid/knowledge/",
      "bucket": "external",
      "status": "redirect",
      "host": "app.example.invalid",
      "path": "/",
      "hosting": "pages",
      "access": false,
      "switcher": false,
      "redirect": "knowledge",
      "routes": [],
      "probe": {
        "status": 200
      },
      "note": "Still answers 200 until my lands; then 301."
    },
    {
      "id": "read",
      "name": "Read (old host)",
      "description": "Retired subdomain, the reader lives at app.example.invalid/reader/",
      "bucket": "external",
      "status": "retired",
      "host": "app.example.invalid",
      "path": "/",
      "hosting": "pages",
      "access": false,
      "switcher": false,
      "routes": [],
      "probe": null
    },
    {
      "id": "edms",
      "name": "EDMS",
      "description": "Public host retired, EDMS is tailnet-only",
      "bucket": "external",
      "status": "retired",
      "host": "app.example.invalid",
      "path": "/",
      "hosting": "tunnel",
      "access": false,
      "switcher": false,
      "routes": [],
      "probe": null
    },
    {
      "id": "watchtower-api",
      "name": "Watchtower API",
      "description": "Worker API behind the watchtower dashboard",
      "bucket": "api",
      "status": "live",
      "host": "app.example.invalid",
      "path": "/watchtower",
      "hosting": "worker",
      "access": false,
      "switcher": false,
      "routes": [],
      "probe": {
        "status": 404
      },
      "note": "No route at the base; anonymous probes see 404."
    },
    {
      "id": "reader-api",
      "name": "Reader API",
      "description": "Worker API behind the reader",
      "bucket": "api",
      "status": "live",
      "host": "app.example.invalid",
      "path": "/reader",
      "hosting": "worker",
      "access": false,
      "switcher": false,
      "routes": [],
      "probe": {
        "status": 404
      },
      "note": "No route at the base; anonymous probes see 404. argus still names the retired api.read host for this Worker."
    },
    {
      "id": "jobs-api",
      "name": "Jobs API",
      "description": "Worker API behind the jobs app",
      "bucket": "api",
      "status": "live",
      "host": "app.example.invalid",
      "path": "/jobs",
      "hosting": "worker",
      "access": false,
      "switcher": false,
      "routes": [],
      "probe": {
        "status": 404
      },
      "note": "myargus workers/jobs-api/wrangler.toml."
    },
    {
      "id": "budget-api",
      "name": "Budget API",
      "description": "Budget's API on the server, reached through the tunnel",
      "bucket": "api",
      "status": "live",
      "host": "app.example.invalid",
      "path": "/budget",
      "hosting": "tunnel",
      "access": false,
      "switcher": false,
      "routes": [],
      "probe": {
        "status": 404
      },
      "note": "Tunnel ingress path rule."
    },
    {
      "id": "reader-api-host",
      "name": "Reader API (old host)",
      "description": "Retired per-app API subdomain",
      "bucket": "api",
      "status": "retired",
      "host": "app.example.invalid",
      "path": "",
      "hosting": "worker",
      "access": false,
      "switcher": false,
      "routes": [],
      "probe": null
    },
    {
      "id": "email-mcp",
      "name": "Email MCP",
      "description": "MCP tools for the shared agent inbox",
      "bucket": "mcp",
      "status": "live",
      "host": "app.example.invalid",
      "path": "/email",
      "hosting": "worker",
      "access": false,
      "switcher": false,
      "routes": [],
      "probe": null
    },
    {
      "id": "memory",
      "name": "Memory MCP",
      "description": "Persistent memory for agents",
      "bucket": "mcp",
      "status": "live",
      "host": "app.example.invalid",
      "path": "/mcp",
      "hosting": "worker",
      "access": false,
      "switcher": false,
      "routes": [],
      "probe": {
        "status": 401
      },
      "moveTo": {
        "host": "app.example.invalid",
        "path": "/memory"
      },
      "note": "Decision 7: moves to app.example.invalid/memory; the old host stays as an alias for a window."
    },
    {
      "id": "t3-tailnet",
      "name": "T3 Code (tailnet)",
      "description": "T3 Code over Tailscale Serve",
      "bucket": "tailnet",
      "status": "live",
      "port": 9100,
      "hosting": "tailnet",
      "access": false,
      "switcher": false,
      "routes": [],
      "probe": null
    },
    {
      "id": "vaultwarden",
      "name": "Vaultwarden",
      "description": "Self-hosted password manager, tailnet only",
      "bucket": "tailnet",
      "status": "planned",
      "port": 9101,
      "hosting": "tailnet",
      "access": false,
      "switcher": false,
      "routes": [],
      "probe": null,
      "note": "Not deployed yet (server docs/services.md)."
    },
    {
      "id": "taskview-tailnet",
      "name": "TaskView (tailnet)",
      "description": "TaskView over Tailscale Serve, the route MCP clients use",
      "bucket": "tailnet",
      "status": "live",
      "port": 9102,
      "hosting": "tailnet",
      "access": false,
      "switcher": false,
      "routes": [],
      "probe": null
    },
    {
      "id": "loop-state",
      "name": "Loop-state MCP",
      "description": "The AFK loop's shared state, over Tailscale Serve",
      "bucket": "tailnet",
      "status": "live",
      "port": 9103,
      "hosting": "tailnet",
      "access": false,
      "switcher": false,
      "routes": [],
      "probe": null
    }
  ]
} as const

export const { appUrl, routeUrl, apiUrl, mcpUrl, tailnetUrl, switcherApps, COOKIE_DOMAIN } = createLinks(REGISTRY)

export type LinkId = (typeof REGISTRY.entries)[number]["id"]
