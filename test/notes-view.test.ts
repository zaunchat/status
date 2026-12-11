import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { renderFeed } from "../src/feed";
import { isActive, markdown, noteState, parseNote, parseNotes } from "../src/notes";
import { fmtDuration, renderMain, renderPage } from "../src/render";
import { SERVICES } from "../src/services";
import type { ServiceState } from "../src/types";
import { buildView, historyJson, statusJson } from "../src/view";

const NOW = Date.UTC(2026, 11, 11, 12, 0);

const note = (front: string, body = "Body.") => `---\n${front}\n---\n${body}\n`;

describe("notes", () => {
  it("parses an incident and renders safe Markdown", () => {
    const n = parseNote(
      "2026-12-11-relay.md",
      note("title: Relay slow\nimpact: major\nservices: package-relay, web-app\nstart: 2026-12-11T10:00Z", "### 10:20 UTC · Fixed\n\nSee **this** `code` [link](https://x.example/a) <script>alert(1)</script>\n\n- one\n- two"),
    );
    expect(n).toMatchObject({ slug: "2026-12-11-relay", type: "incident", impact: "major", services: ["package-relay", "web-app"], end: null });
    expect(n.html).toContain("<h4>10:20 UTC · Fixed</h4>");
    expect(n.html).toContain('<a href="https://x.example/a" rel="noopener">link</a>');
    expect(n.html).toContain("&lt;script&gt;");
    expect(n.html).not.toContain("<script>");
    expect(n.html).toContain("<ul><li>one</li><li>two</li></ul>");
    expect(noteState(n, NOW)).toBe("open");
    expect(isActive(n, NOW)).toBe(true);
  });

  it("never makes a javascript: link", () => {
    expect(markdown("[x](javascript:alert(1))")).not.toContain("<a");
  });

  it("knows a maintenance window's phases", () => {
    const n = parseNote("m.md", note("title: Host upgrade\ntype: maintenance\nstart: 2026-12-12T02:00Z\nend: 2026-12-12T03:00Z"));
    expect(noteState(n, NOW)).toBe("scheduled");
    expect(noteState(n, Date.UTC(2026, 11, 12, 2, 30))).toBe("in-progress");
    expect(noteState(n, Date.UTC(2026, 11, 12, 4))).toBe("completed");
    expect(n.impact).toBe("maintenance");
  });

  it("refuses bad files with the file name", () => {
    expect(() => parseNote("a.md", "no front matter")).toThrow(/incidents\/a\.md/);
    expect(() => parseNote("a.md", note("title: X\nstart: 2026-12-11 10:00"))).toThrow(/ISO time/);
    expect(() => parseNote("a.md", note("title: X\nstart: 2026-12-11T10:00Z\nservices: nope"))).toThrow(/unknown service/);
    expect(() => parseNote("a.md", note("title: X\ntype: maintenance\nstart: 2026-12-11T10:00Z"))).toThrow(/needs an end/);
    expect(() => parseNote("a.md", note("title: X\nimpact: huge\nstart: 2026-12-11T10:00Z"))).toThrow(/impact/);
  });

  it("parses every file in incidents/, the template included", () => {
    const dir = join(__dirname, "../incidents");
    const files = readdirSync(dir).filter((f) => f.endsWith(".md")).map((file) => ({ file, text: readFileSync(join(dir, file), "utf8") }));
    expect(() => parseNotes(files)).not.toThrow();
  });
});

function state(id: string, confirmed: ServiceState["confirmed"], detail = ""): ServiceState {
  return { service: id, raw: confirmed, confirmed, latencyMs: 120, detail, checkedAt: NOW - 30_000, since: NOW - 3600_000, recent: [confirmed], incidentId: null };
}

function view(states: ServiceState[], lastRun: number | null = NOW - 30_000) {
  return buildView({
    now: NOW,
    states: new Map(states.map((s) => [s.service, s])),
    history: [
      { service: "web-app", day: "2026-12-10", total: 1440, up: 1439, degraded: 0, down: 1, latSum: 1439 * 200, latN: 1439, worst: "up" },
      { service: "web-app", day: "2026-12-11", total: 720, up: 700, degraded: 0, down: 20, latSum: 700 * 200, latN: 700, worst: "down" },
    ],
    incidents: [
      { id: 1, service: "web-app", status: "down", startedAt: NOW - 3600_000, resolvedAt: NOW - 3000_000, detail: "HTTP 502" },
      { id: 2, service: "tunnel", status: "degraded", startedAt: NOW - 600_000, resolvedAt: null, detail: "Slow: answered in 4 s" },
    ],
    lastRun,
    notes: [],
  });
}

describe("view and page", () => {
  const all = SERVICES.filter((s) => !s.disabled).map((s) => state(s.id, "up"));

  it("is operational when everything is up", () => {
    const v = view(all);
    expect(v.overall).toBe("operational");
    expect(v.stale).toBe(false);
    const html = renderPage(v);
    expect(html).toContain("All systems operational");
    expect(html).toContain('<meta name="color-scheme" content="light dark">');
    expect(html).toContain("Not monitored yet"); // the Docs Ask slot
    expect(html.match(/class="b /g)).toHaveLength(90 * SERVICES.filter((s) => !s.disabled).length);
  });

  it("shows a major outage, the open incident and the failing detail", () => {
    const v = view(all.map((s) => (s.service === "tunnel" ? state("tunnel", "down", "Handshake refused (HTTP 426)") : s)));
    expect(v.overall).toBe("major");
    const html = renderMain(v);
    expect(html).toContain("Major outage");
    expect(html).toContain("Connection tunnel is degraded");
    expect(html).toContain("Handshake refused (HTTP 426)");
    expect(html).toContain("Web app was down");
    expect(html).toContain("Days with problems (2)");
  });

  it("says when checks have paused", () => {
    expect(renderMain(view(all, NOW - 20 * 60_000))).toContain("Checks have paused");
  });

  it("escapes what it shows", () => {
    const html = renderMain(view([state("docs", "down", "<img src=x>")]));
    expect(html).not.toContain("<img src=x>");
    expect(html).toContain("&lt;img src=x&gt;");
  });

  it("gives JSON for the API", () => {
    const v = view(all);
    const s = statusJson(v);
    expect(s.overall).toBe("operational");
    expect(s.services.find((x) => x.id === "docs-ask")).toMatchObject({ monitored: false, status: null });
    expect(s.incidents).toHaveLength(1);
    const h = historyJson(v, "web-app");
    expect(h.services).toHaveLength(1);
    expect(h.services[0].days).toHaveLength(90);
    expect(h.services[0].days.at(-1)).toMatchObject({ day: "2026-12-11", checks: 720, down: 20, avg_response_ms: 200, incidents: 1 });
  });

  it("formats durations", () => {
    expect(fmtDuration(30_000)).toBe("1 min");
    expect(fmtDuration(95 * 60_000)).toBe("1 h 35 min");
    expect(fmtDuration(5 * 86_400_000)).toBe("5 days");
  });
});

describe("feed", () => {
  it("lists incidents as Atom entries, escaped", () => {
    const xml = renderFeed(
      [{ id: 7, service: "docs", status: "down", startedAt: NOW - 600_000, resolvedAt: NOW, detail: "HTTP 503 <x>" }],
      [],
      NOW,
      NOW,
    );
    expect(xml).toContain("<title>Resolved: Documentation was down</title>");
    expect(xml).toContain("tag:status.zaun.chat,2026:incident-7");
    expect(xml).toContain("HTTP 503 &lt;x&gt;");
  });
});
