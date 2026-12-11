import type { CheckResult, CheckSpec, Service, Status } from "./types";

/** What a check may reach. Tests pass fakes; the Worker passes `fetch` and its service binding. */
export interface CheckDeps {
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
  /** The zaun-vps-ops Worker (service binding), for the community host. */
  vpsOps?: { fetch: (input: string, init?: RequestInit) => Promise<Response> };
  now: () => number;
  timeoutMs?: number;
}

/** The composite ML-DSA-65 + Ed25519 catalog signature's size (zaun-registry spec). */
export const SIGNATURE_BYTES = 3374;
/** A catalog this close to `expires` is degraded: the registry must re-sign it soon. */
export const CATALOG_EXPIRY_WARN_S = 5 * 86400;
const UA = "zaun-status (+https://status.zaun.chat)";

class CheckFailure extends Error {
  constructor(
    message: string,
    readonly status: Status = "down",
  ) {
    super(message);
  }
}

const fail = (detail: string, status: Status = "down"): never => {
  throw new CheckFailure(detail, status);
};

function seconds(ms: number): string {
  return `${Math.round(ms / 1000)} s`;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Runs one service's check. Never throws: every failure becomes a public, generic verdict. */
export async function runCheck(service: Service, deps: CheckDeps): Promise<CheckResult> {
  const spec = service.check;
  if (!spec) return { status: "down", latencyMs: null, detail: "Not configured" };
  const timeoutMs = deps.timeoutMs ?? 10_000;
  const started = deps.now();
  try {
    const r = await withTimeout(perform(spec, deps, timeoutMs), timeoutMs + 1000);
    const latency = r.latencyMs ?? Math.max(0, Math.round(deps.now() - started));
    if (r.status === "up" && service.slowMs && latency > service.slowMs && spec.kind !== "heartbeat") {
      return { status: "degraded", latencyMs: latency, detail: `Slow: answered in ${seconds(latency)}` };
    }
    return { ...r, latencyMs: r.latencyMs === undefined ? latency : r.latencyMs };
  } catch (e) {
    if (e instanceof CheckFailure) return { status: e.status, latencyMs: null, detail: e.message };
    if (isTimeout(e)) return { status: "down", latencyMs: null, detail: `No answer within ${seconds(timeoutMs)}` };
    return { status: "down", latencyMs: null, detail: "Could not connect" };
  }
}

type Found = { status: Status; detail: string; latencyMs?: number | null };

async function perform(spec: CheckSpec, deps: CheckDeps, timeoutMs: number): Promise<Found> {
  switch (spec.kind) {
    case "page":
      return page(spec, deps, timeoutMs);
    case "json":
      return json(spec, deps, timeoutMs);
    case "catalog":
      return catalog(spec, deps, timeoutMs);
    case "websocket":
      return websocket(spec, deps, timeoutMs);
    case "heartbeat":
      return heartbeat(deps, timeoutMs);
  }
}

function get(deps: CheckDeps, url: string, timeoutMs: number, init: RequestInit = {}): Promise<Response> {
  return deps.fetch(url, {
    redirect: "manual",
    ...init,
    headers: { "user-agent": UA, ...(init.headers as Record<string, string> | undefined) },
    signal: AbortSignal.timeout(timeoutMs),
  });
}

function expectOk(r: Response): void {
  if (r.status >= 200 && r.status < 300) return;
  if (r.status >= 300 && r.status < 400) fail(`Unexpected redirect (HTTP ${r.status})`);
  fail(`HTTP ${r.status}`);
}

async function page(spec: Extract<CheckSpec, { kind: "page" }>, deps: CheckDeps, timeoutMs: number): Promise<Found> {
  const t0 = deps.now();
  const r = await get(deps, spec.url, timeoutMs);
  expectOk(r);
  const latencyMs = Math.round(deps.now() - t0);
  const type = r.headers.get("content-type") ?? "";
  if (!type.includes("text/html")) fail("Unexpected answer (not a page)");
  const text = await r.text();
  if (spec.contains && !text.includes(spec.contains)) fail("Unexpected answer (page incomplete)");
  if (spec.followAsset) {
    const m = /<script[^>]*\ssrc="(\/assets\/[^"]+\.js)"/.exec(text);
    if (!m) fail("Unexpected answer (no app script)");
    const a = await get(deps, new URL(m![1], spec.url).toString(), timeoutMs);
    await a.body?.cancel();
    if (a.status !== 200) fail(`App script missing (HTTP ${a.status})`);
  }
  return { status: "up", detail: "", latencyMs };
}

async function json(spec: Extract<CheckSpec, { kind: "json" }>, deps: CheckDeps, timeoutMs: number): Promise<Found> {
  const t0 = deps.now();
  const r = await get(deps, spec.url, timeoutMs, { headers: { accept: "application/json", ...spec.headers } });
  expectOk(r);
  const latencyMs = Math.round(deps.now() - t0);
  let body: unknown;
  try {
    body = JSON.parse(await r.text());
  } catch {
    return fail("Unexpected answer (not JSON)");
  }
  if (spec.expect) {
    const o = body as Record<string, unknown>;
    for (const [k, v] of Object.entries(spec.expect)) {
      if (!o || typeof o !== "object" || o[k] !== v) fail("Unexpected answer");
    }
  }
  const d = spec.degradedIf;
  if (d && body && typeof body === "object" && (body as Record<string, unknown>)[d.field] === d.equals) {
    return { status: "degraded", detail: d.detail, latencyMs };
  }
  return { status: "up", detail: "", latencyMs };
}

/** Decoded length of unpadded base64url, or -1 if `s` is not base64url. */
export function base64urlBytes(s: string): number {
  if (!/^[A-Za-z0-9_-]*$/.test(s) || s.length % 4 === 1) return -1;
  return Math.floor((s.length * 3) / 4);
}

async function catalog(spec: Extract<CheckSpec, { kind: "catalog" }>, deps: CheckDeps, timeoutMs: number): Promise<Found> {
  const t0 = deps.now();
  const r = await get(deps, spec.url, timeoutMs);
  expectOk(r);
  const latencyMs = Math.round(deps.now() - t0);
  let c: Record<string, unknown>;
  try {
    c = JSON.parse(await r.text());
  } catch {
    return fail("Catalog is not valid JSON");
  }
  const reg = c?.registry as Record<string, unknown> | undefined;
  if (!c || typeof c !== "object" || typeof c.serial !== "number" || typeof c.expires !== "number" || !reg) {
    fail("Catalog is incomplete");
  }
  if (reg!.id !== spec.registryId) fail("Catalog names another registry");

  const s = await get(deps, `${spec.url}.sig`, timeoutMs);
  if (s.status === 404) fail("Catalog signature is missing");
  expectOk(s);
  const sig = (await s.text()).replace(/\s+$/, "");
  if (base64urlBytes(sig) !== SIGNATURE_BYTES) fail("Catalog signature is malformed");

  const now = deps.now() / 1000;
  const left = (c.expires as number) - now;
  if (left <= 0) fail("Catalog has expired: installs are refused until it is re-signed");
  if (left < CATALOG_EXPIRY_WARN_S) {
    const days = Math.max(1, Math.floor(left / 86400));
    return { status: "degraded", detail: `Catalog expires in ${plural(days, "day")}`, latencyMs };
  }
  return { status: "up", detail: "", latencyMs };
}

async function websocket(spec: Extract<CheckSpec, { kind: "websocket" }>, deps: CheckDeps, timeoutMs: number): Promise<Found> {
  const t0 = deps.now();
  const r = await get(deps, spec.url, timeoutMs, { headers: { upgrade: "websocket" } });
  const latencyMs = Math.round(deps.now() - t0);
  const ws = (r as Response & { webSocket?: WebSocket | null }).webSocket;
  if (r.status !== 101 || !ws) fail(r.status === 101 ? "Handshake incomplete" : `Handshake refused (HTTP ${r.status})`);
  try {
    ws!.accept();
    ws!.close(1000, "status check");
  } catch {
    // Closing is best effort; the handshake is what we measure.
  }
  return { status: "up", detail: "", latencyMs };
}

/** The zaun-vps-ops Worker's `GET /public-status`. */
export interface HostStatus {
  status: Status;
  heartbeat_age_s: number | null;
  bots_enabled: number | null;
}

export function describeHost(h: HostStatus): string {
  const parts: string[] = [];
  if (h.heartbeat_age_s == null) parts.push("No heartbeat yet");
  else parts.push(`Heartbeat ${agoWords(h.heartbeat_age_s)}`);
  if (typeof h.bots_enabled === "number") parts.push(`${plural(h.bots_enabled, "bot")} running`);
  return parts.join(" · ");
}

export function agoWords(s: number): string {
  if (s < 90) return "just now";
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  return `${Math.round(s / 3600)} h ago`;
}

async function heartbeat(deps: CheckDeps, timeoutMs: number): Promise<Found> {
  if (!deps.vpsOps) fail("Host status unavailable", "degraded");
  let h: HostStatus;
  try {
    const r = await deps.vpsOps!.fetch("https://zaun-vps-ops/public-status", { signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) throw new Error();
    h = (await r.json()) as HostStatus;
  } catch {
    return fail("Host status unavailable", "degraded");
  }
  if (h.status !== "up" && h.status !== "degraded" && h.status !== "down") fail("Host status unavailable", "degraded");
  const detail = h.status === "down" ? `Host unreachable · ${describeHost(h)}` : describeHost(h);
  return { status: h.status, detail, latencyMs: null };
}

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      p,
      new Promise<never>((_, reject) => {
        t = setTimeout(() => reject(new DOMException("timeout", "TimeoutError")), ms);
      }),
    ]);
  } finally {
    if (t != null) clearTimeout(t);
  }
}

function isTimeout(e: unknown): boolean {
  return e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
}
