import { SERVICES } from "./services";
import { dayKey, lastDays, overall, sumUptime, type Overall } from "./state";
import type { Store } from "./store";
import { isActive, noteState, type Note } from "./notes";
import type { DayRollup, Incident, Service, ServiceState, Status } from "./types";

export const HISTORY_DAYS = 90;
/** Incidents listed under "Past incidents". */
export const PAST_DAYS = 30;
/** With no run for this long, the page says checks are paused. */
export const STALE_MS = 5 * 60_000;

export interface ServiceView {
  service: Service;
  state: ServiceState | null;
  /** HISTORY_DAYS entries, oldest first; null where there is no data. */
  days: { day: string; rollup: DayRollup | null; incidents: number }[];
  uptime: number | null;
}

export interface View {
  now: number;
  lastRun: number | null;
  stale: boolean;
  overall: Overall;
  services: ServiceView[];
  /** Automatic incidents still open. */
  open: Incident[];
  /** Automatic incidents of the last PAST_DAYS, resolved. */
  past: Incident[];
  /** Notes open or in progress, and maintenance scheduled. */
  activeNotes: Note[];
  pastNotes: Note[];
}

export async function loadView(store: Store, notes: Note[], now: number): Promise<View> {
  const days = lastDays(now, HISTORY_DAYS);
  const [states, history, incidents, lastRun] = await Promise.all([
    store.loadStates(),
    store.history(days[0]),
    store.incidents(now - HISTORY_DAYS * 86_400_000, 500),
    store.lastRun(),
  ]);
  return buildView({ now, states, history, incidents, lastRun, notes });
}

export function buildView(input: {
  now: number;
  states: Map<string, ServiceState>;
  history: DayRollup[];
  incidents: Incident[];
  lastRun: number | null;
  notes: Note[];
}): View {
  const { now, states, history, incidents, lastRun, notes } = input;
  const days = lastDays(now, HISTORY_DAYS);
  const byKey = new Map(history.map((r) => [`${r.service}|${r.day}`, r]));
  const incidentDays = new Map<string, number>();
  for (const i of incidents) {
    const k = `${i.service}|${dayKey(i.startedAt)}`;
    incidentDays.set(k, (incidentDays.get(k) ?? 0) + 1);
  }

  const services: ServiceView[] = SERVICES.map((service) => {
    const d = days.map((day) => ({
      day,
      rollup: byKey.get(`${service.id}|${day}`) ?? null,
      incidents: incidentDays.get(`${service.id}|${day}`) ?? 0,
    }));
    return {
      service,
      state: service.disabled ? null : (states.get(service.id) ?? null),
      days: d,
      uptime: sumUptime(d.flatMap((x) => (x.rollup ? [x.rollup] : []))),
    };
  });

  const activeNotes = notes.filter((n) => isActive(n, now) || noteState(n, now) === "scheduled");
  const pastNotes = notes.filter((n) => !activeNotes.includes(n) && (n.end ?? n.start) >= now - PAST_DAYS * 86_400_000);
  const live = services.filter((s) => s.state).map((s) => ({ id: s.service.id, confirmed: s.state!.confirmed as Status, core: s.service.core }));

  return {
    now,
    lastRun,
    stale: lastRun == null || now - lastRun > STALE_MS,
    overall: overall(live, notes.filter((n) => isActive(n, now))),
    services,
    open: incidents.filter((i) => i.resolvedAt == null),
    past: incidents.filter((i) => i.resolvedAt != null && i.startedAt >= now - PAST_DAYS * 86_400_000),
    activeNotes,
    pastNotes,
  };
}

/** `GET /api/status`. */
export function statusJson(v: View) {
  return {
    page: "https://status.zaun.chat",
    updated_at: v.lastRun ? new Date(v.lastRun).toISOString() : null,
    stale: v.stale,
    overall: v.overall,
    services: v.services.map((s) => ({
      id: s.service.id,
      name: s.service.name,
      group: s.service.group,
      monitored: !s.service.disabled,
      status: s.state?.confirmed ?? null,
      last_check: s.state?.raw ?? null,
      response_ms: s.state?.latencyMs ?? null,
      detail: s.state?.detail || null,
      checked_at: s.state ? new Date(s.state.checkedAt).toISOString() : null,
      since: s.state ? new Date(s.state.since).toISOString() : null,
      uptime_90d: s.uptime,
    })),
    incidents: v.open.map(incidentJson),
    notes: v.activeNotes.map((n) => noteJson(n, v.now)),
  };
}

/** `GET /api/history`. */
export function historyJson(v: View, only?: string | null) {
  return {
    days: HISTORY_DAYS,
    services: v.services
      .filter((s) => !only || s.service.id === only)
      .map((s) => ({
        id: s.service.id,
        uptime_90d: s.uptime,
        days: s.days.map((d) => ({
          day: d.day,
          uptime: d.rollup && d.rollup.total ? (d.rollup.total - d.rollup.down) / d.rollup.total : null,
          checks: d.rollup?.total ?? 0,
          up: d.rollup?.up ?? 0,
          degraded: d.rollup?.degraded ?? 0,
          down: d.rollup?.down ?? 0,
          avg_response_ms: d.rollup && d.rollup.latN ? Math.round(d.rollup.latSum / d.rollup.latN) : null,
          worst: d.rollup?.worst ?? null,
          incidents: d.incidents,
        })),
      })),
    incidents: [...v.open, ...v.past].map(incidentJson),
    notes: [...v.activeNotes, ...v.pastNotes].map((n) => noteJson(n, v.now)),
  };
}

const iso = (t: number | null) => (t == null ? null : new Date(t).toISOString());

function incidentJson(i: Incident) {
  return { id: i.id, service: i.service, status: i.status, started_at: iso(i.startedAt), resolved_at: iso(i.resolvedAt), detail: i.detail || null };
}

function noteJson(n: Note, now: number) {
  return { id: n.slug, title: n.title, type: n.type, impact: n.impact, state: noteState(n, now), services: n.services, start: iso(n.start), end: iso(n.end), body: n.text };
}
