// The page script. It is plain text here so that it ships exactly as written.
// Everything recorded in a run is untrusted text, so the script only ever sets textContent.

export const SCRIPT = `
const data = JSON.parse(document.getElementById("data").textContent);
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const node = document.createElement(tag); if (cls) node.className = cls; if (text !== undefined) node.textContent = text; return node; };
const NS = "http://www.w3.org/2000/svg";
const shape = (tag, attrs, text) => { const node = document.createElementNS(NS, tag); for (const key in attrs) node.setAttribute(key, attrs[key]); if (text !== undefined) node.textContent = text; return node; };
const clamp = (value) => Math.max(0, Math.min(1, value));
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const pinned = matchMedia("(min-width: 761px)");
const LED = { wrong_change: "a change was made that should not have been, or with wrong values.", not_done: "something the user asked for was never done.", wrong_answer: "the user was left with wrong information.", process_only: "a required question, check or confirmation was skipped; the changes made were the ones asked for." };
const RULES = { retry_loop: "retries that never succeeded", unrecovered_error: "an error never made good", step_error: "a failed step", prerequisite_skipped: "a skipped first step", ruled_out_step: "a step the instructions rule out", repeated_action: "a repeated action", unsourced_value: "a value from nowhere", unsourced_answer: "a reference from nowhere", reply_about_another: "a reply about something else", unusual_reply: "an answer good runs never got", no_progress_loop: "a loop without progress", follow_up_missing: "a step that never came", ended_early: "an early stop", no_last_word: "a record that ends without the agent's answer", declared_failed: "the run's own verdict" };
const WORDS = { FAILED: "failed", UNSURE: "unsure", CLEAN: "clean", ALL: "runs" };
const state = { filter: data.counts.failed > 0 ? "FAILED" : "ALL", list: data.counts.failed > 0 ? "FAILED" : "ALL", selected: -1, stage: 0, step: 1, all: false };
const visible = (filter) => data.runs.map((view, index) => ({ view, index })).filter(({ view }) => filter === "ALL" || view.finding.verdict === filter);
const wrongAt = (f) => (f.verdict !== "CLEAN" && f.firstWrongStep ? f.firstWrongStep.position : null);
const short = (id) => (id.length > 22 ? id.slice(0, 10) + "…" + id.slice(-9) : id);

const copy = (text, button) => {
  const label = button.textContent;
  const done = (word) => { button.textContent = word; setTimeout(() => { button.textContent = label; }, 1500); };
  try { navigator.clipboard.writeText(text).then(() => done("Copied"), () => done("Select and copy")); } catch { done("Select and copy"); }
};
const copyRow = (query) => {
  const row = el("div", "query");
  row.append(el("code", "", query));
  const button = el("button", "link", "Copy query");
  button.type = "button";
  button.addEventListener("click", () => copy(query, button));
  row.append(button);
  return row;
};
const prop = (label, value, cls) => { const row = el("div", "request-property"); row.append(el("span", "", label), el("b", cls || "", value)); return row; };
const record = (label, text) => { const wrap = el("div", "record"); wrap.append(el("small", "", label), el("pre", "", text)); return wrap; };

// ---- The workspace: one run, its steps, the first wrong step and the good run it split from.

const readStep = (box, view, step) => {
  const f = view.finding;
  box.append(el("small", "", "Step inspector"), el("h3", "", step.name || step.kind));
  box.append(prop("step", step.position + " of " + f.stepCount), prop("kind", step.kind + (step.actor && step.actor !== step.name ? " · " + step.actor : "")), prop("status", step.status === "ERROR" ? "error" : step.status === "OK" ? "ok" : "not recorded", step.status === "ERROR" ? "bad" : ""));
  const said = step.text || (step.args || step.result || step.error ? "" : view.rich ? "This step recorded no content." : "Only the name and status of this step were recorded.");
  if (said) box.append(el("p", "say", said));
  if (step.args) box.append(record("arguments", step.args));
  if (step.result) box.append(record("result", step.result));
  if (step.error) box.append(record("error", step.error));
  box.append(el("p", "note", "Every step of this run, from TrajectDB:"), copyRow(view.stepsQuery));
  box.append(el("small", "", (step.position === wrongAt(f) ? "First wrong step" : "As recorded") + (step.cut ? " · shortened" : "")));
};

const locate = (box, view) => {
  const f = view.finding;
  if (f.verdict === "CLEAN") {
    box.append(el("small", "", "Verdict"), el("h3", "", "Clean"), prop("steps", String(f.stepCount)), prop("agent", f.agent || "not recorded"), el("p", "say", "Nothing in the record says this run went wrong."), el("small", "", "No fault found"));
    return;
  }
  const step = f.firstWrongStep;
  const byRules = f.decidedBy === "rules";
  const at = step ? step.position : null;
  const lead = byRules ? (f.signals.find((s) => s.position === at && s.rule !== "declared_failed") || f.signals.find((s) => s.rule !== "declared_failed")) : null;
  box.append(el("small", "", f.verdict === "FAILED" ? "First wrong step" : "Possible fault"), el("h3", "", step ? step.name : "Not located"));
  box.append(prop("step", step ? step.position + " of " + f.stepCount : "not located"), prop("found by", byRules ? (lead ? RULES[lead.rule] || lead.rule : "rules") : f.decidedBy));
  if (f.confidence !== null) box.append(prop("confidence", f.confidence.toFixed(2)));
  box.append(el("p", "say", f.cause));
  const processOnly = f.challenge && f.challenge.stands === "yes" && f.challenge.effect === "process_only";
  if (f.verdict === "UNSURE") box.append(el("p", "note", processOnly ? "Not reported as a failure: a second check agreed the step was a mistake, but only of process. A required question, check or confirmation was skipped, and the changes made were the ones asked for." : "Not reported as a failure: the evidence is not strong enough to call it."));
  for (const item of f.evidence) { const quote = el("blockquote", "", item.quote); const wrap = el("div", "record"); wrap.append(el("small", "", "step " + item.position + " · " + item.field), quote); box.append(wrap); }
  if (!byRules) box.append(el("p", "note", "Read by " + f.decidedBy + ". Every quote was found in the step it names."));
  if (f.instructionsDiffer && ![f.cause].concat(f.signals.map((signal) => signal.summary)).some((text) => /given different instructions/.test(text))) box.append(el("p", "note", "This run was given different instructions from the good runs of this agent."));
  if (lead && lead.confirmedBefore) box.append(el("p", "note", "Seen before: an engineer confirmed this same fault on " + lead.confirmedBefore.times + " earlier run(s) of this agent."));
  if (f.challenge && f.challenge.stands === "yes" && !processOnly) box.append(el("p", "note", "A second check tried to knock this down against the record and could not." + (LED[f.challenge.effect] ? " What it led to: " + LED[f.challenge.effect] : "")));
  if (f.challenge && f.challenge.stands === "no") { box.append(el("p", "note", "A second check found the record does not support it: " + f.challenge.reason)); for (const item of f.challenge.evidence) box.append(el("blockquote", "counter", item.quote)); }
  if (f.modelError) box.append(el("p", "note", "The model could not be reached for this run, so this rests on the rules alone."));
  if (f.surfacedAt) box.append(el("p", "note", "It showed later, at step " + f.surfacedAt.position + ": " + f.surfacedAt.summary));
  box.append(el("p", "note", "Check it yourself in TrajectDB:"));
  if (lead) box.append(copyRow(lead.query));
  if (lead && lead.usualQuery) box.append(el("p", "note", "The runs of this agent that do take the step:"), copyRow(lead.usualQuery));
  else if (step) box.append(copyRow("SELECT name, status, output_text, tool_args, tool_result FROM spans WHERE trace_id = '" + f.runId.replaceAll("'", "''") + "' AND span_id = '" + step.spanId + "'"));
  for (const signal of f.signals) if (signal !== lead && signal.rule !== "declared_failed") { box.append(el("p", "note", "Also: " + signal.summary), copyRow(signal.query)); }
  const group = f.verdict === "FAILED" ? data.groups.find((g) => g.runIds.includes(f.runId)) : null;
  if (group) {
    const others = group.runIds.filter((id) => id !== f.runId);
    box.append(el("p", "note", "Same fault in " + others.length + " other run" + (others.length === 1 ? "" : "s") + " of " + group.agent + ":"));
    const links = el("div", "links");
    for (const id of others) {
      const link = el("button", "link", short(id));
      link.type = "button"; link.title = id;
      link.addEventListener("click", () => openRun(data.runs.findIndex((v) => v.finding.runId === id), false));
      links.append(link);
    }
    box.append(links);
  }
  box.append(el("small", "", "Evidence from the record"));
};

const compare = (box, view) => {
  const f = view.finding;
  if (!f.split) {
    box.append(el("small", "", "Nearest good run"), el("h3", "", "Not compared"), el("p", "say", "This run was not set against a good run of the same agent."), el("small", "", "No comparison"));
    return;
  }
  const where = f.split.sameSteps ? "The two runs take the same steps in the same order, so the difference is in what the steps were given or returned." : f.split.position === null ? "This run does the same steps and then stops early." : f.split.position === 1 ? "The two runs differ from the first step." : "The two runs match up to step " + (f.split.position - 1) + " and differ at step " + f.split.position + ".";
  box.append(el("small", "", f.split.unsure ? "Nearest run, itself unsure" : "Nearest good run"), el("h3", "", f.split.position === null ? "Stops early" : "Splits at step " + f.split.position));
  const good = prop(f.split.unsure ? "unsure run" : "good run", short(f.split.goodRunId));
  good.title = f.split.goodRunId;
  box.append(good, prop("good runs compared", String(f.split.poolSize)), prop("same until", f.split.position === null ? "its last step" : f.split.position === 1 ? "nothing" : "step " + (f.split.position - 1)));
  box.append(el("p", "", where + (f.split.unsure ? " The run it is set against is marked unsure itself: no run found clean could be used." : "")));
  good.title = good.title + (f.split.unsure ? " · no step of this run was found to have failed, but the check is unsure about it" : " · a good run is a run of this agent the check found nothing wrong with");
  // Rows are TrajectDB's own DIFF TRAJECTORIES output: SAME, CHANGED, ONLY_A or ONLY_B, with "-" for a gap.
  const grid = el("div", "split");
  grid.append(el("small", "", "This run"), el("small", "", "Good run"));
  const label = (value) => (value === "-" ? "" : value.replace(/^d[0-9]+:/, ""));
  for (const row of f.split.rows) {
    const same = row.op === "SAME";
    const status = /status ([A-Z]+) -> ([A-Z]+)/.exec(row.detail);
    const a = label(row.a); const b = label(row.b);
    const one = el("div", same ? "" : a ? "diff" : "gap", a ? a + (status ? " · " + status[1] : "") : "·");
    const two = el("div", same ? "" : b ? "diff" : "gap", b ? b + (status ? " · " + status[2] : "") : "·");
    one.title = row.detail; two.title = row.detail;
    grid.append(one, two);
  }
  box.append(grid, copyRow(f.split.query), el("small", "", "TrajectDB's own comparison"));
};

const inspect = () => {
  const view = data.runs[state.selected];
  const box = $("inspector");
  box.replaceChildren();
  box.scrollTop = 0;
  if (!view) { box.append(el("small", "", "Step inspector"), el("h3", "", "No run"), el("p", "say", "There is no run in this list.")); return; }
  if (state.stage === 2) compare(box, view);
  else if (state.stage === 1) locate(box, view);
  else readStep(box, view, view.steps.find((s) => s.position === state.step) || view.steps[0] || { position: 0, kind: "", name: "No steps recorded", actor: "", status: "UNSET", text: "", args: "", result: "", error: "", cut: false });
};

const drawMap = () => {
  const view = data.runs[state.selected];
  const map = $("map");
  map.replaceChildren();
  if (!view) return;
  const f = view.finding;
  const n = Math.max(1, f.stepCount);
  const early = f.split && f.split.position === null;
  // Drawn at the size it is shown, so its labels stay readable on a narrow screen.
  const width = Math.max(280, Math.min(560, map.clientWidth || 560));
  map.setAttribute("viewBox", "0 0 " + width + " 84");
  const X0 = 24; const X1 = width - 24; const end = early ? X0 + (X1 - X0) * 0.78 : X1; const Y = 34;
  const at = (position) => (n === 1 ? X0 : X0 + (end - X0) * (position - 1) / (n - 1));
  const wrong = wrongAt(f);
  const fork = f.split ? (early ? end : at(f.split.position)) : null;
  map.append(shape("path", { d: "M" + X0 + " " + Y + "H" + end + (fork === null ? "" : "M" + fork.toFixed(1) + " " + Y + "V65H" + X1) }));
  const lit = wrong === null ? end : at(wrong);
  if (lit - X0 > 4 && !calm) map.append(shape("path", { d: "M" + X0 + " " + Y + "H" + lit.toFixed(1), class: "request-flow" }));
  const nodes = [{ x: X0, text: "step 1", anchor: "start", cls: "" }];
  if (n > 1) nodes.push({ x: end, text: "step " + n, anchor: "end", cls: "" });
  if (wrong !== null) {
    const x = at(wrong);
    const name = f.firstWrongStep.name.length > 22 ? f.firstWrongStep.name.slice(0, 21) + "…" : f.firstWrongStep.name;
    for (let i = nodes.length - 1; i >= 0; i -= 1) if (Math.abs(nodes[i].x - x) < 1) nodes.splice(i, 1); else if (Math.abs(nodes[i].x - x) < 130) nodes[i].text = "";
    nodes.push({ x, text: wrong + " · " + name, anchor: x < 150 ? "start" : x > X1 - 126 ? "end" : "middle", cls: "on" });
  }
  for (const node of nodes) {
    map.append(shape("circle", { cx: node.x.toFixed(1), cy: Y, r: 5, class: node.cls }));
    if (node.text) map.append(shape("text", { x: node.x.toFixed(1), y: 15, "text-anchor": node.anchor }, node.text));
  }
  if (state.stage === 0 && state.step !== wrong && n > 1) map.append(shape("circle", { cx: at(state.step).toFixed(1), cy: Y, r: 2.5, class: "at" }));
  if (fork !== null) map.append(shape("text", { x: X1, y: 80, "text-anchor": "end" }, "good run " + short(f.split.goodRunId)));
};

const paint = () => {
  const view = data.runs[state.selected];
  for (const row of $("rows").children) {
    const here = Number(row.dataset.position);
    // Read marks the step being read, Locate the first wrong step, Compare the step where the good run parts.
    const on = view && here === state.step && (state.stage === 0 || (state.stage === 1 && here === wrongAt(view.finding)) || (state.stage === 2 && view.finding.split !== null && view.finding.split.position === here));
    row.setAttribute("aria-pressed", String(Boolean(on)));
    if (on) { const list = $("rows"); const top = row.offsetTop - list.offsetTop; if (top < list.scrollTop) list.scrollTop = top; else if (top + row.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = top + row.offsetHeight - list.clientHeight; }
  }
  [...$("stages").children].forEach((button, index) => button.setAttribute("aria-pressed", String(index === state.stage)));
  drawMap();
  inspect();
};

const setStage = (stage) => {
  const view = data.runs[state.selected];
  if (view) {
    const f = view.finding;
    const wrong = wrongAt(f);
    if (stage === 0 && state.stage !== 0) state.step = 1;
    if (stage === 1 && wrong !== null) state.step = wrong;
    if (stage === 2) state.step = f.split && f.split.position !== null ? f.split.position : wrong !== null ? wrong : state.step;
  }
  state.stage = stage;
  paint();
};

const renderRun = () => {
  const view = data.runs[state.selected];
  const rows = visible(state.filter);
  const place = rows.findIndex(({ index }) => index === state.selected);
  const location = $("location");
  location.replaceChildren();
  const turn = el("span", "request-turn");
  const back = el("button", "", "‹"); back.type = "button"; back.setAttribute("aria-label", "Previous run"); back.disabled = place <= 0;
  const next = el("button", "", "›"); next.type = "button"; next.setAttribute("aria-label", "Next run"); next.disabled = place < 0 || place >= rows.length - 1;
  back.addEventListener("click", () => openRun(rows[place - 1].index, false));
  next.addEventListener("click", () => openRun(rows[place + 1].index, false));
  turn.append(back, el("span", "", rows.length === 0 ? "0 " + WORDS[state.filter] : (place + 1) + " of " + rows.length + " " + WORDS[state.filter]), next);
  const list = $("rows");
  list.replaceChildren();
  const axis = $("axis");
  axis.replaceChildren();
  if (!view) {
    location.append(el("b", "", "No run in this list"), turn);
    $("caption").replaceChildren(el("span", "", "Nothing to show"), el("span", "", ""));
    paint();
    return;
  }
  const f = view.finding;
  const id = el("b", "", f.runId); id.title = f.runId;
  location.append(id, el("span", "", "/ " + (f.agent || "agent not recorded") + " · " + f.stepCount + " steps · " + (view.rich ? "content recorded" : "names and status only")), turn, el("span", "request-time " + f.verdict, f.verdict));
  // A row per step. Steps the agent issued in the same turn share a column, so the bars read left to right as turns.
  const turns = [...new Set(view.steps.map((step) => step.batch))];
  const slot = new Map(turns.map((batch, index) => [batch, index]));
  const count = Math.max(1, turns.length);
  axis.append(el("span", "", "turn 1"));
  if (count > 2) axis.append(el("span", "", "turn " + Math.ceil(count / 2)));
  if (count > 1) axis.append(el("span", "", "turn " + count));
  list.className = "request-rows" + (view.steps.length > 3 ? " dense" : "");
  const wrong = wrongAt(f);
  for (const step of view.steps) {
    const row = el("button", "request-row" + (step.status === "ERROR" ? " is-error" : "") + (step.position === wrong ? " is-wrong" : ""));
    row.type = "button";
    row.dataset.position = String(step.position);
    const name = el("span", "request-name", step.name || step.kind);
    name.title = (step.name || step.kind) + (step.position === wrong ? " (first wrong step)" : "") + (step.status === "ERROR" ? " (error)" : "");
    const track = el("span", "request-track");
    const bar = el("span", "request-bar");
    bar.style.left = (slot.get(step.batch) / count * 100).toFixed(2) + "%";
    bar.style.width = Math.max(100 / count, 1.5).toFixed(2) + "%";
    track.append(bar);
    row.append(name, track, el("span", "request-duration", String(step.position)));
    row.addEventListener("click", () => { state.step = step.position; state.stage = step.position === wrong ? 1 : 0; paint(); });
    list.append(row);
  }
  list.scrollTop = 0;
  $("caption").replaceChildren(el("span", "", f.split ? (f.split.unsure ? "Set against run " + f.split.goodRunId + ", itself marked unsure" : "Set against good run " + f.split.goodRunId) : "No good run to set it against"), el("span", "", f.split ? f.split.poolSize + " good run" + (f.split.poolSize === 1 ? "" : "s") + " compared" : f.verdict === "CLEAN" ? "Clean" : "Rules only"));
  paint();
};

const band = () => {
  const rect = $("scroll").getBoundingClientRect();
  const p = (innerHeight - rect.top) / (rect.height + innerHeight);
  return { p, stage: p < 0.27 ? 0 : p < 0.48 ? 1 : 2 };
};

// Open a run in the workspace. From elsewhere on the page it also brings the workspace into view, held at its first wrong step.
const openRun = (index, travel) => {
  if (index < 0) return;
  state.selected = index;
  const view = data.runs[index];
  if (state.filter !== "ALL" && view.finding.verdict !== state.filter) state.filter = view.finding.verdict;
  const wrong = wrongAt(view.finding);
  state.stage = pinned.matches ? band().stage : wrong !== null ? 1 : 0;
  if (travel && pinned.matches) state.stage = 1;
  state.step = state.stage === 0 || wrong === null ? 1 : wrong;
  if (state.stage === 2 && view.finding.split && view.finding.split.position !== null) state.step = view.finding.split.position;
  renderRun();
  if (travel) {
    const top = $("scroll").getBoundingClientRect().top + scrollY;
    scrollTo({ top: pinned.matches ? top - 102 : top - 110, behavior: calm ? "auto" : "smooth" });
  }
};

const setFilter = (filter, travel) => {
  state.filter = filter;
  state.list = filter;
  state.all = false;
  const rows = visible(filter);
  renderList();
  if (rows.length > 0) openRun(rows[0].index, travel);
  else if (travel) $("runs").scrollIntoView();
};

// ---- Every run, one row each.

const renderList = () => {
  const tabs = $("tabs");
  tabs.replaceChildren();
  for (const [key, label, count] of [["FAILED", "Failed", data.counts.failed], ["UNSURE", "Unsure", data.counts.unsure], ["CLEAN", "Clean", data.counts.clean], ["ALL", "All", data.counts.runs]]) {
    const button = el("button", "request-stage", label + " " + count);
    button.type = "button";
    button.setAttribute("aria-pressed", String(state.list === key));
    button.addEventListener("click", () => { state.list = key; state.all = false; renderList(); });
    tabs.append(button);
  }
  const rows = visible(state.list);
  const shown = state.all ? rows : rows.slice(0, 8);
  const list = $("findings");
  list.replaceChildren();
  if (rows.length === 0) list.append(el("p", "", "No runs in this list."));
  for (const { view, index } of shown) {
    const f = view.finding;
    const item = el("button", "finding");
    item.type = "button";
    const title = f.verdict === "CLEAN" ? "Nothing wrong found" : f.firstWrongStep ? "Step " + f.firstWrongStep.position + " of " + f.stepCount + " · " + f.firstWrongStep.name : "First wrong step not located";
    const meta = el("small");
    meta.append(el("b", f.verdict, f.verdict), el("span", "", f.runId), el("span", "", (f.agent || "agent not recorded") + " · " + f.stepCount + " steps"));
    item.append(el("h3", "", title), el("p", "", f.verdict === "CLEAN" ? "Nothing in the record says this run went wrong." : f.cause), meta);
    item.addEventListener("click", () => { state.filter = state.list; openRun(index, true); });
    list.append(item);
  }
  const more = $("more");
  more.hidden = state.all || rows.length <= shown.length;
  more.textContent = "Show all " + rows.length;
};

// ---- Scroll: the workspace tilts in, holds while its three stages pass, and the pictures drift.

let seen = -1;
const scenes = [...document.querySelectorAll(".scene .stage")].map((stage) => ({ stage, art: stage.querySelector(".art"), light: stage.querySelector(".light"), live: stage.querySelector(".signal .live") }));
const onScroll = () => {
  const vh = innerHeight;
  if (pinned.matches) {
    const { p, stage } = band();
    if (!calm) {
      const enter = clamp((p - 0.052) / 0.144);
      const leave = clamp((p - 0.588) / 0.119);
      const scale = 0.92 + 0.08 * enter - 0.02 * leave;
      const tilt = 4 * (1 - enter) - leave;
      $("window").style.transform = scale > 0.9995 && Math.abs(tilt) < 0.01 ? "none" : "scale(" + scale.toFixed(4) + ") rotateX(" + tilt.toFixed(3) + "deg)";
    }
    if (stage !== seen) { seen = stage; setStage(stage); }
  }
  if (calm) return;
  for (const scene of scenes) {
    const rect = scene.stage.getBoundingClientRect();
    if (rect.bottom < -40 || rect.top > vh + 40) continue;
    const through = clamp((vh - rect.top) / (vh + rect.height));
    if (scene.art) scene.art.style.transform = "translate3d(0," + (12 - 24 * through).toFixed(2) + "px,0)";
    if (scene.light) scene.light.style.opacity = (0.06 + 0.12 * (1 - Math.abs(through - 0.5) * 2)).toFixed(3);
    if (scene.live) scene.live.style.strokeDasharray = Math.min(1, through / 0.75).toFixed(4) + " 1";
  }
};
let waiting = false;
addEventListener("scroll", () => { if (waiting) return; waiting = true; requestAnimationFrame(() => { waiting = false; onScroll(); }); }, { passive: true });
addEventListener("resize", () => { drawMap(); onScroll(); });

const reveal = new IntersectionObserver((entries) => { for (const entry of entries) if (entry.isIntersecting) { entry.target.classList.add("in"); reveal.unobserve(entry.target); } }, { threshold: 0.2 });
for (const node of document.querySelectorAll(".reveal")) reveal.observe(node);

// ---- Controls outside the workspace.

[...$("stages").children].forEach((button, index) => button.addEventListener("click", () => setStage(index)));
for (const button of document.querySelectorAll("[data-filter]")) button.addEventListener("click", () => setFilter(button.dataset.filter, true));
for (const link of document.querySelectorAll("[data-run]")) link.addEventListener("click", (event) => { event.preventDefault(); state.filter = "FAILED"; openRun(data.runs.findIndex((view) => view.finding.runId === link.dataset.run), true); });
for (const button of document.querySelectorAll("[data-copy]")) button.addEventListener("click", () => copy(button.dataset.copy, button));
for (const link of document.querySelectorAll("[data-first]")) link.addEventListener("click", (event) => { event.preventDefault(); closeIndex(true); const rows = visible(state.filter); if (rows.length > 0 && state.selected === -1) openRun(rows[0].index, false); $("workspace").scrollIntoView(); });
$("more").addEventListener("click", () => { state.all = true; renderList(); });

const index = $("index");
const closeIndex = (now) => {
  if (!index.open) return;
  if (now || calm) { index.close(); return; }
  index.classList.add("closing-now");
  setTimeout(() => { index.classList.remove("closing-now"); index.close(); }, 280);
};
$("open-index").addEventListener("click", () => index.showModal());
$("close-index").addEventListener("click", () => closeIndex(false));
index.addEventListener("click", (event) => { if (event.target === index) closeIndex(false); });
index.addEventListener("cancel", (event) => { event.preventDefault(); closeIndex(false); });
for (const route of index.querySelectorAll(".route")) route.addEventListener("click", () => closeIndex(true));

renderList();
const first = visible(state.filter);
if (first.length > 0) { state.selected = first[0].index; }
renderRun();
onScroll();
`;
