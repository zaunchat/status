/**
 * The page's styles, inline (one request). Colours are zaun-web's tokens (src/styles/tokens.css:
 * "paper" and "soot" neutrals, patina accent, status hues), switched by the system preference.
 */
export const CSS = String.raw`
@font-face{font-family:"Instrument Sans";font-style:normal;font-weight:400 700;font-display:swap;
  src:url(/fonts/instrument-sans-latin-wght-normal.woff2) format("woff2")}
@font-face{font-family:"JetBrains Mono";font-style:normal;font-weight:400 700;font-display:swap;
  src:url(/fonts/jetbrains-mono-latin-wght-normal.woff2) format("woff2")}
:root{
  color-scheme:light dark;
  --sunken:oklch(0.945 0.005 80);--surface:oklch(0.988 0.003 85);--raised:oklch(0.968 0.004 80);
  --line:oklch(0.895 0.006 80);--line-strong:oklch(0.8 0.008 75);
  --text:oklch(0.215 0.01 60);--text-2:oklch(0.43 0.01 65);--text-3:oklch(0.525 0.009 65);
  --accent:oklch(0.5 0.082 195);--accent-text:oklch(0.49 0.08 196);
  --up:oklch(0.5 0.11 150);--degraded:oklch(0.52 0.105 75);--down:oklch(0.52 0.19 20);
  --bar-up:oklch(0.62 0.11 150);--bar-degraded:oklch(0.72 0.12 78);--bar-down:oklch(0.58 0.18 20);
  --on-color:oklch(0.99 0 0);
  --wash-up:oklch(0.5 0.11 150 / .08);--wash-degraded:oklch(0.52 0.105 75 / .1);
  --wash-down:oklch(0.52 0.19 20 / .08);--wash-maint:oklch(0.5 0.082 195 / .09);
  --sans:"Instrument Sans",system-ui,-apple-system,"Segoe UI",sans-serif;
  --mono:"JetBrains Mono",ui-monospace,"SF Mono",Menlo,Consolas,monospace;
}
@media (prefers-color-scheme:dark){:root{
  --sunken:oklch(0.163 0.006 60);--surface:oklch(0.198 0.007 60);--raised:oklch(0.232 0.007 60);
  --line:oklch(0.288 0.007 60);--line-strong:oklch(0.39 0.008 60);
  --text:oklch(0.93 0.006 80);--text-2:oklch(0.76 0.008 75);--text-3:oklch(0.655 0.008 70);
  --accent:oklch(0.77 0.105 190);--accent-text:oklch(0.79 0.1 190);
  --up:oklch(0.77 0.13 150);--degraded:oklch(0.81 0.12 82);--down:oklch(0.72 0.155 20);
  --bar-up:oklch(0.66 0.12 150);--bar-degraded:oklch(0.76 0.12 82);--bar-down:oklch(0.66 0.16 20);
  --on-color:oklch(0.17 0.008 55);
  --wash-up:oklch(0.77 0.13 150 / .09);--wash-degraded:oklch(0.81 0.12 82 / .1);
  --wash-down:oklch(0.72 0.155 20 / .1);--wash-maint:oklch(0.77 0.105 190 / .1);
}}
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
body{margin:0;background:var(--sunken);color:var(--text);font:400 16px/1.5 var(--sans);
  -webkit-font-smoothing:antialiased}
a{color:var(--accent-text);text-underline-offset:.18em}
a:hover{text-decoration-thickness:2px}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:4px}
h1,h2,h3,h4,p{margin:0}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.skip{position:absolute;left:16px;top:-48px;padding:8px 12px;background:var(--surface);border-radius:8px;z-index:2}
.skip:focus{top:8px}
.top,main,.foot{max-width:860px;margin-inline:auto;padding-inline:16px}
.top{display:flex;align-items:center;justify-content:space-between;gap:16px;height:64px}
.brand{display:flex;align-items:center;gap:8px;color:var(--text);text-decoration:none;font-weight:650;font-size:18px}
.logo{width:24px;height:24px;fill:none;stroke:var(--accent);stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
.brand-sub{color:var(--text-2);font-weight:450}
.open-app{font-weight:550;font-size:15px}
main{display:flex;flex-direction:column;gap:24px;padding-bottom:24px}
main:focus{outline:none}
.i{width:16px;height:16px;flex:none;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}

.banner{display:flex;gap:16px;align-items:flex-start;padding:20px;border-radius:12px;background:var(--surface);
  border:1px solid var(--line);box-shadow:inset 4px 0 0 var(--tone)}
.banner-up{--tone:var(--up);--wash:var(--wash-up)}
.banner-degraded{--tone:var(--degraded);--wash:var(--wash-degraded)}
.banner-down{--tone:var(--down);--wash:var(--wash-down)}
.banner-maint{--tone:var(--accent);--wash:var(--wash-maint)}
.banner{background:linear-gradient(var(--wash),var(--wash)),var(--surface)}
.banner-mark{display:grid;place-items:center;width:36px;height:36px;border-radius:50%;background:var(--tone);color:var(--on-color)}
.banner-mark .i{width:20px;height:20px;stroke-width:2.4}
.banner h1{font-size:22px;line-height:1.3;font-weight:650;letter-spacing:-.01em}
.banner-sub{color:var(--text-2);margin-top:2px}
.banner-meta{color:var(--text-3);font-size:14px;margin-top:6px}
.stale{display:flex;gap:6px;align-items:center;margin-top:8px;color:var(--degraded);font-size:14px;font-weight:550}

.group h2,.incidents h2{font-size:14px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--text-2);margin:0 0 8px 4px}
.svcs{list-style:none;margin:0;padding:0;background:var(--surface);border:1px solid var(--line);border-radius:12px}
.svc{padding:16px 20px}
.svc+.svc{border-top:1px solid var(--line)}
.svc-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px}
.svc h3{font-size:16px;font-weight:600}
.svc h3 a{color:inherit;text-decoration-color:var(--line-strong)}
.desc{color:var(--text-3);font-size:14px}
.svc-state{display:flex;flex-direction:column;align-items:flex-end;gap:2px;text-align:right}
.chip{display:inline-flex;align-items:center;gap:5px;font-size:14px;font-weight:600;white-space:nowrap}
.chip-up{color:var(--up)}.chip-degraded{color:var(--degraded)}.chip-down{color:var(--down)}.chip-none{color:var(--text-3);font-weight:500}
.fact{font:500 13px/1.4 var(--mono);color:var(--text-3)}
.problem{margin-top:6px;font-size:14px;color:var(--text-2)}

.bars{display:flex;gap:2px;height:32px;margin-top:12px}
.b{flex:1 1 0;min-width:0;border-radius:2px;background:var(--line)}
.b-up{background:var(--bar-up)}.b-degraded{background:var(--bar-degraded)}.b-down{background:var(--bar-down)}
.b:hover,.b.on{opacity:.7}
.axis{display:flex;justify-content:space-between;gap:8px;margin-top:6px;font-size:13px;color:var(--text-3)}
.up90{font-family:var(--mono);font-size:12.5px;color:var(--text-2)}
.short{display:none}
@media (max-width:640px){
  .bars>.b:nth-child(-n+60){display:none}
  .long{display:none}.short{display:inline}
  .svc{padding:14px 16px}
  .banner{padding:16px}
}
.daily{margin-top:8px;font-size:14px}
.daily summary{cursor:pointer;color:var(--text-2);width:max-content}
.daily table{border-collapse:collapse;margin-top:8px;width:100%;font-size:13.5px}
.daily th,.daily td{text-align:left;padding:4px 8px 4px 0;border-bottom:1px solid var(--line);font-weight:400}
.daily td{font-family:var(--mono);font-size:12.5px}
.daily thead th{color:var(--text-3);font-weight:550}

.tip{position:fixed;z-index:5;pointer-events:none;padding:8px 10px;border-radius:8px;background:var(--raised);
  border:1px solid var(--line-strong);box-shadow:0 6px 24px oklch(0 0 0 / .18);font-size:13px;line-height:1.4;max-width:240px}
.tip b{display:block;font-weight:600}
.tip span{font-family:var(--mono);font-size:12px;color:var(--text-2)}

.incidents{display:flex;flex-direction:column;gap:8px}
.inc{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:16px 20px;box-shadow:inset 4px 0 0 var(--tone)}
.inc-up{--tone:var(--line-strong)}.inc-degraded{--tone:var(--degraded)}.inc-down{--tone:var(--down)}.inc-maint{--tone:var(--accent)}
.inc header{display:flex;justify-content:space-between;align-items:baseline;gap:12px}
.inc h3{font-size:16px;font-weight:600}
.tag{font-size:13px;font-weight:600;white-space:nowrap}
.tag-up{color:var(--text-3)}.tag-degraded{color:var(--degraded)}.tag-down{color:var(--down)}.tag-maint{color:var(--accent-text)}
.when,.affects,.auto{font-size:14px;color:var(--text-3)}
.auto{font-size:13px;margin-top:4px}
.inc .body{margin-top:8px;color:var(--text-2)}
.inc .body h4{font-size:14px;font-weight:600;color:var(--text);margin-top:12px}
.inc .body h4:first-child{margin-top:0}
.inc .body p,.inc .body ul{margin:4px 0 0}
.inc .body code{font:13px var(--mono);background:var(--raised);padding:1px 4px;border-radius:4px}
.empty{color:var(--text-3);padding:16px 20px;background:var(--surface);border:1px solid var(--line);border-radius:12px}

.foot{padding-top:8px;padding-bottom:40px;color:var(--text-3);font-size:14px;display:flex;flex-direction:column;gap:6px}
@media (prefers-reduced-motion:no-preference){.b{transition:opacity .12s}}
@media (forced-colors:active){.b{border:1px solid CanvasText}.banner,.inc{border-left:4px solid CanvasText}}
`;
