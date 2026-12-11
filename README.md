# Zaun status

The public status page of Zaun: **https://status.zaun.chat**

It checks every service once a minute and keeps 90 days of daily uptime. It opens an
incident when a check fails 3 times in a row, resolves it after 2 good checks, and sends an
ntfy alert when a service goes down or comes back. Maintainers post incidents and
maintenance as Markdown files in this repo.

- Page: `/` (refreshes itself every minute; works without JavaScript)
- JSON: [`/api/status`](https://status.zaun.chat/api/status) (current state),
  [`/api/history`](https://status.zaun.chat/api/history) (90 days, `?service=<id>` for one)
- Feed: [`/feed.atom`](https://status.zaun.chat/feed.atom) (incidents and notes)

No trackers, no third-party requests: fonts (OFL, in `public/fonts/`) and everything else are
served from this Worker.

## What is monitored

| id | Service | Check |
|---|---|---|
| `web-app` | Web app, app.zaun.chat | `GET /` is HTML with the `#root` mount, and the `/assets/*.js` it names loads (a deploy that lost its assets counts as down) |
| `gifs` | GIF search | `GET app.zaun.chat/gif/health` answers `{"service":"zaun-gifs"}` (without the Worker, the SPA fallback answers HTML: down) |
| `package-relay` | Bot package relay | `GET app.zaun.chat/registry/health` answers `{"service":"zaun-registry"}` |
| `tunnel` | Connection tunnel | WebSocket open handshake to `wss://simplex-tunnel.citizen6775.workers.dev/v1` (101), closed at once |
| `community-host` | Community host (VPS) | Read from the `zaun-vps-ops` Worker's `GET /public-status` over a service binding. The VPS is never probed |
| `official-registry` | Official bots registry | `catalog.json` parses, names registry `r0HZNlUR…`, has a serial and has not expired (degraded within 5 days of `expires`); `catalog.json.sig` is base64url of exactly 3,374 bytes |
| `community-registry` | Community bots registry | Same, for `iGJKDGbK…` |
| `docs` | Documentation | `GET https://zaunchat.github.io/docs/` is a page |
| `docs-ask` | Docs Ask | `GET zaun-docs-ask.citizen6775.workers.dev/health` with the docs' `Origin` answers `{"ok":true}`; `"busy":true` (the day's answer budget spent) is degraded. Move the URL when it gets its own domain |

Answers slower than a service's `slowMs` (3 s for the app, 5 s for GitHub Pages) count as
degraded. A failing check is retried once after 3 s; the better answer counts.

The catalog check does not verify the signature itself (composite ML-DSA-65 + Ed25519 with
context `zaun/v1/registry-catalog`, see zaun-registry's spec): that needs zaun-client's wasm. It
checks the signature is present and well-formed, and the catalog current. Apps still verify it.

**Community host states** come from the VPS's heartbeat (every 5 min) as the ops Worker sees
it: `up` (heartbeat within 11 min, no open problems), `degraded` (one heartbeat missed, or the
VPS monitor has an open problem), `down` (no heartbeat for 20 min). The endpoint exposes only
that, the heartbeat's age and the number of enabled bots: no hostnames, addresses, topics or
error text. The VPS's own monitor and the ops Worker already alert on the host, so this page
does not alert for it again.

The banner is a **major outage** when a core service (web app, tunnel, community host) is
down, a **partial outage** when anything else fails or is degraded, and **maintenance** while
a maintenance window is in progress.

## Post an incident or maintenance

Add a Markdown file to `incidents/` and push to main; CI deploys it. Copy
[`incidents/_template.md`](incidents/_template.md) (files starting with `_` are ignored):

```markdown
---
title: Bot installs fail for some communities
type: incident            # incident or maintenance
impact: minor             # none, minor or major (incidents only)
services: package-relay   # ids from the table above, comma separated (optional)
start: 2026-12-11T10:00Z  # ISO time with a zone
end: 2026-12-11T11:30Z    # resolves an incident; required for maintenance
---
### 2026-12-11 10:20 UTC · Investigating

We are looking into failed bot installs.
```

- An **incident** without `end` (or with `end` in the future) is ongoing: it shows under
  "Now" and raises the banner (`minor` → partial, `major` → major, `none` → no change). Add an
  update as a new `###` section; set `end` to resolve it.
- A **maintenance** window shows as scheduled before `start`, in progress until `end`, then
  completed.
- The body takes paragraphs, `###` headings, `-` lists, `**bold**`, `` `code` `` and
  `[links](https://…)`; everything else shows as written (no HTML).
- `npm test` parses every file, so a malformed one fails CI instead of the page.

Automatic incidents need nothing: they open and resolve themselves and appear in the list
and the feed with "Detected automatically".

## Add a service

1. Add an entry to `SERVICES` in [`src/services.ts`](src/services.ts): a stable `id` (history is
   stored under it; never rename one), `name`, `group`, `description`, and a `check`:
   - `{ kind: "page", url, contains?, followAsset? }`: a 2xx HTML page
   - `{ kind: "json", url, expect?, headers?, degradedIf? }`: 2xx JSON, optionally with fields
     equal to values; `degradedIf: { field, equals, detail }` marks "answers but can't serve"
   - `{ kind: "catalog", url, registryId }`: a signed bot registry
   - `{ kind: "websocket", url }`: a WebSocket handshake (`https://` URL)
   - `{ kind: "heartbeat" }`: the community host (one only)
2. Optional: `slowMs` (degraded above it), `core: true` (down = major outage), `alert: false`,
   `disabled: true` with `check: null` (listed as "Not monitored yet", for a service still to come).
3. A new kind of check goes in [`src/checks.ts`](src/checks.ts) with tests in
   `test/checks.test.ts`. Details must stay generic ("HTTP 502", "No answer within 10 s"):
   they are public.
4. Push to main.

## How it works

One Cloudflare Worker, `zaun-status`:

- **Cron, every minute**: runs all checks in parallel (`src/run.ts`), moves each service's
  state (`src/state.ts`: the streak rule), adds the run to today's rollup, opens, escalates and
  resolves incidents, and sends alerts (`ntfy.sh`, the same topic as the VPS ops; retried,
  since ntfy often refuses Cloudflare's shared addresses).
- **D1** `zaun-status` (`migrations/`): `current` (one row per service), `daily` (one row per
  service and UTC day: runs by verdict, latency, worst shown state; kept 400 days),
  `incidents`, `meta`. About 20 rows written a minute, well inside the free plan.
- **Page and API** are rendered by the Worker from D1 (`src/render.ts`, `src/view.ts`) and kept
  30 s in the edge cache, so readers cost D1 almost nothing.

Why a Worker and not Upptime: checks every minute instead of every 5 (GitHub Actions' floor,
and often late), WebSocket handshakes and a service binding to the ops Worker, no commit per
check, and it already lives next to the app on the same Cloudflare account. It needs no
servers and runs on the free plan.

Cron Triggers run from one place, so there is no multi-region confirmation; the 3-in-a-row
rule and the retry keep flapping out.

## Develop

```sh
npm ci
npm test               # vitest: checks, streaks, rollups, notes, page, feed
npm run typecheck
npm run dev            # wrangler dev; trigger a run: curl "http://localhost:8787/__scheduled?cron=*+*+*+*+*"
```

`npx wrangler d1 migrations apply zaun-status --local` once for the local database. Locally
there is no service binding, so the community host shows "Host status unavailable".

## Deploy

CI (`.github/workflows/ci.yml`) tests every push and, on main, applies D1 migrations and
deploys, **if the repo has a `CLOUDFLARE_API_TOKEN` secret**. Without it the deploy job only
warns. Create the token at dash.cloudflare.com → My Profile → API Tokens → Create Token →
"Edit Cloudflare Workers" template, then add **Account → D1 → Edit**, and limit it to this
account and the `zaun.chat` zone. Store it as the repo secret `CLOUDFLARE_API_TOKEN`.

By hand: `npm run deploy` (typecheck, test, migrate, deploy) with `wrangler login`.

Secrets (`wrangler secret put`, kept across deploys): `NTFY_TOPIC`, the ntfy topic for alerts
(the VPS ops topic). Unset, no alerts are sent.
