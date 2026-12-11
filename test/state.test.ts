import { describe, expect, it } from "vitest";
import { advance, dayKey, formatPct, lastDays, overall, rollIn, sumUptime, uptime } from "../src/state";
import type { CheckResult, ServiceState, Status } from "../src/types";

const r = (status: Status, latencyMs: number | null = 100): CheckResult => ({ status, latencyMs, detail: status === "up" ? "" : "HTTP 502" });

function play(seq: Status[]) {
  let st: ServiceState | null = null;
  const events: string[] = [];
  seq.forEach((s, i) => {
    const { next, event } = advance(st, "svc", r(s), 1000 * i);
    st = next;
    if (event) events.push(event.type === "open" ? `open:${event.to}` : event.type === "change" ? `change:${event.from}>${event.to}` : `resolve:${event.from}`);
  });
  return { state: st!, events };
}

describe("advance", () => {
  it("ignores blips shorter than the streak", () => {
    const { state, events } = play(["up", "down", "down", "up", "down", "up"]);
    expect(events).toEqual([]);
    expect(state.confirmed).toBe("up");
    expect(state.raw).toBe("up");
  });

  it("opens after 3 failures in a row, at the mildest level among them", () => {
    expect(play(["down", "down", "down"]).events).toEqual(["open:down"]);
    expect(play(["down", "degraded", "down"]).events).toEqual(["open:degraded"]);
  });

  it("escalates, then resolves after 2 good runs", () => {
    const { events, state } = play(["degraded", "degraded", "degraded", "down", "down", "down", "up", "down", "up", "up"]);
    expect(events).toEqual(["open:degraded", "change:degraded>down", "resolve:down"]);
    expect(state.confirmed).toBe("up");
  });

  it("stays failing through a single good run", () => {
    const { state, events } = play(["down", "down", "down", "up", "down"]);
    expect(events).toEqual(["open:down"]);
    expect(state.confirmed).toBe("down");
  });

  it("records when the shown state changed", () => {
    const { state } = play(["up", "up", "down", "down", "down", "down"]);
    expect(state.since).toBe(4000);
    expect(state.recent).toHaveLength(5);
  });
});

describe("rollups", () => {
  it("counts runs by verdict and keeps the worst shown state", () => {
    let d = rollIn(null, "s", "2026-12-11", r("up", 100), "up");
    d = rollIn(d, "s", "2026-12-11", r("down", null), "up");
    d = rollIn(d, "s", "2026-12-11", r("degraded", 300), "degraded");
    expect(d).toMatchObject({ total: 3, up: 1, degraded: 1, down: 1, latSum: 400, latN: 2, worst: "degraded" });
    expect(uptime(d)).toBeCloseTo(2 / 3);
  });

  it("never rounds a failing day up to 100%", () => {
    expect(formatPct(uptime({ total: 1440, down: 1 }))).toBe("99.93%");
    expect(formatPct(uptime({ total: 100000, down: 1 }))).toBe("99.99%");
    expect(formatPct(1)).toBe("100%");
    expect(formatPct(null)).toBe("No data");
  });

  it("sums uptime over days by runs, not by averaging days", () => {
    expect(sumUptime([{ total: 1000, down: 0 }, { total: 10, down: 10 }])).toBeCloseTo(1000 / 1010);
    expect(sumUptime([])).toBeNull();
  });

  it("lists UTC days, oldest first", () => {
    const now = Date.UTC(2026, 2, 1, 0, 30);
    expect(lastDays(now, 3)).toEqual(["2026-02-27", "2026-02-28", "2026-03-01"]);
    expect(dayKey(Date.UTC(2026, 11, 31, 23, 59))).toBe("2026-12-31");
    expect(lastDays(now, 90)).toHaveLength(90);
  });
});

describe("overall", () => {
  it("is major only when a core service is down", () => {
    expect(overall([{ id: "a", confirmed: "up" }])).toBe("operational");
    expect(overall([{ id: "a", confirmed: "degraded", core: true }])).toBe("partial");
    expect(overall([{ id: "a", confirmed: "down" }])).toBe("partial");
    expect(overall([{ id: "a", confirmed: "down", core: true }])).toBe("major");
  });
  it("takes manual incidents and maintenance into account", () => {
    expect(overall([], [{ impact: "maintenance" }])).toBe("maintenance");
    expect(overall([{ id: "a", confirmed: "degraded" }], [{ impact: "maintenance" }])).toBe("partial");
    expect(overall([], [{ impact: "major" }])).toBe("major");
    expect(overall([], [{ impact: "none" }])).toBe("operational");
  });
});
