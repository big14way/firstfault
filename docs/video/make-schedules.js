// Builds the terminal replays from real output kept in logs/. Every line shown is a line the command
// printed; lines are selected ("…" marks where some were left out) and the waits are shortened.
// Nothing is reworded.
const fs = require('fs');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const read = (p) => fs.readFileSync(p, 'utf8').split(/\r?\n/);

// One line of Firstfault's output, coloured.
function paint(line) {
  const t = esc(line);
  if (line === '…' || line.trim() === '…') return '<span class="dim">  …</span>';
  if (/^\d+ runs? checked:/.test(line)) return `<span class="hi">${t}</span>`;
  if (/^FAILED /.test(line)) return t.replace(/^FAILED/, '<span class="bad">FAILED</span>');
  if (/^UNSURE /.test(line)) return t.replace(/^UNSURE/, '<span class="warn">UNSURE</span>');
  if (/^CLEAN /.test(line)) return t.replace(/^CLEAN/, '<span class="ok">CLEAN</span>');
  if (/^Firstfault ·/.test(line)) return `<span class="dim">${t}</span>`;
  if (/^\s+Check it yourself: /.test(line)) return t.replace(/^(\s+Check it yourself: )(.*)$/, '<span class="dim">$1</span><span class="str">$2</span>');
  if (/^\s+(First wrong step|Why|Evidence|Also|Nearest good run|Second check|Found by): /.test(line)) return t.replace(/^(\s+)([A-Za-z ]+:)/, '$1<span class="kw">$2</span>');
  if (/^[-\s]+$/.test(line) && line.includes('--')) return `<span class="dim">${t}</span>`;
  if (/^\d+ rows? from TrajectDB/.test(line)) return `<span class="dim">${t}</span>`;
  if (/\bERROR\b/.test(line) && !/:/.test(line)) return t.replace(/\bERROR\b/g, '<span class="bad">ERROR</span>');
  if (/^(Same fault in several runs|Unsure, worth a look)/.test(line)) return `<span class="kw">${t}</span>`;
  if (/^Model use:/.test(line)) return `<span class="hi">${t}</span>`;
  if (/^\s+Read by /.test(line)) return `<span class="ok">${t}</span>`;
  if (/^\s+A second check /.test(line)) return `<span class="warn">${t}</span>`;
  if (/^\s+reading /.test(line)) return `<span class="dim">${t}</span>`;
  if (/^A good run, below,/.test(line)) return `<span class="dim">${t}</span>`;
  return t;
}
const prompt = (cmd) => ({ html: `<span class="p">➜</span> <span class="dim">firstfault</span> ${esc(cmd)}`, type: true });

// parts: { cmd } | { lines: [...], gap } | { pause }
function build(parts, { start = 0.5, cps = 60 } = {}) {
  const out = []; let t = start;
  for (const part of parts) {
    if (part.pause) { t += part.pause; continue; }
    if (part.cmd) { const p = prompt(part.cmd); out.push({ t: +t.toFixed(2), html: p.html, type: true, cps: part.cps || cps }); t += (`➜ firstfault ${part.cmd}`).length / (part.cps || cps) + (part.after ?? 0.9); continue; }
    for (const line of part.lines) { out.push({ t: +t.toFixed(2), html: paint(line) }); t += /^\s*$/.test(line) ? 0.08 : (part.gap ?? 0.35); }
  }
  // Three empty lines keep the last real lines above the caption strip.
  const end = out.at(-1).t; for (let i = 1; i <= 3; i++) out.push({ t: +(end + 0.05 * i).toFixed(2), html: '' });
  return out;
}
const save = (name, sched) => { fs.writeFileSync(`schedules/${name}.json`, JSON.stringify(sched, null, 1)); console.log(name, sched.length, 'items, ends at', sched.at(-1).t, 's'); };
const need = (lines, re) => { const hit = lines.find((l) => re.test(l)); if (hit === undefined) throw new Error('line not in the log: ' + re); return hit; };
const block = (lines, startRe, n) => { const i = lines.findIndex((l) => startRe.test(l)); if (i < 0) throw new Error('block not in the log: ' + startRe); return lines.slice(i, i + n); };

// 1. npm run demo: the header, the count, the first finding, the fault groups, the report line.
{
  const log = read('logs/demo.txt');
  const first = block(log, /^FAILED  e0a5ea7c/, 11);
  const keep = [0, 1, 2, 3, 4, 5, '…', 7, 9, 10];           // lines of the finding that are shown, by position
  const finding = keep.map((k) => (k === '…' ? '  …' : first[k]));
  const groups = block(log, /^Same fault in several runs/, 6);
  save('t-demo', build([
    { cmd: 'npm run demo', after: 1.3 },
    { lines: [need(log, /^Firstfault · samples\/refund-rich\.json/), '', need(log, /^31 runs checked:/), need(log, /^A good run, below,/), ''], gap: 0.7 },
    { pause: 0.6 },
    { lines: finding, gap: 0.55 },
    { lines: ['', '  …'], gap: 0.4 },
    { lines: groups, gap: 0.4 },
    { lines: ['', need(log, /^Report page written to report\.html/)], gap: 0.5 },
  ]));
}

// 2. Two statements printed under findings, run again with npm run query.
{
  const select = read('logs/query-select.txt'); const traj = read('logs/query-trajectory.txt');
  const rows = (lines) => { const i = lines.findIndex((l) => /^-{3,}/.test(l)) - 1; const j = lines.findIndex((l) => /rows? from TrajectDB/.test(l)); return lines.slice(i, j + 1); };
  const stmt = (lines) => need(lines, /^> node src\/cli\.ts query /).replace(/^> node src\/cli\.ts query /, '');
  save('t-query', build([
    { cmd: `npm run query -- "${stmt(select)}"`, cps: 80, after: 0.9 },
    { lines: rows(select), gap: 0.4 },
    { pause: 1.6 },
    { lines: [''] },
    { cmd: `npm run query -- "${stmt(traj)}"`, cps: 80, after: 0.9 },
    { lines: rows(traj), gap: 0.4 },
  ]));
}

// 3. One check with the reader and the second check: three progress lines, the count, one finding
// the second check set aside, the model-use line.
{
  const out = read('logs/check-model.txt'); const progress = read('logs/check-model.err');
  const finding = block(out, /^UNSURE  ed3b5dd288a6414be614a4a4c6c7a25c/, 9);
  const keep = [0, 1, 2, 3, 5, 6, 7];                       // the query line is left out here; the query scene shows two
  save('t-model', build([
    { cmd: 'node src/cli.ts check samples/trip-rich.json --model google:gemini-3.1-flash-lite --show-uncertain', cps: 80, after: 1.0 },
    { lines: [...progress.filter((l) => /^\s+reading /.test(l)).slice(0, 3), '  …'], gap: 0.45 },
    { lines: [need(out, /^Firstfault · samples\/trip-rich\.json/), '', need(out, /^31 runs checked:/), ''], gap: 0.6 },
    { lines: keep.map((k) => finding[k]), gap: 1.5 },
    { lines: ['', '  …', '', need(out, /^Model use:/)], gap: 0.5 },
  ]));
}
