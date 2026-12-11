import { describe, expect, it } from "vitest";
import { base64urlBytes, runCheck, SIGNATURE_BYTES, type CheckDeps } from "../src/checks";
import type { Service } from "../src/types";

const NOW = Date.UTC(2026, 11, 11, 12, 0, 0);

function deps(routes: Record<string, () => Response | Promise<Response>>, extra: Partial<CheckDeps> = {}): CheckDeps {
  return {
    fetch: async (url) => {
      const r = routes[url];
      if (!r) throw new TypeError("network");
      return r();
    },
    now: () => NOW,
    ...extra,
  };
}

const html = (body: string, status = 200) => new Response(body, { status, headers: { "content-type": "text/html" } });
const svc = (check: Service["check"], extra: Partial<Service> = {}): Service => ({ id: "x", name: "X", group: "G", description: "", check, ...extra });

const SIG = "A".repeat(Math.ceil((SIGNATURE_BYTES * 4) / 3));
const catalogBody = (over: Record<string, unknown> = {}) =>
  JSON.stringify({ serial: 1, spec: 1, expires: NOW / 1000 + 30 * 86400, registry: { id: "REG" }, bots: [], ...over });

describe("page", () => {
  const app = svc({ kind: "page", url: "https://app/", contains: 'id="root"', followAsset: true });
  const page = '<div id="root"></div><script type="module" crossorigin src="/assets/index-abc.js"></script>';

  it("is up when the page and its script load", async () => {
    const r = await runCheck(app, deps({ "https://app/": () => html(page), "https://app/assets/index-abc.js": () => new Response("x") }));
    expect(r).toMatchObject({ status: "up", detail: "" });
  });

  it("is down when the script is gone (a broken deploy)", async () => {
    const r = await runCheck(app, deps({ "https://app/": () => html(page), "https://app/assets/index-abc.js": () => new Response("", { status: 404 }) }));
    expect(r).toMatchObject({ status: "down", detail: "App script missing (HTTP 404)" });
  });

  it("is down on a 5xx, with only the status code as detail", async () => {
    const r = await runCheck(app, deps({ "https://app/": () => html("oops secret stack", 502) }));
    expect(r).toEqual({ status: "down", latencyMs: null, detail: "HTTP 502" });
  });

  it("is down when the page lacks the marker", async () => {
    const r = await runCheck(app, deps({ "https://app/": () => html("<p>parked</p>") }));
    expect(r.status).toBe("down");
  });

  it("is down when the connection fails, without the error text", async () => {
    const r = await runCheck(app, deps({}));
    expect(r).toEqual({ status: "down", latencyMs: null, detail: "Could not connect" });
  });

  it("is degraded when slow", async () => {
    let t = NOW;
    const d = deps({ "https://docs/": () => html("ok") }, { now: () => (t += 2500) });
    const r = await runCheck(svc({ kind: "page", url: "https://docs/" }, { slowMs: 2000 }), d);
    expect(r.status).toBe("degraded");
    expect(r.detail).toMatch(/^Slow/);
  });

  it("is down on timeout", async () => {
    const d: CheckDeps = { fetch: () => new Promise(() => {}), now: () => NOW, timeoutMs: 20 };
    const r = await runCheck(svc({ kind: "page", url: "https://slow/" }), d);
    expect(r).toMatchObject({ status: "down", detail: "No answer within 0 s" });
  });

  it("treats a redirect as down (no silent parking pages)", async () => {
    const r = await runCheck(svc({ kind: "page", url: "https://a/" }), deps({ "https://a/": () => new Response(null, { status: 302, headers: { location: "https://b/" } }) }));
    expect(r.detail).toBe("Unexpected redirect (HTTP 302)");
  });
});

describe("json", () => {
  const gif = svc({ kind: "json", url: "https://app/gif/health", expect: { service: "zaun-gifs" } });
  it("is up when the fields match", async () => {
    const r = await runCheck(gif, deps({ "https://app/gif/health": () => Response.json({ service: "zaun-gifs" }) }));
    expect(r.status).toBe("up");
  });
  it("is down when the SPA fallback answers instead (no Worker)", async () => {
    const r = await runCheck(gif, deps({ "https://app/gif/health": () => html("<!doctype html>") }));
    expect(r).toMatchObject({ status: "down", detail: "Unexpected answer (not JSON)" });
  });
  it("sends headers and reads a degraded flag", async () => {
    const ask = svc({ kind: "json", url: "https://ask/health", headers: { origin: "https://docs" }, expect: { ok: true }, degradedIf: { field: "busy", equals: true, detail: "Busy" } });
    let origin: string | undefined;
    const d = (busy: boolean) =>
      deps({ "https://ask/health": () => Response.json({ ok: true, busy }) }, {
        fetch: async (_u, init) => {
          origin = (init?.headers as Record<string, string>).origin;
          return Response.json({ ok: true, busy });
        },
      });
    expect((await runCheck(ask, d(false))).status).toBe("up");
    expect(origin).toBe("https://docs");
    expect(await runCheck(ask, d(true))).toMatchObject({ status: "degraded", detail: "Busy" });
  });
  it("is down when a field differs", async () => {
    const r = await runCheck(gif, deps({ "https://app/gif/health": () => Response.json({ service: "other" }) }));
    expect(r.status).toBe("down");
  });
});

describe("catalog", () => {
  const reg = svc({ kind: "catalog", url: "https://r/catalog.json", registryId: "REG" });
  const ok = (body = catalogBody(), sig = SIG) =>
    deps({ "https://r/catalog.json": () => new Response(body), "https://r/catalog.json.sig": () => new Response(`${sig}\n`) });

  it("knows the signature's size", () => {
    expect(base64urlBytes(SIG)).toBe(SIGNATURE_BYTES);
    expect(base64urlBytes("ab+c")).toBe(-1);
  });
  it("is up for a current, signed catalog", async () => {
    expect((await runCheck(reg, ok())).status).toBe("up");
  });
  it("is down when expired", async () => {
    const r = await runCheck(reg, ok(catalogBody({ expires: NOW / 1000 - 1 })));
    expect(r).toMatchObject({ status: "down", detail: expect.stringMatching(/expired/) });
  });
  it("is degraded close to expiry", async () => {
    const r = await runCheck(reg, ok(catalogBody({ expires: NOW / 1000 + 2.5 * 86400 })));
    expect(r).toMatchObject({ status: "degraded", detail: "Catalog expires in 2 days" });
  });
  it("is down for another registry's catalog", async () => {
    const r = await runCheck(reg, ok(catalogBody({ registry: { id: "OTHER" } })));
    expect(r.detail).toBe("Catalog names another registry");
  });
  it("is down without a serial", async () => {
    const r = await runCheck(reg, ok(catalogBody({ serial: undefined })));
    expect(r.detail).toBe("Catalog is incomplete");
  });
  it("is down when the JSON is broken", async () => {
    const r = await runCheck(reg, ok("{"));
    expect(r.detail).toBe("Catalog is not valid JSON");
  });
  it("is down when the signature is missing or malformed", async () => {
    const missing = deps({ "https://r/catalog.json": () => new Response(catalogBody()), "https://r/catalog.json.sig": () => new Response("", { status: 404 }) });
    expect((await runCheck(reg, missing)).detail).toBe("Catalog signature is missing");
    expect((await runCheck(reg, ok(undefined, "short"))).detail).toBe("Catalog signature is malformed");
  });
});

describe("websocket", () => {
  const tunnel = svc({ kind: "websocket", url: "https://t/v1" });
  it("is up on 101 and closes the socket", async () => {
    let closed = false;
    const res = { status: 101, webSocket: { accept() {}, close() { closed = true; } } } as unknown as Response;
    const r = await runCheck(tunnel, deps({ "https://t/v1": () => res }));
    expect(r.status).toBe("up");
    expect(closed).toBe(true);
  });
  it("is down when the handshake is refused", async () => {
    const r = await runCheck(tunnel, deps({ "https://t/v1": () => new Response("upgrade required", { status: 426 }) }));
    expect(r).toMatchObject({ status: "down", detail: "Handshake refused (HTTP 426)" });
  });
});

describe("heartbeat", () => {
  const host = svc({ kind: "heartbeat" });
  const ops = (body: unknown, status = 200) => ({ fetch: async () => new Response(JSON.stringify(body), { status }) });
  it("passes the host's state through with words", async () => {
    const r = await runCheck(host, deps({}, { vpsOps: ops({ status: "up", heartbeat_age_s: 130, bots_enabled: 4 }) }));
    expect(r).toEqual({ status: "up", latencyMs: null, detail: "Heartbeat 2 min ago · 4 bots running" });
  });
  it("omits the bot count when the heartbeat has none", async () => {
    const r = await runCheck(host, deps({}, { vpsOps: ops({ status: "up", heartbeat_age_s: 20, bots_enabled: null }) }));
    expect(r.detail).toBe("Heartbeat just now");
  });
  it("is down when the host is", async () => {
    const r = await runCheck(host, deps({}, { vpsOps: ops({ status: "down", heartbeat_age_s: 3600, bots_enabled: null }) }));
    expect(r).toMatchObject({ status: "down", detail: "Host unreachable · Heartbeat 60 min ago" });
  });
  it("is degraded (not down) when the status can't be read", async () => {
    expect((await runCheck(host, deps({}, { vpsOps: ops({}, 500) }))).status).toBe("degraded");
    expect((await runCheck(host, deps({}))).status).toBe("degraded");
    expect((await runCheck(host, deps({}, { vpsOps: ops({ status: "weird" }) }))).status).toBe("degraded");
  });
});
