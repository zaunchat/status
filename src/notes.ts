/**
 * Manual incidents and maintenance windows: Markdown files in `incidents/`, bundled at deploy
 * by `scripts/build-notes.mjs` into `src/generated/notes.json`. Format in README ("Post an
 * incident"). A malformed file fails the build (and CI), never the live page.
 */
import { SERVICES } from "./services";

export type Impact = "none" | "minor" | "major" | "maintenance";

export interface Note {
  slug: string;
  title: string;
  type: "incident" | "maintenance";
  impact: Impact;
  services: string[];
  start: number;
  end: number | null;
  /** The body, rendered to safe HTML (see `markdown`). */
  html: string;
  /** The body as plain text, for the feed's summary. */
  text: string;
}

export type NoteState = "open" | "resolved" | "scheduled" | "in-progress" | "completed";

export function noteState(n: Note, now: number): NoteState {
  if (n.type === "maintenance") {
    if (now < n.start) return "scheduled";
    return n.end != null && now >= n.end ? "completed" : "in-progress";
  }
  return n.end != null && now >= n.end ? "resolved" : "open";
}

/** A note that affects the banner right now. */
export function isActive(n: Note, now: number): boolean {
  const s = noteState(n, now);
  return s === "open" || s === "in-progress";
}

const IMPACTS = new Set(["none", "minor", "major"]);

export function parseNote(file: string, raw: string): Note {
  const where = `incidents/${file}`;
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw);
  if (!m) throw new Error(`${where}: starts without a --- front matter block`);
  const meta: Record<string, string> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const t = line.replace(/\s+#.*$/, "").trim();
    if (!t || t.startsWith("#")) continue;
    const kv = /^([a-z]+):\s*(.*)$/.exec(t);
    if (!kv) throw new Error(`${where}: can't read "${t}"`);
    meta[kv[1]] = kv[2].replace(/^["']|["']$/g, "");
  }
  const title = meta.title?.trim();
  if (!title) throw new Error(`${where}: needs a title`);
  const type = (meta.type ?? "incident") as Note["type"];
  if (type !== "incident" && type !== "maintenance") throw new Error(`${where}: type is incident or maintenance`);
  const impact = (type === "maintenance" ? "maintenance" : (meta.impact ?? "minor")) as Impact;
  if (type === "incident" && !IMPACTS.has(impact)) throw new Error(`${where}: impact is none, minor or major`);
  const known = new Set(SERVICES.map((s) => s.id));
  const services = (meta.services ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  for (const s of services) if (!known.has(s)) throw new Error(`${where}: unknown service "${s}"`);
  const start = time(meta.start, `${where}: start`);
  if (start == null) throw new Error(`${where}: needs a start (ISO time, e.g. 2026-12-11T10:00Z)`);
  const end = time(meta.end, `${where}: end`);
  if (type === "maintenance" && end == null) throw new Error(`${where}: a maintenance window needs an end`);
  if (end != null && end < start) throw new Error(`${where}: ends before it starts`);
  const body = m[2].trim();
  return {
    slug: file.replace(/\.md$/, ""),
    title,
    type,
    impact,
    services,
    start,
    end,
    html: markdown(body),
    text: body.replace(/[*`#]/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\s+/g, " ").trim(),
  };
}

function time(v: string | undefined, what: string): number | null {
  if (!v) return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(v)) {
    throw new Error(`${what} must be an ISO time with a zone, e.g. 2026-12-11T10:00Z`);
  }
  const t = Date.parse(v);
  if (Number.isNaN(t)) throw new Error(`${what} is not a valid time`);
  return t;
}

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function inline(s: string): string {
  // Escape first: everything after works on escaped text, so no tag can come from the source.
  return esc(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" rel="noopener">$1</a>');
}

/**
 * The Markdown notes may use: paragraphs, `### ` headings (one update each), `- ` lists,
 * **bold**, `code` and [links](https://…). Anything else shows as written.
 */
export function markdown(src: string): string {
  const out: string[] = [];
  for (const block of src.split(/\n\s*\n/)) {
    const lines = block.split("\n").map((l) => l.trimEnd()).filter((l) => l.trim());
    if (!lines.length) continue;
    const h = /^#{1,6}\s+(.*)$/.exec(lines[0]);
    if (h) {
      out.push(`<h4>${inline(h[1])}</h4>`);
      lines.shift();
      if (!lines.length) continue;
    }
    if (lines.every((l) => /^\s*[-*]\s+/.test(l))) {
      out.push(`<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*[-*]\s+/, ""))}</li>`).join("")}</ul>`);
    } else {
      out.push(`<p>${lines.map(inline).join("<br>")}</p>`);
    }
  }
  return out.join("\n");
}

export function parseNotes(files: { file: string; text: string }[]): Note[] {
  return files.map((f) => parseNote(f.file, f.text)).sort((a, b) => b.start - a.start);
}
