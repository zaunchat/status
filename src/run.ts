import { runCheck, type CheckDeps } from "./checks";
import { advance, dayKey, rollIn, SEVERITY, type StateEvent } from "./state";
import type { IncidentChange, Store } from "./store";
import type { CheckResult, DayRollup, Service, ServiceState } from "./types";

export interface Alert {
  service: Service;
  event: StateEvent;
  result: CheckResult;
  since: number;
}

/** A failing check is tried once more after this, and the better answer counts. */
export const RETRY_DELAY_MS = 3000;

/** Days of daily rollups kept (the page shows 90). */
export const KEEP_DAYS = 400;

export async function checkWithRetry(
  service: Service,
  deps: CheckDeps,
  sleep: (ms: number) => Promise<void>,
): Promise<CheckResult> {
  const first = await runCheck(service, deps);
  if (first.status === "up") return first;
  await sleep(RETRY_DELAY_MS);
  const second = await runCheck(service, deps);
  return SEVERITY[second.status] < SEVERITY[first.status] ? second : first;
}

/**
 * One cron run: check every service, move each one's state, count the run into today's
 * rollup, open/update/resolve incidents, and return the alerts to send.
 */
export async function runAll(
  services: Service[],
  deps: CheckDeps,
  store: Store,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<{ alerts: Alert[]; results: Map<string, CheckResult> }> {
  const results = new Map<string, CheckResult>();
  await Promise.all(
    services.map(async (s) => {
      results.set(s.id, await checkWithRetry(s, deps, sleep));
    }),
  );
  const now = deps.now();
  const day = dayKey(now);
  const [states, days] = await Promise.all([store.loadStates(), store.loadDay(day)]);

  const nextStates: ServiceState[] = [];
  const nextDays: DayRollup[] = [];
  const changes: IncidentChange[] = [];
  const alerts: Alert[] = [];

  for (const s of services) {
    const result = results.get(s.id)!;
    const { next, event } = advance(states.get(s.id) ?? null, s.id, result, now);
    if (event?.type === "open") {
      next.incidentId = await store.openIncident(s.id, event.to, now, result.detail);
    } else if (event?.type === "change" && next.incidentId != null && SEVERITY[event.to] > SEVERITY[event.from]) {
      changes.push({ id: next.incidentId, status: event.to });
    } else if (event?.type === "resolve") {
      if (next.incidentId != null) changes.push({ id: next.incidentId, resolvedAt: now });
      next.incidentId = null;
    }
    if (event && s.alert !== false && !(event.type === "change" && SEVERITY[event.to] < SEVERITY[event.from])) {
      alerts.push({ service: s, event, result, since: states.get(s.id)?.since ?? now });
    }
    nextStates.push(next);
    nextDays.push(rollIn(days.get(s.id) ?? null, s.id, day, result, next.confirmed));
  }

  await store.commit(nextStates, nextDays, changes, now);
  return { alerts, results };
}

/** Words for an alert: ASCII title (it travels in an HTTP header), plain body. */
export function alertText(a: Alert, now: number, pageUrl: string): { title: string; body: string; priority: string; tags: string } {
  const name = a.service.name;
  const at = new Date(now).toISOString().slice(11, 16);
  if (a.event.type === "resolve") {
    const mins = Math.max(1, Math.round((now - a.since) / 60_000));
    return {
      title: `Zaun: ${name} is back`,
      body: `${name} is working again after about ${mins} min.\n${pageUrl}`,
      priority: "default",
      tags: "green_circle",
    };
  }
  const to = a.event.to;
  const detail = a.result.detail ? `${a.result.detail}. ` : "";
  return {
    title: `Zaun: ${name} is ${to === "down" ? "down" : "degraded"}`,
    body: `${detail}Since ${at} UTC.\n${pageUrl}`,
    priority: to === "down" ? "high" : "default",
    tags: to === "down" ? "red_circle" : "yellow_circle",
  };
}

/**
 * Sends one alert to ntfy. ntfy.sh often refuses Cloudflare's shared egress addresses with 429,
 * so it tries a few times, spaced out (the zaun-vps-ops Worker does the same).
 */
export async function sendNtfy(
  topic: string,
  msg: ReturnType<typeof alertText>,
  click: string,
  fetcher: typeof fetch = fetch,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  tries = 6,
): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    const r = await fetcher(`https://ntfy.sh/${encodeURIComponent(topic)}`, {
      method: "POST",
      headers: { Title: msg.title, Priority: msg.priority, Tags: msg.tags, Click: click },
      body: msg.body,
    }).catch(() => null);
    if (r?.ok) return true;
    if (i < tries - 1) await sleep(15_000);
  }
  console.log(`ntfy: not delivered: ${msg.title}`);
  return false;
}
