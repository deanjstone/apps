# Diagrams

How sparky works today: a static PWA over a committed seed dataset, how a screen's numbers are computed, and the check-and-push path. The hosted back end and the deploy are planned, not built.

Self-contained HTML/SVG diagrams drawn with the [diagram-design](https://github.com/cathrynlavery/diagram-design) Claude Code plugin in the house style of the shared `docs/diagrams/` set. Open a `.html` file in a browser. Each is theme-aware and fits a phone width.

| Diagram | Type | Flow | Step ids | Sources |
|---|---|---|---|---|
| [`architecture.html`](architecture.html) | Architecture | `arch` | `raw` `planned` `seedgen` `dataset` `spa` | `README.md`, `package.json`, `src/app/data.tsx` |
| [`screen-numbers.html`](screen-numbers.html) | Process | `view` | `load` `days` `gaps` `estimate` `price` `compare` `render` | `README.md`, `GLOSSARY.md`, `src/domain/` |
| [`build-deploy.html`](build-deploy.html) | Pipeline | `deploy` | `check` `push` `ci` `ff` `release` `host` | `README.md`, `package.json`, `.github/workflows/test.yml` |

Each step node is a `<g id="step-<flow>-<step>">`, the deep-link contract of the ops hub: the hub links `#/diagrams/<repo>/<path>#<step-id>`, and the page highlights the targeted step (`:target`). Anything inferred is marked `[speculation]` in the diagram or its source line.

## Not drawn

Not drawn: the raw data folder (private data), the screenshot script, the icon build and the bill match.

## Network

The diagrams use the system font stack and make no network request.

## Redrawing

The diagrams are hand-checked against their sources, not generated from them. After the sources change, redraw with the plugin and rerun its checks: `self_check.py` in the skill directory and `verify-geometry.py` in the plugin's `scripts/`.
