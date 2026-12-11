/**
 * The page's only script (inline, no dependencies): relative times, the bar tooltip, and a
 * refresh every minute while the tab is visible. Without it the page is complete, only static.
 */
export const SCRIPT = String.raw`(() => {
const main = document.getElementById("main");
const tip = document.getElementById("tip");
const say = document.getElementById("announce");
const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

function rel() {
  for (const t of document.querySelectorAll("time[data-rel]")) {
    const s = Math.max(0, Math.round((Date.now() - Date.parse(t.dateTime)) / 1000));
    t.textContent = s < 10 ? "just now" : s < 90 ? s + " s ago" : s < 5400 ? Math.round(s / 60) + " min ago" : Math.round(s / 3600) + " h ago";
  }
}

let shown = null;
function show(b) {
  if (shown) shown.classList.remove("on");
  shown = b;
  if (!b) { tip.hidden = true; return; }
  b.classList.add("on");
  const [y, m, d] = b.dataset.d.split("-").map(Number);
  const lines = [b.dataset.u === "No data" ? "No data" : b.dataset.u + " uptime"];
  if (b.dataset.l) lines.push("avg " + b.dataset.l + " ms");
  if (b.dataset.i) lines.push(b.dataset.i + (b.dataset.i === "1" ? " incident" : " incidents"));
  tip.replaceChildren();
  const head = document.createElement("b");
  head.textContent = d + " " + MONTHS[m - 1] + " " + y;
  const body = document.createElement("span");
  body.textContent = lines.join(" · ");
  tip.append(head, body);
  tip.hidden = false;
  const r = b.getBoundingClientRect();
  const w = tip.offsetWidth, h = tip.offsetHeight;
  const x = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8);
  const top = r.top - h - 8 < 8 ? r.bottom + 8 : r.top - h - 8;
  tip.style.left = x + "px";
  tip.style.top = top + "px";
}
document.addEventListener("pointerover", (e) => {
  const b = e.target.closest && e.target.closest(".b");
  if (b) show(b); else if (shown && e.pointerType === "mouse") show(null);
});
document.addEventListener("pointerdown", (e) => {
  const b = e.target.closest && e.target.closest(".b");
  show(b || null);
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") show(null); });
addEventListener("scroll", () => show(null), { passive: true });

async function refresh() {
  if (document.visibilityState !== "visible") return;
  try {
    const r = await fetch("/?fragment=1", { cache: "no-store" });
    if (!r.ok) return;
    const html = await r.text();
    const before = main.querySelector("[data-overall]")?.dataset.overall;
    const open = [...main.querySelectorAll("details[open]")].map((d) => d.closest("[id]")?.id).filter(Boolean);
    const focused = document.activeElement && main.contains(document.activeElement) && document.activeElement.closest("[id]")?.id;
    show(null);
    main.innerHTML = html;
    for (const id of open) document.getElementById(id)?.querySelector("details")?.setAttribute("open", "");
    if (focused) document.getElementById(focused)?.querySelector("summary, a")?.focus({ preventScroll: true });
    const after = main.querySelector("[data-overall]");
    if (before && after && after.dataset.overall !== before) say.textContent = after.querySelector("h1").textContent;
    rel();
  } catch {}
}
rel();
setInterval(rel, 15000);
setInterval(refresh, 60000);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refresh(); });
})();`;
