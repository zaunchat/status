import { esc, noteState, type Note } from "./notes";
import { SERVICES } from "./services";
import { fmtDuration, fmtTime } from "./render";
import type { Incident } from "./types";

const SITE = "https://status.zaun.chat";
const nameOf = (id: string) => SERVICES.find((s) => s.id === id)?.name ?? id;

interface Entry {
  id: string;
  title: string;
  updated: number;
  published: number;
  link: string;
  summary: string;
}

export function incidentEntry(i: Incident, now: number): Entry {
  const name = nameOf(i.service);
  const word = i.status === "down" ? "down" : "degraded";
  const resolved = i.resolvedAt != null;
  return {
    id: `tag:status.zaun.chat,2026:incident-${i.id}`,
    title: resolved ? `Resolved: ${name} was ${word}` : `${name} is ${word}`,
    published: i.startedAt,
    updated: i.resolvedAt ?? i.startedAt,
    link: `${SITE}/#svc-${i.service}`,
    summary: resolved
      ? `${name} was ${word} from ${fmtTime(i.startedAt, now)} to ${fmtTime(i.resolvedAt!, now)} (${fmtDuration(i.resolvedAt! - i.startedAt)}).${i.detail ? ` ${i.detail}.` : ""}`
      : `${name} is ${word} since ${fmtTime(i.startedAt, now)}.${i.detail ? ` ${i.detail}.` : ""}`,
  };
}

export function noteEntry(n: Note, now: number, deployedAt: number): Entry {
  const st = noteState(n, now);
  const prefix = { open: "", resolved: "Resolved: ", scheduled: "Scheduled maintenance: ", "in-progress": "Maintenance: ", completed: "Completed maintenance: " }[st];
  return {
    id: `tag:status.zaun.chat,2026:note-${n.slug}`,
    title: `${prefix}${n.title}`,
    published: n.start,
    // A note changes when the repo is deployed; the deploy time stands in for its last edit.
    updated: Math.max(n.start, Math.min(deployedAt, now)),
    link: `${SITE}/#note-${n.slug}`,
    summary: n.text,
  };
}

export function renderFeed(incidents: Incident[], notes: Note[], now: number, deployedAt: number): string {
  const entries = [...incidents.map((i) => incidentEntry(i, now)), ...notes.map((n) => noteEntry(n, now, deployedAt))]
    .sort((a, b) => b.updated - a.updated)
    .slice(0, 50);
  const updated = entries.length ? entries[0].updated : deployedAt;
  const iso = (t: number) => new Date(t).toISOString();
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
<title>Zaun status</title>
<subtitle>Incidents and maintenance of the Zaun web app, connection, community host, bot registries and docs.</subtitle>
<id>${SITE}/</id>
<link rel="alternate" href="${SITE}/"/>
<link rel="self" href="${SITE}/feed.atom"/>
<updated>${iso(updated)}</updated>
<author><name>Zaun</name></author>
${entries
  .map(
    (e) => `<entry>
<id>${e.id}</id>
<title>${esc(e.title)}</title>
<link rel="alternate" href="${esc(e.link)}"/>
<published>${iso(e.published)}</published>
<updated>${iso(e.updated)}</updated>
<summary>${esc(e.summary)}</summary>
</entry>`,
  )
  .join("\n")}
</feed>
`;
}
