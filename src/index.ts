import bundled from "./generated/notes.json";
import { renderFeed } from "./feed";
import { parseNotes, type Note } from "./notes";
import { SCRIPT } from "./page-js";
import { renderMain, renderPage } from "./render";
import { alertText, KEEP_DAYS, runAll, sendNtfy } from "./run";
import { ACTIVE } from "./services";
import { dayKey } from "./state";
import { D1Store } from "./store";
import { historyJson, loadView, statusJson } from "./view";

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  /** zaun-vps-ops (service binding): `GET /public-status`. */
  VPS_OPS?: Fetcher;
  /** ntfy topic for alerts (a secret, the same one the VPS ops use). Unset: no alerts. */
  NTFY_TOPIC?: string;
}

const PAGE_URL = "https://status.zaun.chat";
const NOTES: Note[] = parseNotes(bundled.files);
const BUILT_AT: number = bundled.builtAt;

let scriptHash: Promise<string> | null = null;
function csp(): Promise<string> {
  scriptHash ??= crypto.subtle.digest("SHA-256", new TextEncoder().encode(SCRIPT)).then((d) => {
    const b64 = btoa(String.fromCharCode(...new Uint8Array(d)));
    return [
      "default-src 'none'",
      `script-src 'sha256-${b64}'`,
      "style-src 'unsafe-inline'",
      "font-src 'self'",
      "img-src 'self'",
      "connect-src 'self'",
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'none'",
    ].join("; ");
  });
  return scriptHash;
}

const COMMON = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cross-origin-resource-policy": "same-origin",
};

function json(body: unknown, maxAge = 30): Response {
  return new Response(JSON.stringify(body, null, 1), {
    headers: {
      ...COMMON,
      "content-type": "application/json; charset=utf-8",
      "cache-control": `public, max-age=${maxAge}`,
      "access-control-allow-origin": "*",
      "cross-origin-resource-policy": "cross-origin",
    },
  });
}

async function handle(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const store = new D1Store(env.DB);
  const now = Date.now();
  switch (url.pathname) {
    case "/": {
      const view = await loadView(store, NOTES, now);
      if (url.searchParams.has("fragment")) {
        return new Response(renderMain(view), {
          headers: { ...COMMON, "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
        });
      }
      return new Response(renderPage(view), {
        headers: {
          ...COMMON,
          "content-type": "text/html; charset=utf-8",
          "cache-control": "public, max-age=30",
          "content-security-policy": await csp(),
          "x-frame-options": "DENY",
        },
      });
    }
    case "/api/status":
      return json(statusJson(await loadView(store, NOTES, now)));
    case "/api/history":
      return json(historyJson(await loadView(store, NOTES, now), url.searchParams.get("service")), 300);
    case "/feed.atom":
    case "/feed.xml": {
      const incidents = await store.incidents(now - 90 * 86_400_000, 100);
      return new Response(renderFeed(incidents, NOTES, now, BUILT_AT), {
        headers: { ...COMMON, "content-type": "application/atom+xml; charset=utf-8", "cache-control": "public, max-age=60" },
      });
    }
    case "/healthz":
      return new Response("ok", { headers: { "cache-control": "no-store" } });
    default:
      return env.ASSETS.fetch(req);
  }
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method not allowed", { status: 405, headers: { allow: "GET, HEAD" } });
    const url = new URL(req.url);
    const cacheable = url.pathname !== "/healthz" && !url.searchParams.has("fragment");
    // Edge cache (a custom domain only): one D1 read per URL per 30 s, however many readers.
    const cache = cacheable && req.method === "GET" ? caches.default : null;
    const hit = cache ? await cache.match(req) : undefined;
    if (hit) return hit;
    let res: Response;
    try {
      res = await handle(req, env);
    } catch (e) {
      console.log(`fetch failed: ${e}`);
      return new Response("The status page can't read its data right now. Try again in a minute.", {
        status: 503,
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "retry-after": "60" },
      });
    }
    if (cache && res.ok && /max-age=\d/.test(res.headers.get("cache-control") ?? "")) ctx.waitUntil(cache.put(req, res.clone()));
    return res;
  },

  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const store = new D1Store(env.DB);
    const { alerts } = await runAll(ACTIVE, { fetch: (u, i) => fetch(u, i), vpsOps: env.VPS_OPS, now: Date.now }, store);
    if (env.NTFY_TOPIC) {
      for (const a of alerts) {
        const msg = alertText(a, Date.now(), PAGE_URL);
        ctx.waitUntil(sendNtfy(env.NTFY_TOPIC, msg, `${PAGE_URL}/#svc-${a.service.id}`));
      }
    }
    for (const a of alerts) console.log(`${a.service.id}: ${a.event.type}`);
    const t = new Date(event.scheduledTime);
    if (t.getUTCHours() === 3 && t.getUTCMinutes() === 7) {
      await store.prune(dayKey(event.scheduledTime - KEEP_DAYS * 86_400_000));
    }
  },
} satisfies ExportedHandler<Env>;
