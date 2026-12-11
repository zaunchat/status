import type { CheckResult, DayRollup, ServiceState, Status } from "./types";

/** Consecutive failing runs before a service is shown as failing and an incident opens. */
export const OPEN_AFTER = 3;
/** Consecutive good runs before it is shown as up again and the incident resolves. */
export const RESOLVE_AFTER = 2;
const KEEP_RECENT = 5;

export const SEVERITY: Record<Status, number> = { up: 0, degraded: 1, down: 2 };
export const worse = (a: Status, b: Status): Status => (SEVERITY[a] >= SEVERITY[b] ? a : b);
const milder = (a: Status, b: Status): Status => (SEVERITY[a] <= SEVERITY[b] ? a : b);

export type StateEvent =
  /** up → failing: open an incident, alert. */
  | { type: "open"; to: Status }
  /** failing → failing at another level: update the incident; alert only when it got worse. */
  | { type: "change"; from: Status; to: Status }
  /** failing → up: resolve the incident, alert. */
  | { type: "resolve"; from: Status };

/**
 * One run's result applied to a service's state. The shown (`confirmed`) verdict only changes
 * after a streak, so one slow answer or dropped connection neither colours the page nor alerts:
 * it goes failing after OPEN_AFTER failing runs in a row (at the mildest level among them), and
 * back up after RESOLVE_AFTER good runs in a row.
 */
export function advance(
  prev: ServiceState | null,
  service: string,
  result: CheckResult,
  now: number,
): { next: ServiceState; event: StateEvent | null } {
  const recent = [...(prev?.recent ?? []), result.status].slice(-KEEP_RECENT);
  const was: Status = prev?.confirmed ?? "up";
  let confirmed = was;

  const lastOpen = recent.slice(-OPEN_AFTER);
  const lastResolve = recent.slice(-RESOLVE_AFTER);
  if (lastOpen.length === OPEN_AFTER && lastOpen.every((s) => s !== "up")) {
    confirmed = lastOpen.reduce<Status>(milder, "down");
  } else if (was !== "up" && lastResolve.length === RESOLVE_AFTER && lastResolve.every((s) => s === "up")) {
    confirmed = "up";
  }

  let event: StateEvent | null = null;
  if (confirmed !== was) {
    if (was === "up") event = { type: "open", to: confirmed };
    else if (confirmed === "up") event = { type: "resolve", from: was };
    else event = { type: "change", from: was, to: confirmed };
  }

  return {
    next: {
      service,
      raw: result.status,
      confirmed,
      latencyMs: result.latencyMs,
      detail: result.detail,
      checkedAt: now,
      since: !prev || confirmed !== was ? now : prev.since,
      recent,
      incidentId: prev?.incidentId ?? null,
    },
    event,
  };
}

/** `YYYY-MM-DD` of a time, in UTC. */
export function dayKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** The last `n` UTC days, oldest first, ending today. */
export function lastDays(now: number, n: number): string[] {
  const out: string[] = [];
  const today = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate());
  for (let i = n - 1; i >= 0; i--) out.push(dayKey(today - i * 86_400_000));
  return out;
}

/** A day's rollup with one more run counted in. */
export function rollIn(prev: DayRollup | null, service: string, day: string, result: CheckResult, confirmed: Status): DayRollup {
  const r: DayRollup = prev
    ? { ...prev }
    : { service, day, total: 0, up: 0, degraded: 0, down: 0, latSum: 0, latN: 0, worst: "up" };
  r.total += 1;
  r[result.status] += 1;
  if (result.latencyMs != null && result.status !== "down") {
    r.latSum += result.latencyMs;
    r.latN += 1;
  }
  r.worst = worse(r.worst, confirmed);
  return r;
}

/**
 * Share of runs that answered (up or degraded), or null without data. Never rounds up to 100%
 * while a run failed: 99.99% stays 99.99%.
 */
export function uptime(r: Pick<DayRollup, "total" | "down"> | null | undefined): number | null {
  if (!r || r.total === 0) return null;
  return (r.total - r.down) / r.total;
}

export function sumUptime(rows: Pick<DayRollup, "total" | "down">[]): number | null {
  const total = rows.reduce((a, r) => a + r.total, 0);
  const down = rows.reduce((a, r) => a + r.down, 0);
  return uptime({ total, down });
}

export function formatPct(u: number | null): string {
  if (u == null) return "No data";
  if (u >= 1) return "100%";
  const floored = Math.floor(u * 10000) / 100;
  return `${floored.toFixed(2)}%`;
}

export type Overall = "operational" | "maintenance" | "partial" | "major";

/**
 * The banner. A core service (people can't open the app, connect or reach their community)
 * down is a major outage; anything else failing is partial.
 */
export function overall(
  services: { id: string; confirmed: Status; core?: boolean }[],
  manual: { impact: "none" | "minor" | "major" | "maintenance" }[] = [],
): Overall {
  let level: Overall = "operational";
  const rank: Record<Overall, number> = { operational: 0, maintenance: 1, partial: 2, major: 3 };
  const raise = (l: Overall) => {
    if (rank[l] > rank[level]) level = l;
  };
  for (const s of services) {
    if (s.confirmed === "down") raise(s.core ? "major" : "partial");
    else if (s.confirmed === "degraded") raise("partial");
  }
  for (const m of manual) {
    if (m.impact === "major") raise("major");
    else if (m.impact === "minor") raise("partial");
    else if (m.impact === "maintenance") raise("maintenance");
  }
  return level;
}
