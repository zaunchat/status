/** A check's verdict. `degraded` means it answers, but slowly or with something wrong. */
export type Status = "up" | "degraded" | "down";

/** What one run of a check found. `detail` is public: short, generic, never a secret. */
export interface CheckResult {
  status: Status;
  /** Round trip in ms, or for the community host the heartbeat's age in ms. Null when unknown. */
  latencyMs: number | null;
  detail: string;
}

export type CheckSpec =
  /** GET a page; expect 2xx HTML containing `contains`; then GET the first `/assets/*.js` it
   * names, so a deploy that lost its assets counts as down. */
  | { kind: "page"; url: string; contains?: string; followAsset?: boolean }
  /** GET JSON; expect 2xx and, when given, these top-level fields to equal these values.
   * `degradedIf`: a field value that means "answers, but can't serve right now". */
  | {
      kind: "json";
      url: string;
      expect?: Record<string, string | number | boolean>;
      headers?: Record<string, string>;
      degradedIf?: { field: string; equals: string | number | boolean; detail: string };
    }
  /** A signed bot registry: the catalog parses, names this registry, has not expired; the
   * `.sig` beside it is base64url of the composite signature's exact size. */
  | { kind: "catalog"; url: string; registryId: string }
  /** A WebSocket open handshake (expects 101), closed at once. */
  | { kind: "websocket"; url: string }
  /** The community host, read from the zaun-vps-ops Worker's public status (service binding). */
  | { kind: "heartbeat" };

export interface Service {
  /** Stable id: the D1 key and the API's. Never rename one that has history. */
  id: string;
  name: string;
  group: string;
  /** One line under the name. */
  description: string;
  /** A link people may open (omit for internals). */
  link?: string;
  check: CheckSpec | null;
  /** Answers slower than this (ms) are degraded. */
  slowMs?: number;
  /** People can't chat when this is down: down makes the banner a major outage. */
  core?: boolean;
  /** Send ntfy alerts for this service (default true). */
  alert?: boolean;
  /** Listed as "Not monitored yet" and never checked. */
  disabled?: boolean;
}

/** One service's state between runs, as kept in D1. */
export interface ServiceState {
  service: string;
  /** The last run's verdict. */
  raw: Status;
  /** The verdict shown and alerted on: changes only after a streak (see `state.ts`). */
  confirmed: Status;
  latencyMs: number | null;
  detail: string;
  checkedAt: number;
  /** When `confirmed` last changed. */
  since: number;
  /** The last few raw verdicts, newest last. */
  recent: Status[];
  /** The open automatic incident, if any. */
  incidentId: number | null;
}

export interface Incident {
  id: number;
  service: string;
  status: Status;
  startedAt: number;
  resolvedAt: number | null;
  detail: string;
}

export interface DayRollup {
  service: string;
  /** UTC day, `YYYY-MM-DD`. */
  day: string;
  total: number;
  up: number;
  degraded: number;
  down: number;
  latSum: number;
  latN: number;
  /** The worst confirmed verdict seen that day. */
  worst: Status;
}
