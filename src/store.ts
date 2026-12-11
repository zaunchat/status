import type { DayRollup, Incident, ServiceState, Status } from "./types";

export interface IncidentChange {
  id: number;
  status?: Status;
  resolvedAt?: number;
}

/** What the run and the pages need from storage. `D1Store` is the real one; tests use `MemoryStore`. */
export interface Store {
  loadStates(): Promise<Map<string, ServiceState>>;
  loadDay(day: string): Promise<Map<string, DayRollup>>;
  openIncident(service: string, status: Status, at: number, detail: string): Promise<number>;
  /** Everything one run changed, written together. */
  commit(states: ServiceState[], days: DayRollup[], incidents: IncidentChange[], ranAt: number): Promise<void>;
  history(fromDay: string): Promise<DayRollup[]>;
  incidents(since: number, limit: number): Promise<Incident[]>;
  lastRun(): Promise<number | null>;
  prune(beforeDay: string): Promise<void>;
}

type Row = Record<string, unknown>;

const toState = (r: Row): ServiceState => ({
  service: r.service as string,
  raw: r.raw as Status,
  confirmed: r.confirmed as Status,
  latencyMs: (r.latency_ms as number | null) ?? null,
  detail: (r.detail as string) ?? "",
  checkedAt: r.checked_at as number,
  since: r.since as number,
  recent: JSON.parse((r.recent as string) || "[]"),
  incidentId: (r.incident_id as number | null) ?? null,
});

const toDay = (r: Row): DayRollup => ({
  service: r.service as string,
  day: r.day as string,
  total: r.total as number,
  up: r.up as number,
  degraded: r.degraded as number,
  down: r.down as number,
  latSum: r.lat_sum as number,
  latN: r.lat_n as number,
  worst: r.worst as Status,
});

const toIncident = (r: Row): Incident => ({
  id: r.id as number,
  service: r.service as string,
  status: r.status as Status,
  startedAt: r.started_at as number,
  resolvedAt: (r.resolved_at as number | null) ?? null,
  detail: (r.detail as string) ?? "",
});

export class D1Store implements Store {
  constructor(private db: D1Database) {}

  async loadStates() {
    const { results } = await this.db.prepare("SELECT * FROM current").all<Row>();
    return new Map(results.map((r) => [r.service as string, toState(r)]));
  }

  async loadDay(day: string) {
    const { results } = await this.db.prepare("SELECT * FROM daily WHERE day = ?").bind(day).all<Row>();
    return new Map(results.map((r) => [r.service as string, toDay(r)]));
  }

  async openIncident(service: string, status: Status, at: number, detail: string) {
    const r = await this.db
      .prepare("INSERT INTO incidents (service, status, started_at, detail) VALUES (?, ?, ?, ?) RETURNING id")
      .bind(service, status, at, detail)
      .first<{ id: number }>();
    return r!.id;
  }

  async commit(states: ServiceState[], days: DayRollup[], incidents: IncidentChange[], ranAt: number) {
    const s = this.db.prepare(
      `INSERT INTO current (service, raw, confirmed, latency_ms, detail, checked_at, since, recent, incident_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (service) DO UPDATE SET raw = excluded.raw, confirmed = excluded.confirmed,
         latency_ms = excluded.latency_ms, detail = excluded.detail, checked_at = excluded.checked_at,
         since = excluded.since, recent = excluded.recent, incident_id = excluded.incident_id`,
    );
    const d = this.db.prepare(
      `INSERT INTO daily (service, day, total, up, degraded, down, lat_sum, lat_n, worst)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (service, day) DO UPDATE SET total = excluded.total, up = excluded.up,
         degraded = excluded.degraded, down = excluded.down, lat_sum = excluded.lat_sum,
         lat_n = excluded.lat_n, worst = excluded.worst`,
    );
    const stmts: D1PreparedStatement[] = [
      ...states.map((x) =>
        s.bind(x.service, x.raw, x.confirmed, x.latencyMs, x.detail, x.checkedAt, x.since, JSON.stringify(x.recent), x.incidentId),
      ),
      ...days.map((x) => d.bind(x.service, x.day, x.total, x.up, x.degraded, x.down, x.latSum, x.latN, x.worst)),
      ...incidents.map((i) =>
        this.db
          .prepare("UPDATE incidents SET status = COALESCE(?, status), resolved_at = COALESCE(?, resolved_at) WHERE id = ?")
          .bind(i.status ?? null, i.resolvedAt ?? null, i.id),
      ),
      this.db.prepare("INSERT INTO meta (k, v) VALUES ('last_run', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v").bind(String(ranAt)),
    ];
    await this.db.batch(stmts);
  }

  async history(fromDay: string) {
    const { results } = await this.db.prepare("SELECT * FROM daily WHERE day >= ? ORDER BY day").bind(fromDay).all<Row>();
    return results.map(toDay);
  }

  async incidents(since: number, limit: number) {
    const { results } = await this.db
      .prepare("SELECT * FROM incidents WHERE started_at >= ? OR resolved_at IS NULL ORDER BY started_at DESC LIMIT ?")
      .bind(since, limit)
      .all<Row>();
    return results.map(toIncident);
  }

  async lastRun() {
    const r = await this.db.prepare("SELECT v FROM meta WHERE k = 'last_run'").first<{ v: string }>();
    return r ? Number(r.v) : null;
  }

  async prune(beforeDay: string) {
    await this.db.prepare("DELETE FROM daily WHERE day < ?").bind(beforeDay).run();
  }
}

/** In memory, for tests. */
export class MemoryStore implements Store {
  states = new Map<string, ServiceState>();
  days = new Map<string, DayRollup>();
  incidentRows: Incident[] = [];
  ran: number | null = null;

  async loadStates() {
    return new Map([...this.states].map(([k, v]) => [k, structuredClone(v)]));
  }
  async loadDay(day: string) {
    return new Map([...this.days.values()].filter((d) => d.day === day).map((d) => [d.service, { ...d }]));
  }
  async openIncident(service: string, status: Status, at: number, detail: string) {
    const id = this.incidentRows.length + 1;
    this.incidentRows.push({ id, service, status, startedAt: at, resolvedAt: null, detail });
    return id;
  }
  async commit(states: ServiceState[], days: DayRollup[], incidents: IncidentChange[], ranAt: number) {
    for (const s of states) this.states.set(s.service, structuredClone(s));
    for (const d of days) this.days.set(`${d.service}|${d.day}`, { ...d });
    for (const c of incidents) {
      const row = this.incidentRows.find((r) => r.id === c.id)!;
      if (c.status) row.status = c.status;
      if (c.resolvedAt) row.resolvedAt = c.resolvedAt;
    }
    this.ran = ranAt;
  }
  async history(fromDay: string) {
    return [...this.days.values()].filter((d) => d.day >= fromDay).sort((a, b) => a.day.localeCompare(b.day));
  }
  async incidents(since: number, limit: number) {
    return this.incidentRows
      .filter((r) => r.startedAt >= since || r.resolvedAt == null)
      .sort((a, b) => b.startedAt - a.startedAt)
      .slice(0, limit);
  }
  async lastRun() {
    return this.ran;
  }
  async prune(beforeDay: string) {
    for (const [k, d] of this.days) if (d.day < beforeDay) this.days.delete(k);
  }
}
