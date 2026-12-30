import { readFileSync } from "node:fs";
import { kindWords } from "./groups.ts";
import type { PageData } from "./page.ts";
import { SCRIPT } from "./report-script.ts";
import { STYLE } from "./report-style.ts";

// The report page: one self-contained HTML file, no network, no framework.
// The sections that only state the report's own numbers are written here, escaped.
// Everything that shows a run is built by the page script, which only ever sets textContent.

const escapeHtml = (value: string): string => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The page's typeface, carried inside the file. Without the font file the page falls back to the system's. */
const fontFace = ((): string => {
  try {
    const font = readFileSync(new URL("../assets/fonts/instrument-sans-latin-wght.woff2", import.meta.url)).toString("base64");
    return `@font-face { font-family:"Instrument Sans"; font-style:normal; font-weight:400 700; font-display:swap; src:url(data:font/woff2;base64,${font}) format("woff2"); }`;
  } catch {
    return "";
  }
})();

/** The page's photographs, carried inside the file. Each is written once, as a background, so one can fill two slots. Without a file its slot stays plain. */
const PHOTOS = ["track", "switches", "junction", "pair", "desk"] as const;
type Photo = (typeof PHOTOS)[number];
const photoStyle = PHOTOS.map((name) => {
  try {
    const photo = readFileSync(new URL(`../assets/photos/${name}.avif`, import.meta.url)).toString("base64");
    return `.photo-${name} { background-image:url(data:image/avif;base64,${photo}); }`;
  } catch {
    return "";
  }
}).join("\n");

const picture = (name: Photo): string => `<div class="art photo-${name}" role="presentation"></div>`;
const ARROW = `<svg viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M2 12 12 2M4.5 2H12v7.5"/></svg>`;
const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

/** The whole report as one HTML document. The data goes in as JSON that cannot close its script tag. */
export const reportPage = (data: PageData): string => {
  const json = JSON.stringify(data).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  const { runs, failed, unsure, clean } = data.counts;
  const summary = `${runs} runs checked: ${failed} failed, ${unsure} unsure, ${clean} clean`;
  const madeAt = new Date(data.generatedAt);
  const made = Number.isNaN(madeAt.getTime())
    ? data.generatedAt
    : `${madeAt.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })} at ${madeAt.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC`;
  const headline = failed > 0 ? [`${plural(failed, "run", "runs")} failed.`, "Here is where."] : unsure > 0 ? ["No run failed.", `${unsure} left unsure.`] : ["No run failed.", "Nothing to chase."];
  const groups = data.groups.slice(0, 3);
  const pictures: Photo[] = ["switches", "junction", "pair"];
  const counted = data.clusters.find((item) => item.clusters.length > 0);

  const entries = groups.map((group, index) => `<a class="entry" href="#workspace" data-run="${escapeHtml(group.runIds[0] ?? "")}">
${picture(pictures[index] ?? "switches")}<div class="entry-shade"></div>
<div class="entry-info"><div class="entry-text">
<h3>${escapeHtml(group.step)}</h3>
<p>${group.runIds.length} runs of ${escapeHtml(group.agent)} went wrong at this step: it ${escapeHtml(kindWords(group.kind))}.</p>
<span class="go">Open the first of them</span>
</div></div></a>`).join("\n");

  const collection = groups.length === 0 ? "" : `<section class="collection" id="groups">
<div class="collection-intro"><h2>Same step.<br>Same reason.</h2></div>
<div class="entries">
${entries}
</div>
</section>`;

  const band = counted === undefined ? "" : `<section class="band">
<div class="band-layout">
<h2>TrajectDB counts<br>them too.</h2>
<div>
<p>Asked to group the error steps in the failed runs of ${escapeHtml(counted.agent)}, the database answers: ${escapeHtml(counted.clusters.map((item) => `${item.tools || item.label} (${plural(item.runs, "run", "runs")})`).join(", "))}.</p>
<button type="button" class="action" data-copy="${escapeHtml(counted.query)}">Copy the query</button>
</div>
</div>
</section>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Firstfault report</title>
<style>${fontFace}${STYLE}${photoStyle}</style>
</head>
<body>
<nav class="command" aria-label="Report">
<a class="brand" href="#top">firstfault.</a>
<div class="quick"><a href="#workspace">Workspace</a>${groups.length > 0 ? `<a href="#groups">Groups</a>` : ""}<a href="#runs">Runs</a></div>
<button type="button" class="menu" id="open-index">Index<span class="menu-mark"><i></i><i></i></span></button>
</nav>
<main id="top">
<section class="scene hero">
<div class="stage">
${picture("track")}<div class="light"></div><div class="shade"></div>
<svg class="signal" viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><path class="base" d="M-40 715C210 700 280 560 430 520S690 430 800 372S1000 268 1100 232S1220 178 1260 150"/><path class="live" pathLength="1" stroke-dasharray="0.6 1" d="M-40 715C210 700 280 560 430 520S690 430 800 372S1000 268 1100 232S1220 178 1260 150"/><circle cx="430" cy="520" r="5"/><circle cx="800" cy="372" r="5" class="fault"/><circle cx="1100" cy="232" r="5"/></svg>
<div class="opening">
<h1>${headline[0]}<br>${headline[1]}</h1>
<p>${plural(runs, "run", "runs")} checked, from ${escapeHtml(data.source)}. Read by ${escapeHtml(data.readBy)}.</p>
<a class="primary" href="#workspace" data-first>${failed > 0 ? "Open the first failure" : "Open the runs"}</a>
</div>
<div class="bottom">
<button type="button" data-filter="FAILED"><small>01 /</small>${failed} failed</button>
<button type="button" data-filter="UNSURE"><small>02 /</small>${unsure} unsure</button>
<button type="button" data-filter="CLEAN"><small>03 /</small>${clean} clean</button>
</div>
</div>
</section>

<section class="experience" id="workspace">
<div class="content">
<h2 class="reveal">One run at a time.<br>First step to first fault.</h2>
<p class="lead">Scroll through it: the steps, the first wrong step, the good run it split from.</p>
<div class="trace"><div class="request-scroll" id="scroll"><div class="request-sticky"><div class="request-window" id="window">
<div class="request-toolbar"><span class="request-wordmark">firstfault.</span><span class="request-environment"><i class="request-live-dot"></i>Run workspace</span></div>
<div class="request-location" id="location"></div>
<div class="request-body">
<div class="request-waterfall">
<div class="request-axis" id="axis"></div>
<div class="request-rows" id="rows"></div>
<svg class="request-map" id="map" viewBox="0 0 560 84" role="img" aria-label="Where in the run the first wrong step is, and where the good run parts from it"></svg>
<div class="request-waterfall-caption" id="caption"></div>
</div>
<div class="request-inspector" id="inspector"></div>
</div>
<div class="request-footer"><span id="stages" style="display:contents"><button type="button" class="request-stage">Read</button><button type="button" class="request-stage">Locate</button><button type="button" class="request-stage">Compare</button></span><a class="link" href="#runs">See every run</a></div>
</div></div></div></div>
</div>
</section>

${collection}

<section class="scene story">
<div class="stage">
${picture("desk")}<div class="light"></div><div class="shade"></div>
<div class="story-copy">
<h2>Check every finding yourself.</h2>
<p>Each one carries the TrajectDB query it came from. Copy it, run it, and read the same rows this report read.</p>
<a href="#workspace">Open the workspace</a>
</div>
</div>
<div class="figcaption"><span>Read by ${escapeHtml(data.readBy)}</span><span>TrajectDB at ${escapeHtml(data.trajectdb)}</span></div>
</section>

${band}

<section class="process" id="runs">
<h2>Every run,<br>with its verdict.</h2>
<p>${escapeHtml(summary)}. Pick one to open it in the workspace.</p>
<div class="tabs" id="tabs"></div>
<div class="findings" id="findings"></div>
<button type="button" class="more" id="more" hidden></button>
</section>

<section class="closing">
<h2>Check your<br>own runs next.</h2>
<button type="button" class="primary" data-copy="npm run check -- path/to/runs.json --html report.html">Copy the command</button>
</section>

<footer class="console">
${picture("desk")}
<div class="console-top"><span>Firstfault / Report</span><span>First wrong step / Evidence / Good run</span></div>
<div class="console-main">
<div>
<h2>Start from the first fault.</h2>
<p>Made on ${escapeHtml(made)} from ${escapeHtml(data.source)}. Read by ${escapeHtml(data.readBy)}, against TrajectDB at ${escapeHtml(data.trajectdb)}.</p>
</div>
<div class="console-links"><a href="#workspace">Open the workspace</a>${groups.length > 0 ? `<a href="#groups">See the fault groups</a>` : ""}<a href="#runs">See every run</a></div>
</div>
<div class="console-end"><span>Firstfault · ${plural(runs, "run", "runs")} checked</span><a href="#top">Return to start</a></div>
</footer>
</main>

<dialog class="index" id="index" aria-label="Index">
<div class="index-grid">
<div class="index-map">
<h2>Find the first fault.</h2>
<svg viewBox="0 0 302 130" preserveAspectRatio="none" aria-hidden="true"><path d="M0 100H178M92 100L154 34H302M226 100L290 34"/><circle cx="92" cy="100" r="5"/><circle cx="154" cy="34" r="5"/><circle cx="226" cy="100" r="5"/></svg>
<p>${plural(runs, "run", "runs")}, each read from its first step to its last.</p>
</div>
<div class="index-routes">
<div class="index-top"><span>Firstfault / Index</span><button type="button" class="index-close" id="close-index">Close</button></div>
<a class="route" href="#top"><span>01</span><strong>Overview</strong>${ARROW}</a>
<a class="route" href="#workspace"><span>02</span><strong>Run workspace</strong>${ARROW}</a>
${groups.length > 0 ? `<a class="route" href="#groups"><span>03</span><strong>Fault groups</strong>${ARROW}</a>` : ""}
<a class="route" href="#runs"><span>${groups.length > 0 ? "04" : "03"}</span><strong>Every run</strong>${ARROW}</a>
<a class="primary" href="#workspace" data-first>${failed > 0 ? "Open the first failure" : "Open the runs"}${ARROW}</a>
</div>
</div>
</dialog>
<script type="application/json" id="data">${json}</script>
<script>${SCRIPT}</script>
</body>
</html>
`;
};
