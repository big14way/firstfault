// The report page's styles. One dark canvas, one amber accent, hairlines instead of boxes.

export const STYLE = `
:root { --paper:#13191b; --panel:#162023; --panel-2:#1e2b2c; --strip:#11191b; --foot:#10191a; --band:#1c272a; --ink:#eaede4; --ink-2:#eaeed4; --soft:#c5d2c6; --muted:#afbeb5; --muted-2:#c2c9bc; --line:rgba(234,238,212,.13); --line-2:rgba(201,210,193,.25); --accent:#ffbe62; --accent-ink:#182022; --bar:#869b91; --bad:#ff8f6b; --sans:"Instrument Sans",system-ui,-apple-system,"Segoe UI",sans-serif; --mono:ui-monospace,SFMono-Regular,Menlo,monospace; --out:cubic-bezier(.16,1,.3,1); }
* { box-sizing:border-box; }
html { scroll-behavior:smooth; }
body { margin:0; background:var(--paper); color:var(--ink); font:16px/1.5 var(--sans); -webkit-font-smoothing:antialiased; overflow-x:hidden; }
h1,h2,h3,p { margin:0; }
h1,h2,h3 { font-weight:600; text-wrap:balance; }
a { color:inherit; text-decoration:none; }
button { font:inherit; color:inherit; background:none; border:0; padding:0; cursor:pointer; text-align:inherit; }
::selection { background:var(--accent); color:var(--paper); }
:focus-visible { outline:2px solid var(--accent); outline-offset:5px; }
[hidden] { display:none !important; }
section[id], main[id] { scroll-margin-top:96px; }

/* Navigation */
.command { position:fixed; z-index:50; top:18px; left:clamp(14px,2.6vw,40px); right:clamp(14px,2.6vw,40px); height:67px; padding:13px 22px; display:flex; align-items:center; gap:24px; background:rgba(19,25,27,.95); -webkit-backdrop-filter:blur(16px); backdrop-filter:blur(16px); border-bottom:1px solid rgba(255,190,98,.47); box-shadow:0 6px 28px rgba(0,0,0,.267); }
.brand { font-size:21px; font-weight:700; letter-spacing:-.06em; line-height:1.5; }
.quick { margin-left:auto; display:flex; gap:30px; font-size:15px; font-weight:500; }
.quick a { position:relative; padding:8px 0; transition:color .3s; }
.quick a::after { content:""; position:absolute; left:0; right:0; bottom:4px; height:1px; background:var(--accent); transform:scaleX(0); transform-origin:left; transition:transform .35s var(--out); }
.quick a:hover { color:var(--accent); } .quick a:hover::after { transform:scaleX(1); }
.menu { display:flex; align-items:center; gap:16px; font-size:15px; font-weight:600; padding:10px 0 10px 20px; border-left:1px solid var(--line-2); }
.menu-mark { position:relative; width:23px; height:10px; display:block; }
.menu-mark i { position:absolute; left:0; height:2px; background:var(--accent); transition:transform .3s var(--out); }
.menu-mark i:first-child { top:0; width:15px; } .menu-mark i:last-child { top:8px; width:23px; }
.menu:hover .menu-mark i:first-child { transform:translateX(8px); } .menu:hover .menu-mark i:last-child { transform:translateX(-3px); }

/* Picture scenes: the opening and the statement further down */
.scene { position:relative; overflow:hidden; isolation:isolate; background:var(--paper); color:var(--ink-2); container-type:inline-size; }
.hero { padding-top:100px; }
.stage { position:relative; overflow:hidden; height:calc(100svh - 104px); min-height:750px; max-height:1050px; }
.art { position:absolute; inset:-16px 0; width:100%; height:calc(100% + 32px); background-color:var(--paper); background-size:cover; background-position:center; background-repeat:no-repeat; will-change:transform; }
.light { position:absolute; inset:0; background:linear-gradient(110deg,transparent 35%,var(--accent) 56%,transparent 72%); opacity:.12; pointer-events:none; }
.shade { position:absolute; inset:0; pointer-events:none; background:linear-gradient(180deg,rgba(19,25,27,.2),transparent 50%,var(--paper) 100%),linear-gradient(90deg,rgba(19,25,27,.95) 0%,rgba(19,25,27,.7) 44%,transparent 80%); }
.signal { position:absolute; inset:0; width:100%; height:100%; pointer-events:none; overflow:visible; }
.signal path { fill:none; stroke:var(--accent); vector-effect:non-scaling-stroke; stroke-width:1.5; }
.signal .base { stroke:rgba(255,190,98,.22); stroke-width:1; }
.signal circle { fill:var(--paper); stroke:var(--accent); stroke-width:1; vector-effect:non-scaling-stroke; }
.signal circle.fault { fill:var(--accent); }
.opening { position:absolute; left:clamp(20px,3.7vw,56px); top:60px; width:min(1120px,calc(100% - 40px)); animation:appear 1.1s var(--out) both; transform-origin:left center; }
.opening h1 { font-size:clamp(46px,6.62vw,100px); line-height:1.08; letter-spacing:-.035em; color:var(--ink); }
.opening p { margin-top:24px; max-width:510px; font-size:19px; line-height:1.6; color:var(--ink); }
.primary { display:inline-flex; align-items:center; gap:12px; margin-top:24px; padding:17px 25px; background:var(--accent); color:var(--accent-ink); font-size:15px; font-weight:600; line-height:1.3; transition:background .3s; }
.primary:hover { background:var(--ink-2); }
.bottom { position:absolute; left:clamp(24px,4vw,64px); right:clamp(24px,4vw,64px); bottom:34px; display:grid; grid-template-columns:1fr 1fr 1fr; gap:24px; }
.bottom button { padding-top:20px; border-top:1px solid var(--line-2); display:flex; align-items:center; gap:12px; font-size:13px; font-weight:500; color:var(--ink-2); transition:color .3s,border-color .3s; }
.bottom button:hover { color:var(--accent); border-color:rgba(255,190,98,.6); }
.bottom small { font:500 14px/1.5 var(--sans); color:var(--accent); }
@keyframes appear { from { opacity:.18; transform:scale(1.025); } to { opacity:1; transform:none; } }

/* The workspace */
.experience { padding:100px 48px 70px; }
.content { max-width:1320px; margin:0 auto; }
.experience h2 { font-size:clamp(38px,4.63vw,70px); line-height:1.08; letter-spacing:-.035em; }
.experience .lead { margin-top:22px; max-width:660px; font-size:18px; line-height:1.6; color:var(--soft); }
.reveal { opacity:.25; transform:scale(1.018); transform-origin:left center; transition:opacity 1.1s var(--out),transform 1.1s var(--out); }
.reveal.in { opacity:1; transform:none; }
.trace { margin-top:22px; container-type:inline-size; }
.request-scroll { height:190svh; position:relative; }
.request-sticky { position:sticky; top:104px; padding:18px 0 24px; perspective:1600px; }
.request-window { background:var(--panel); box-shadow:0 28px 80px rgba(5,10,11,.7); position:relative; overflow:hidden; transform-origin:50% 15%; will-change:transform; }
.request-toolbar { padding:20px 28px; display:flex; gap:15px; align-items:center; border-bottom:1px solid var(--line); min-width:0; }
.request-wordmark { font-size:16px; font-weight:700; letter-spacing:-.04em; }
.request-environment { font:11px/1.5 var(--mono); letter-spacing:.05em; color:var(--accent); margin-left:auto; text-transform:uppercase; }
.request-live-dot { width:6px; height:6px; border-radius:50%; background:var(--accent); display:inline-block; margin-right:9px; }
.request-location { display:flex; gap:12px; align-items:center; padding:14px 28px; background:var(--strip); color:#cbd3cb; font:12px/1.5 var(--mono); flex-wrap:wrap; min-width:0; }
.request-location b { font-weight:500; color:var(--ink); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:46ch; }
.request-turn { display:flex; align-items:center; gap:10px; margin-left:auto; color:var(--muted); }
.request-turn button { width:26px; height:22px; display:grid; place-items:center; border:1px solid var(--line-2); color:var(--ink); transition:background .3s,color .3s,border-color .3s; }
.request-turn button:hover:not(:disabled) { background:var(--accent); color:var(--accent-ink); border-color:var(--accent); }
.request-turn button:disabled { opacity:.35; cursor:default; }
.request-time { color:var(--accent); text-transform:uppercase; letter-spacing:.05em; }
.request-time.UNSURE { color:var(--soft); } .request-time.CLEAN { color:var(--bar); }
.request-body { display:grid; grid-template-columns:minmax(0,1.5fr) minmax(240px,.75fr); min-height:400px; }
.request-waterfall { padding:30px 28px 28px; min-width:0; }
.request-axis { display:flex; justify-content:space-between; padding-left:155px; padding-right:57px; margin-bottom:22px; font:10px/1.5 var(--mono); color:var(--muted); }
.request-rows { max-height:clamp(210px,calc(100svh - 590px),400px); overflow:auto; overscroll-behavior:auto; scrollbar-width:thin; scrollbar-color:rgba(234,238,212,.2) transparent; }
.request-row { width:100%; display:grid; grid-template-columns:145px minmax(0,1fr) 45px; gap:12px; align-items:center; min-height:70px; padding:12px 8px; transition:background .3s,color .3s; }
.request-rows.dense .request-row { min-height:42px; padding:6px 8px; }
.request-row:hover, .request-row[aria-pressed="true"] { background:rgba(255,190,98,.067); }
.request-name { font:12px/1.5 var(--mono); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; transition:color .3s; }
.request-row.is-wrong .request-name::before { content:""; display:inline-block; width:5px; height:5px; margin-right:8px; background:var(--accent); vertical-align:middle; }
.request-row[aria-pressed="true"] .request-name { color:var(--accent); }
.request-track { height:22px; background:rgba(234,238,212,.03); position:relative; display:block; }
.request-bar { position:absolute; top:2px; height:18px; background:var(--bar); display:block; transition:background .3s,box-shadow .3s; }
.request-row.is-error .request-bar { background:var(--bad); }
.request-row[aria-pressed="true"] .request-bar { background:var(--accent); box-shadow:0 0 25px rgba(255,190,98,.2); }
.request-duration { font:11px/1.5 var(--mono); text-align:right; }
.request-map { display:block; width:100%; max-width:560px; height:84px; margin:14px auto 2px; overflow:visible; }
.request-map path { fill:none; stroke:rgba(155,170,163,.3); stroke-width:1.25; vector-effect:non-scaling-stroke; }
.request-map .request-flow { stroke:var(--accent); stroke-dasharray:12 180; animation:packet 3.5s linear infinite; }
.request-map circle { fill:var(--panel); stroke:#aab8ad; stroke-width:1.5; vector-effect:non-scaling-stroke; }
.request-map circle.on { fill:var(--accent); stroke:var(--accent); }
.request-map circle.at { fill:var(--ink); stroke:var(--ink); }
.request-map text { font:10px var(--mono); fill:#c5d0c4; }
@keyframes packet { to { stroke-dashoffset:-192; } }
.request-waterfall-caption { padding-top:25px; margin-top:20px; border-top:1px solid var(--line); display:flex; gap:20px; justify-content:space-between; font:10px/1.5 var(--mono); color:#b5c2b8; }
.request-waterfall-caption span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0; }
.request-inspector { background:var(--panel-2); padding:30px 28px; min-width:0; position:relative; contain:size; overflow:auto; scrollbar-width:thin; scrollbar-color:rgba(234,238,212,.2) transparent; }
.request-inspector > small, .record > small { display:block; font:10px/1.5 var(--mono); letter-spacing:.08em; color:var(--muted-2); text-transform:uppercase; }
.request-inspector h3 { font-size:clamp(23px,3cqw,36px); line-height:1.14; letter-spacing:-.035em; font-weight:700; margin:22px 0 15px; overflow-wrap:anywhere; }
.request-inspector p { font-size:14px; line-height:1.65; margin:16px 0 22px; color:#d9dfd2; overflow-wrap:anywhere; }
.request-inspector p.say { min-height:70px; }
.request-inspector p.note { margin:10px 0; font-size:13px; color:var(--muted); }
.request-property { display:flex; gap:12px; justify-content:space-between; border-top:1px solid rgba(234,238,212,.133); padding:12px 0; font:11px/1.5 var(--mono); }
.request-property span { color:#aabbb0; flex:none; }
.request-property b { font-weight:500; color:var(--accent); text-align:right; overflow-wrap:anywhere; min-width:0; }
.request-property b.bad { color:var(--bad); }
.record { margin:14px 0; }
.record pre, blockquote { margin:6px 0 0; padding:9px 11px; font:11.5px/1.6 var(--mono); white-space:pre-wrap; overflow-wrap:anywhere; background:rgba(234,238,212,.05); color:#d9dfd2; max-height:11.5em; overflow:auto; scrollbar-width:thin; }
blockquote { border-left:2px solid var(--accent); }
blockquote.counter { border-left-color:var(--bar); }
.query { margin:8px 0 14px; }
.query code { display:block; padding:9px 11px; font:11px/1.6 var(--mono); white-space:pre-wrap; overflow-wrap:anywhere; background:var(--strip); color:var(--soft); max-height:7.5em; overflow:auto; scrollbar-width:thin; }
.link { display:inline-block; margin-top:8px; padding:5px 0; font:600 12px/1.5 var(--sans); border-bottom:1px solid rgba(255,190,98,.333); transition:color .3s,border-color .3s; }
.link:hover { color:var(--accent); border-color:var(--accent); }
.links { display:flex; flex-wrap:wrap; gap:6px 14px; margin:4px 0 12px; }
.links .link { font:500 11px/1.5 var(--mono); margin-top:0; }
.split { display:grid; grid-template-columns:1fr 1fr; gap:0 10px; margin:6px 0 12px; font:11px/1.5 var(--mono); }
.split small { font:10px/1.5 var(--mono); letter-spacing:.08em; text-transform:uppercase; color:var(--muted-2); padding-bottom:6px; }
.split div { padding:4px 7px; min-height:25px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--soft); }
.split div.diff { background:rgba(255,190,98,.1); color:var(--accent); } .split div.gap { color:rgba(175,190,181,.5); }
.request-footer { display:flex; gap:24px; align-items:center; padding:19px 28px; background:var(--foot); }
.request-stage { display:flex; align-items:center; gap:8px; font:11px/1.5 var(--mono); color:var(--muted); transition:color .3s; }
.request-stage::before { content:""; width:5px; height:5px; background:currentColor; }
.request-stage:hover, .request-stage[aria-pressed="true"] { color:var(--accent); }
.request-footer .link { margin:0 0 0 auto; }

/* Groups: runs that fail at the same step for the same reason */
.collection { padding-top:100px; }
.collection-intro { max-width:1296px; margin:0 auto; padding:0 48px; }
.collection-intro h2 { max-width:860px; font-size:clamp(40px,5.16vw,78px); line-height:1.08; letter-spacing:-.035em; }
.entries { margin-top:65px; }
.entry { position:relative; display:block; height:760px; overflow:hidden; background:var(--paper); }
.entry .art { inset:0; height:100%; transition:transform 1.4s var(--out); }
.entry:hover .art { transform:scale(1.02); }
.entry-shade { position:absolute; inset:0; background:linear-gradient(180deg,rgba(19,25,27,0) 20%,rgba(19,25,27,.4) 52%,rgba(19,25,27,.85) 80%,rgba(19,25,27,.96) 100%); }
.entry-info { position:absolute; left:0; right:0; bottom:0; padding:0 48px 70px; }
.entry-text { max-width:1200px; margin:0 auto; display:flex; flex-direction:column; gap:20px; }
.entry h3 { max-width:760px; font-size:clamp(40px,5.3vw,80px); line-height:1.04; letter-spacing:-.035em; overflow-wrap:anywhere; }
.entry p { max-width:500px; font-size:18px; font-weight:500; line-height:1.6; color:#e0e5d7; }
.entry span.go { font-size:16px; font-weight:600; color:var(--accent); text-decoration:underline; text-underline-offset:6px; text-decoration-thickness:1px; }

/* Statement over a picture */
.story .stage { height:690px; min-height:0; }
.story .art { background-position:center 48%; }
.story .shade { background:linear-gradient(90deg,rgba(19,25,27,.94),rgba(19,25,27,.27) 65%,rgba(19,25,27,.13)),linear-gradient(180deg,var(--paper),transparent 20%,transparent 70%,var(--paper)); }
.story-copy { position:absolute; left:clamp(24px,5vw,80px); top:20%; max-width:550px; }
.story-copy h2 { font-size:clamp(44px,6cqw,82px); line-height:1.06; letter-spacing:-.035em; margin:0 0 24px; }
.story-copy p { font-size:17px; line-height:1.65; max-width:34ch; color:#dce1d3; }
.story-copy a { font-size:14px; color:var(--accent); text-decoration:underline; text-underline-offset:7px; display:inline-block; margin-top:12px; padding:8px 0; }
.figcaption { padding:18px 24px; color:#b9c8bc; display:flex; justify-content:space-between; gap:20px; font:500 14px/1.6 var(--sans); }

/* The database's own count */
.band { background:var(--band); padding:100px 48px; }
.band-layout { max-width:1200px; margin:0 auto; display:grid; grid-template-columns:1fr 1fr; gap:70px; }
.band h2 { font-size:clamp(38px,4.63vw,70px); line-height:1.08; letter-spacing:-.035em; }
.band p { font-size:25px; line-height:1.55; overflow-wrap:anywhere; }
.band .action { margin-top:40px; font-size:16px; font-weight:500; color:var(--accent); transition:color .3s; }
.band .action:hover { color:var(--ink); }

/* Every run */
.process { padding:100px 48px; display:flex; flex-direction:column; gap:30px; align-items:flex-start; }
.process > h2 { max-width:900px; font-size:clamp(36px,4.1vw,62px); line-height:1.08; letter-spacing:-.035em; }
.process > p { max-width:720px; font-size:19px; line-height:1.55; }
.tabs { display:flex; flex-wrap:wrap; gap:10px 28px; } .tabs .request-stage { font-size:13px; padding:6px 0; }
.findings { width:min(1120px,100%); }
.finding { display:flex; flex-direction:column; gap:14px; width:100%; padding:30px 0; border-top:1px solid rgba(234,238,212,.173); transition:color .35s; }
.finding h3 { font-size:clamp(26px,2.58vw,39px); line-height:1.15; letter-spacing:-.025em; font-weight:500; overflow-wrap:anywhere; transition:color .35s; }
.finding:hover h3 { color:var(--accent); }
.finding p { max-width:790px; font-size:18px; line-height:1.65; }
.finding small { font:11px/1.5 var(--mono); color:var(--muted); display:flex; gap:10px; flex-wrap:wrap; }
.finding small b { font-weight:500; color:var(--accent); letter-spacing:.05em; }
.finding small b.UNSURE { color:var(--soft); } .finding small b.CLEAN { color:var(--bar); }
.process .more { font-size:16px; font-weight:500; color:var(--accent); }

/* Closing line */
.closing { padding:105px 48px; display:flex; flex-direction:column; align-items:center; gap:36px; text-align:center; }
.closing h2 { max-width:1050px; font-size:clamp(44px,6.35vw,96px); line-height:1.08; letter-spacing:-.035em; }
.closing .primary { margin-top:0; }

/* Foot of the page */
.console { position:relative; overflow:hidden; isolation:isolate; padding:72px 5vw 26px; background:#12191b; }
.console .art { inset:0; height:100%; opacity:.16; z-index:-1; filter:saturate(.6); }
.console-top, .console-end { display:flex; justify-content:space-between; gap:20px; font-size:14px; font-weight:500; text-transform:uppercase; }
.console-top { padding-bottom:25px; border-bottom:1px solid rgba(234,238,212,.173); }
.console-main { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:40px; align-items:end; padding-top:60px; }
.console h2 { max-width:760px; font-size:clamp(46px,6.8vw,102.8px); line-height:1.04; letter-spacing:-.04em; font-weight:500; color:#e6ece7; }
.console p { margin-top:30px; max-width:426px; font-size:16px; line-height:1.65; color:#aebbb4; overflow-wrap:anywhere; }
.console-links { display:flex; flex-direction:column; align-items:flex-start; gap:14px; min-width:min(482px,34vw); }
.console-links a { padding:8px 0; font-size:17px; line-height:1.5; color:#e6ece7; border-bottom:1px solid rgba(255,190,98,.3); transition:color .3s,border-color .3s; }
.console-links a:hover { color:var(--accent); border-color:var(--accent); }
.console-end { margin-top:60px; padding-top:22px; border-top:1px solid rgba(234,238,212,.173); color:#acb8b1; }
.console-end a:hover { color:var(--accent); }

/* Index panel */
.index { width:min(1080px,calc(100vw - 32px)); max-width:none; max-height:calc(100svh - 32px); padding:0; border:0; background:var(--paper); color:var(--ink); box-shadow:0 30px 100px rgba(0,0,0,.6); overflow:auto; }
.index[open] { animation:panel-open .65s var(--out); }
.index.closing-now { animation:panel-close .3s ease-in forwards; }
.index::backdrop { background:rgba(6,13,13,.85); -webkit-backdrop-filter:blur(10px); backdrop-filter:blur(10px); }
@keyframes panel-open { from { opacity:.5; clip-path:inset(43% 0); transform:perspective(1600px) rotateX(-8deg); } to { opacity:1; clip-path:inset(0); transform:none; } }
@keyframes panel-close { to { opacity:0; clip-path:inset(48% 0); transform:perspective(1600px) rotateX(4deg); } }
.index-grid { display:grid; grid-template-columns:35% 65%; min-height:574px; }
.index-map { display:flex; flex-direction:column; padding:48px 38px; background:var(--band); }
.index-map h2 { font-size:clamp(40px,4.37vw,66px); line-height:1.08; letter-spacing:-.035em; color:#eaece7; }
.index-map svg { width:100%; height:130px; margin-top:auto; overflow:visible; }
.index-map svg path { fill:none; stroke:var(--accent); stroke-width:1.2; stroke-dasharray:1.5 4; vector-effect:non-scaling-stroke; }
.index-map svg circle { fill:var(--band); stroke:var(--accent); stroke-width:1.2; vector-effect:non-scaling-stroke; }
.index-map p { margin-top:60px; font-size:14px; line-height:1.6; color:#bec7c0; }
.index-routes { display:flex; flex-direction:column; padding:32px 42px 38px; }
.index-top { display:flex; align-items:center; justify-content:space-between; gap:20px; font-size:14px; font-weight:500; text-transform:uppercase; margin-bottom:34px; }
.index-close { padding:10px 13px; border:1px solid rgba(212,223,211,.267); text-transform:none; transition:background .3s,color .3s; }
.index-close:hover { background:var(--accent); color:var(--paper); }
.route { display:grid; grid-template-columns:36px minmax(0,1fr) 25px; gap:15px; align-items:center; padding:22px 0; border-bottom:1px solid rgba(210,221,211,.145); transition:color .35s; }
.index[open] .route { animation:route-in .8s var(--out) both; }
.index[open] .route:nth-of-type(2) { animation-delay:.07s; } .index[open] .route:nth-of-type(3) { animation-delay:.14s; } .index[open] .route:nth-of-type(4) { animation-delay:.21s; }
@keyframes route-in { from { clip-path:inset(0 100% 0 0); } to { clip-path:inset(0); } }
.route span { font-size:14px; font-weight:500; color:var(--accent); }
.route strong { font-size:34px; line-height:1.2; letter-spacing:-.025em; font-weight:500; }
.route svg { width:14px; height:14px; justify-self:end; transition:transform .3s var(--out); }
.route:hover { color:var(--accent); } .route:hover svg { transform:translate(3px,-3px); }
.index-routes .primary { align-self:flex-start; margin-top:33px; padding:13px 17px; gap:15px; }
.index-routes .primary svg { width:14px; height:14px; }

@media (max-width:900px) {
  .quick { display:none; } .menu { margin-left:auto; border-left:0; }
  .experience { padding:80px 20px 50px; } .collection-intro, .entry-info { padding-left:20px; padding-right:20px; }
  .band, .process, .closing { padding-left:20px; padding-right:20px; }
  .band-layout { grid-template-columns:1fr; gap:30px; }
  .console-main { grid-template-columns:1fr; } .console-links { min-width:0; }
  .index-grid { grid-template-columns:1fr; } .index-map svg { display:none; } .index-map { padding:32px 24px; } .index-map p { margin-top:16px; } .index-routes { padding:24px; } .route strong { font-size:26px; }
}
@media (max-width:760px) {
  .request-scroll { height:auto; } .request-sticky { position:static; perspective:none; } .request-window { transform:none !important; }
  .request-body { grid-template-columns:1fr; } .request-inspector { contain:none; overflow:visible; }
  .request-row { grid-template-columns:110px minmax(0,1fr) 28px; } .request-axis { padding-left:122px; padding-right:40px; }
  .request-toolbar, .request-location, .request-footer { padding-left:18px; padding-right:18px; } .request-waterfall { padding:22px 18px; } .request-inspector { padding:24px 18px; }
  .request-footer { flex-wrap:wrap; gap:12px 18px; } .request-footer .link { margin-left:0; }
  .stage { height:830px; min-height:0; } .hero .shade { background:linear-gradient(180deg,rgba(19,25,27,.95) 0%,rgba(19,25,27,.75) 50%,rgba(19,25,27,.07) 76%,var(--paper) 100%); }
  .bottom { gap:12px; bottom:28px; } .bottom button { display:block; padding-top:12px; font-size:14px; } .bottom small { display:block; margin-bottom:7px; }
  .story .stage { height:790px; } .story .shade { background:linear-gradient(180deg,rgba(19,25,27,.95) 5%,rgba(19,25,27,.69) 38%,rgba(19,25,27,.1) 65%,var(--paper) 100%); }
  .story-copy { top:34px; right:24px; left:24px; max-width:none; } .story-copy h2 { font-size:42px; max-width:12ch; } .story-copy p { font-size:16px; max-width:31ch; }
  .figcaption span:last-child { display:none; } .entry { height:620px; }
}
@media (prefers-reduced-motion:reduce) {
  html { scroll-behavior:auto; }
  .request-map .request-flow, .opening, .index[open], .index[open] .route { animation:none; }
  .reveal { transform:none; } .request-window { transform:none !important; } .entry:hover .art { transform:none; }
}
`;
