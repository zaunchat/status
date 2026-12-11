import { esc, noteState, type Note } from "./notes";
import { formatPct, uptime } from "./state";
import { SERVICES } from "./services";
import type { Overall } from "./state";
import type { Incident, Status } from "./types";
import { HISTORY_DAYS, type ServiceView, type View } from "./view";
import { CSS } from "./page-css";
import { SCRIPT } from "./page-js";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function fmtDay(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

export function fmtTime(ms: number, now: number): string {
  const d = new Date(ms);
  const hm = d.toISOString().slice(11, 16);
  const sameYear = d.getUTCFullYear() === new Date(now).getUTCFullYear();
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${sameYear ? "" : ` ${d.getUTCFullYear()}`}, ${hm} UTC`;
}

export function fmtDuration(ms: number): string {
  const m = Math.max(1, Math.round(ms / 60_000));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h < 48) return r ? `${h} h ${r} min` : `${h} h`;
  return `${Math.round(h / 24)} days`;
}

const ICONS = {
  up: '<path d="M4 8.5l2.5 2.5L12 5.5"/>',
  degraded: '<path d="M8 4.5v4.5M8 11.4v.1"/>',
  down: '<path d="M5 5l6 6M11 5l-6 6"/>',
  maintenance: '<path d="M5 11l6-6M9.5 4.5a2 2 0 102 2"/>',
  none: '<path d="M5 8h6"/>',
};

function icon(kind: keyof typeof ICONS): string {
  return `<svg class="i" viewBox="0 0 16 16" aria-hidden="true" focusable="false">${ICONS[kind]}</svg>`;
}

export const WORDS: Record<Status, string> = { up: "Operational", degraded: "Degraded", down: "Down" };

const BANNER: Record<Overall, { title: string; kind: keyof typeof ICONS; tone: string }> = {
  operational: { title: "All systems operational", kind: "up", tone: "up" },
  maintenance: { title: "Maintenance in progress", kind: "maintenance", tone: "maint" },
  partial: { title: "Partial outage", kind: "degraded", tone: "degraded" },
  major: { title: "Major outage", kind: "down", tone: "down" },
};

const nameOf = (id: string) => SERVICES.find((s) => s.id === id)?.name ?? id;

function chip(status: Status | null): string {
  if (!status) return `<span class="chip chip-none">${icon("none")}Not monitored yet</span>`;
  return `<span class="chip chip-${status}">${icon(status)}${WORDS[status]}</span>`;
}

function banner(v: View): string {
  const b = BANNER[v.overall];
  const failing = v.services.filter((s) => s.state && s.state.confirmed !== "up");
  const sub = failing.length
    ? failing.map((s) => `${esc(s.service.name)}: ${WORDS[s.state!.confirmed].toLowerCase()}`).join(" · ")
    : v.overall === "maintenance"
      ? "Some services may be briefly unavailable."
      : "Everything Zaun runs is answering normally.";
  const checked = v.lastRun
    ? `Checked <time datetime="${new Date(v.lastRun).toISOString()}" data-rel>${fmtTime(v.lastRun, v.now)}</time> · every minute`
    : "Waiting for the first check";
  const stale = v.stale && v.lastRun
    ? `<p class="stale">${icon("degraded")}Checks have paused: what you see may be out of date.</p>`
    : "";
  return `<section class="banner banner-${b.tone}" aria-labelledby="overall" data-overall="${v.overall}">
  <div class="banner-mark">${icon(b.kind)}</div>
  <div><h1 id="overall">${b.title}</h1><p class="banner-sub">${sub}</p><p class="banner-meta">${checked}</p>${stale}</div>
</section>`;
}

function bars(s: ServiceView): string {
  const cells = s.days
    .map((d) => {
      const r = d.rollup;
      const cls = r ? r.worst : "none";
      const u = uptime(r);
      const lat = r && r.latN ? Math.round(r.latSum / r.latN) : null;
      return `<i class="b b-${cls}" data-d="${d.day}" data-u="${esc(formatPct(u))}"${lat != null ? ` data-l="${lat}"` : ""}${d.incidents ? ` data-i="${d.incidents}"` : ""}></i>`;
    })
    .join("");
  return `<div class="bars" aria-hidden="true">${cells}</div>`;
}

/** The days a keyboard or screen-reader user needs: those that weren't a clean 100%. */
function dailyTable(s: ServiceView): string {
  const rows = s.days
    .filter((d) => d.rollup && (d.rollup.worst !== "up" || d.rollup.down > 0 || d.incidents))
    .reverse()
    .map((d) => {
      const r = d.rollup!;
      return `<tr><th scope="row">${fmtDay(d.day)}</th><td>${formatPct(uptime(r))}</td><td>${WORDS[r.worst]}</td><td>${d.incidents || "–"}</td></tr>`;
    });
  if (!rows.length) return "";
  return `<details class="daily"><summary>Days with problems (${rows.length})</summary>
<table><thead><tr><th scope="col">Day</th><th scope="col">Uptime</th><th scope="col">Worst</th><th scope="col">Incidents</th></tr></thead><tbody>${rows.join("")}</tbody></table></details>`;
}

function serviceRow(s: ServiceView): string {
  const svc = s.service;
  const st = s.state;
  const name = svc.link ? `<a href="${esc(svc.link)}">${esc(svc.name)}</a>` : esc(svc.name);
  const fact =
    svc.check?.kind === "heartbeat"
      ? st?.detail
        ? `<span class="fact">${esc(st.detail)}</span>`
        : ""
      : st && st.latencyMs != null && st.raw !== "down"
        ? `<span class="fact"><span class="sr">Response time </span>${st.latencyMs} ms</span>`
        : "";
  const problem = st && st.confirmed !== "up" && st.detail && svc.check?.kind !== "heartbeat" ? `<p class="problem">${esc(st.detail)}</p>` : "";
  const history = svc.disabled
    ? ""
    : `${bars(s)}
  <div class="axis"><span><span class="long">${HISTORY_DAYS} days ago</span><span class="short">30 days ago</span></span><span class="up90">${s.uptime == null ? "No data yet" : `${formatPct(s.uptime)} uptime`}<span class="sr"> over the last ${HISTORY_DAYS} days</span></span><span>Today</span></div>
  ${dailyTable(s)}`;
  return `<li class="svc" id="svc-${svc.id}">
  <div class="svc-head"><div><h3>${name}</h3><p class="desc">${esc(svc.description)}</p></div><div class="svc-state">${chip(st?.confirmed ?? null)}${fact}</div></div>
  ${problem}${history}
</li>`;
}

function groups(v: View): string {
  const order: string[] = [];
  for (const s of v.services) if (!order.includes(s.service.group)) order.push(s.service.group);
  return order
    .map(
      (g) => `<section class="group" aria-labelledby="g-${slug(g)}"><h2 id="g-${slug(g)}">${esc(g)}</h2>
<ul class="svcs">${v.services.filter((s) => s.service.group === g).map(serviceRow).join("\n")}</ul></section>`,
    )
    .join("\n");
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");

const STATE_WORDS: Record<ReturnType<typeof noteState>, string> = {
  open: "Ongoing",
  resolved: "Resolved",
  scheduled: "Scheduled",
  "in-progress": "In progress",
  completed: "Completed",
};

function noteItem(n: Note, now: number): string {
  const st = noteState(n, now);
  const tone = n.type === "maintenance" ? "maint" : st === "resolved" ? "up" : n.impact === "major" ? "down" : "degraded";
  const when =
    n.end != null
      ? `${fmtTime(n.start, now)} – ${fmtTime(n.end, now)}${st === "resolved" || st === "completed" ? ` · ${fmtDuration(n.end - n.start)}` : ""}`
      : `Since ${fmtTime(n.start, now)}`;
  const affects = n.services.length ? `<p class="affects">Affects ${n.services.map((s) => esc(nameOf(s))).join(", ")}</p>` : "";
  return `<article class="inc inc-${tone}" id="note-${esc(n.slug)}">
  <header><h3>${esc(n.title)}</h3><span class="tag tag-${tone}">${STATE_WORDS[st]}${n.type === "maintenance" ? " maintenance" : ""}</span></header>
  <p class="when">${when}</p>${affects}<div class="body">${n.html}</div>
</article>`;
}

function autoItem(i: Incident, now: number): string {
  const open = i.resolvedAt == null;
  const tone = open ? (i.status === "down" ? "down" : "degraded") : "up";
  const title = `${esc(nameOf(i.service))} ${open ? (i.status === "down" ? "is down" : "is degraded") : i.status === "down" ? "was down" : "was degraded"}`;
  const when = open
    ? `Since ${fmtTime(i.startedAt, now)} · ${fmtDuration(now - i.startedAt)} so far`
    : `${fmtTime(i.startedAt, now)} – ${fmtTime(i.resolvedAt!, now)} · ${fmtDuration(i.resolvedAt! - i.startedAt)}`;
  return `<article class="inc inc-${tone}">
  <header><h3>${title}</h3><span class="tag tag-${tone}">${open ? "Ongoing" : "Resolved"}</span></header>
  <p class="when">${when}</p>${i.detail ? `<p class="body">${esc(i.detail)}${open ? "" : ""}</p>` : ""}
  <p class="auto">Detected automatically</p>
</article>`;
}

function incidents(v: View): { active: string; past: string } {
  const active = [...v.activeNotes.map((n) => ({ t: n.start, h: noteItem(n, v.now) })), ...v.open.map((i) => ({ t: i.startedAt, h: autoItem(i, v.now) }))]
    .sort((a, b) => b.t - a.t)
    .map((x) => x.h);
  const past = [...v.pastNotes.map((n) => ({ t: n.start, h: noteItem(n, v.now) })), ...v.past.map((i) => ({ t: i.startedAt, h: autoItem(i, v.now) }))]
    .sort((a, b) => b.t - a.t)
    .map((x) => x.h);
  return {
    active: active.length
      ? `<section class="incidents" aria-labelledby="active-h"><h2 id="active-h">Now</h2>${active.join("\n")}</section>`
      : "",
    past: `<section class="incidents" aria-labelledby="past-h"><h2 id="past-h">Past incidents</h2>${
      past.length ? past.join("\n") : `<p class="empty">No incidents in the last 30 days.</p>`
    }</section>`,
  };
}

/** The part of the page that refreshes. */
export function renderMain(v: View): string {
  const inc = incidents(v);
  return `${banner(v)}
${inc.active}
${groups(v)}
${inc.past}`;
}

export function renderPage(v: View): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>Zaun Status</title>
<meta name="description" content="Live status and uptime history of the Zaun web app, connection tunnel, community host, bot registries and docs.">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/instrument-sans-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="alternate" type="application/atom+xml" title="Zaun status incidents" href="/feed.atom">
<style>${CSS}</style>
</head>
<body>
<a class="skip" href="#main">Skip to status</a>
<header class="top"><a class="brand" href="/"><svg class="logo" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 6h14L5 18h14"/></svg><span>Zaun</span><span class="brand-sub">Status</span></a><a class="open-app" href="https://app.zaun.chat">Open Zaun</a></header>
<main id="main" tabindex="-1">
${renderMain(v)}
</main>
<footer class="foot">
<p>Checked every minute from Cloudflare's network. A service shows as failing after 3 failed checks in a row, and recovers after 2 good ones. Times are in UTC.</p>
<p><a href="/feed.atom">Incident feed (Atom)</a> · <a href="/api/status">Status JSON</a> · <a href="/api/history">History JSON</a> · <a href="https://github.com/zaunchat/status">Source</a></p>
</footer>
<div id="tip" class="tip" aria-hidden="true" hidden></div>
<div id="announce" class="sr" aria-live="polite"></div>
<script>${SCRIPT}</script>
</body>
</html>`;
}
