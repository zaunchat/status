import { describe, expect, it } from "vitest";
import type { CheckDeps } from "../src/checks";
import { alertText, runAll, sendNtfy } from "../src/run";
import { MemoryStore } from "../src/store";
import type { Service } from "../src/types";

const svc = (id: string, extra: Partial<Service> = {}): Service => ({
  id,
  name: id.toUpperCase(),
  group: "G",
  description: "",
  check: { kind: "json", url: `https://${id}/health` },
  ...extra,
});

/** A world where each service's health answer is switchable. */
function world(start = Date.UTC(2026, 11, 11, 10, 0)) {
  let now = start;
  const up = new Map<string, boolean>();
  const deps: CheckDeps = {
    fetch: async (url) => {
      const id = new URL(url).hostname;
      return up.get(id) === false ? new Response("x", { status: 503 }) : Response.json({ ok: true });
    },
    now: () => now,
  };
  return {
    deps,
    set: (id: string, ok: boolean) => up.set(id, ok),
    tick: () => (now += 60_000),
    get now() {
      return now;
    },
  };
}

const noSleep = async () => {};

describe("runAll", () => {
  it("opens one incident after a streak, alerts once, resolves and alerts again", async () => {
    const w = world();
    const store = new MemoryStore();
    const services = [svc("a"), svc("b")];
    const alerts: string[] = [];
    const run = async () => {
      const out = await runAll(services, w.deps, store, noSleep);
      alerts.push(...out.alerts.map((a) => `${a.service.id}:${a.event.type}`));
      w.tick();
    };
    await run();
    w.set("a", false);
    await run();
    await run();
    expect(store.incidentRows).toHaveLength(0);
    await run();
    expect(store.incidentRows).toMatchObject([{ service: "a", status: "down", resolvedAt: null, detail: "HTTP 503" }]);
    expect(store.states.get("a")!.incidentId).toBe(1);
    await run();
    w.set("a", true);
    await run();
    expect(store.incidentRows[0].resolvedAt).toBeNull();
    await run();
    expect(store.incidentRows[0].resolvedAt).not.toBeNull();
    expect(store.states.get("a")).toMatchObject({ confirmed: "up", incidentId: null });
    expect(alerts).toEqual(["a:open", "a:resolve"]);

    const day = [...store.days.values()].find((d) => d.service === "a")!;
    expect(day).toMatchObject({ total: 7, up: 3, down: 4, worst: "down" });
    expect([...store.days.values()].find((d) => d.service === "b")).toMatchObject({ total: 7, up: 7, worst: "up" });
  });

  it("retries a failure once and counts the better answer", async () => {
    let calls = 0;
    const deps: CheckDeps = {
      fetch: async () => (++calls === 1 ? new Response("", { status: 502 }) : Response.json({})),
      now: () => Date.UTC(2026, 11, 11),
    };
    const store = new MemoryStore();
    await runAll([svc("a")], deps, store, noSleep);
    expect(calls).toBe(2);
    expect(store.states.get("a")!.raw).toBe("up");
  });

  it("does not alert for services with alert: false, but still tracks incidents", async () => {
    const w = world();
    const store = new MemoryStore();
    w.set("h", false);
    let n = 0;
    for (let i = 0; i < 3; i++) {
      n += (await runAll([svc("h", { alert: false })], w.deps, store, noSleep)).alerts.length;
      w.tick();
    }
    expect(n).toBe(0);
    expect(store.incidentRows).toHaveLength(1);
  });

  it("rolls a new UTC day into a new row", async () => {
    const w = world(Date.UTC(2026, 11, 11, 23, 59));
    const store = new MemoryStore();
    await runAll([svc("a")], w.deps, store, noSleep);
    w.tick();
    await runAll([svc("a")], w.deps, store, noSleep);
    expect([...store.days.values()].map((d) => [d.day, d.total])).toEqual([
      ["2026-12-11", 1],
      ["2026-12-12", 1],
    ]);
  });
});

describe("alerts", () => {
  const base = { service: svc("tunnel", { name: "Connection tunnel" }), result: { status: "down" as const, latencyMs: null, detail: "HTTP 502" }, since: 0 };
  it("words a failure and a recovery", () => {
    const now = Date.UTC(2026, 11, 11, 10, 3);
    expect(alertText({ ...base, event: { type: "open", to: "down" } }, now, "https://status.zaun.chat")).toEqual({
      title: "Zaun: Connection tunnel is down",
      body: "HTTP 502. Since 10:03 UTC.\nhttps://status.zaun.chat",
      priority: "high",
      tags: "red_circle",
    });
    const back = alertText({ ...base, since: now - 12 * 60_000, event: { type: "resolve", from: "down" } }, now, "u");
    expect(back.title).toBe("Zaun: Connection tunnel is back");
    expect(back.body).toMatch(/about 12 min/);
  });

  it("retries ntfy on 429 and stops once it lands", async () => {
    const seen: string[] = [];
    let n = 0;
    const f = (async (url: string, init: RequestInit) => {
      seen.push(`${url} ${(init.headers as Record<string, string>).Title}`);
      return new Response("", { status: ++n < 3 ? 429 : 200 });
    }) as unknown as typeof fetch;
    const ok = await sendNtfy("topic", { title: "T", body: "B", priority: "high", tags: "x" }, "c", f, async () => {});
    expect(ok).toBe(true);
    expect(seen).toEqual(["https://ntfy.sh/topic T", "https://ntfy.sh/topic T", "https://ntfy.sh/topic T"]);
  });
});
