// The report's pictures, drawn here so the page needs no image files and no network.
// Each one shows the same thing the report is about: a run as a lit line passing through its steps.

type P = [number, number, number];
interface Cam { ox: number; oy: number; s: number }

const W = 1600;
const H = 900;
const AMBER = "#ffbe62";

const n1 = (value: number): string => String(Math.round(value * 100) / 100);
const px = (value: number): string => String(Math.round(value));
const sx = (c: Cam, [x, y]: P): number => c.ox + (x + y) * 0.866 * c.s;
const sy = (c: Cam, [x, y, z]: P): number => c.oy + (y - x) * 0.5 * c.s - z * c.s;
const pt = (c: Cam, p: P): string => `${px(sx(c, p))},${px(sy(c, p))}`;
const poly = (c: Cam, points: P[], attrs: string): string => `<polygon points="${points.map((p) => pt(c, p)).join(" ")}" ${attrs}/>`;
const line = (c: Cam, points: P[], attrs: string): string => `<polyline points="${points.map((p) => pt(c, p)).join(" ")}" fill="none" stroke-linecap="round" stroke-linejoin="round" ${attrs}/>`;

/** A small repeatable random source, so every report draws the same picture. */
const seeded = (seed: number): (() => number) => {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
};

interface Box { x: number; y: number; z: number; dx: number; dy: number; dz: number }

/** A machined block: top, the face toward the viewer on the left, and the one on the right. */
const box = (c: Cam, b: Box, tone = 1): string => {
  const x1 = b.x + b.dx;
  const y1 = b.y + b.dy;
  const z1 = b.z + b.dz;
  const edge = `stroke="#eaede4" stroke-opacity="${n1(0.13 * tone)}" stroke-width="1"`;
  return [
    poly(c, [[b.x, y1, b.z], [x1, y1, b.z], [x1, y1, z1], [b.x, y1, z1]], `fill="url(#right)"`),
    poly(c, [[b.x, b.y, b.z], [b.x, y1, b.z], [b.x, y1, z1], [b.x, b.y, z1]], `fill="url(#left)"`),
    poly(c, [[b.x, b.y, z1], [x1, b.y, z1], [x1, y1, z1], [b.x, y1, z1]], `fill="url(#top)" ${edge}`),
    line(c, [[b.x, b.y, z1], [b.x, y1, z1], [x1, y1, z1]], `stroke="#eaede4" stroke-opacity="${n1(0.3 * tone)}" stroke-width="1.2"`)
  ].join("");
};

/** A bolt head lying on a top face. */
const bolt = (c: Cam, p: P, r: number): string => {
  const cx = sx(c, p);
  const cy = sy(c, p);
  const rx = r * c.s * 1.22;
  const ry = r * c.s * 0.71;
  return `<ellipse cx="${n1(cx)}" cy="${n1(cy)}" rx="${n1(rx)}" ry="${n1(ry)}" fill="#0a0f10" stroke="#eaede4" stroke-opacity=".2" stroke-width="1"/>` +
    `<ellipse cx="${n1(cx)}" cy="${n1(cy - ry * 0.45)}" rx="${n1(rx * 0.62)}" ry="${n1(ry * 0.5)}" fill="#2a3537"/>`;
};

/** A ring on the face toward the viewer, where the line leaves a block. */
const port = (c: Cam, x: number, y: number, z: number, r: number, lit: number): string => {
  const ring: P[] = [];
  for (let i = 0; i < 18; i += 1) {
    const a = (i / 18) * Math.PI * 2;
    ring.push([x, y + Math.cos(a) * r, z + Math.sin(a) * r]);
  }
  return poly(c, ring, `fill="#0b1112" stroke="${AMBER}" stroke-opacity="${n1(0.25 + lit * 0.5)}" stroke-width="1.4"`) +
    poly(c, ring.map(([px, py, pz]): P => [px, y + (py - y) * 0.55, z + (pz - z) * 0.55]), `fill="${AMBER}" fill-opacity="${n1(lit * 0.9)}" filter="url(#glow-s)"`);
};

/** The lit line itself: a wide soft glow, the glass around it, and a bright core. */
const tube = (c: Cam, points: P[], lit: number): string => {
  if (points.length < 2) return "";
  const glass = line(c, points, `stroke="#eaede4" stroke-opacity=".13" stroke-width="${n1(c.s * 0.15)}"`);
  if (lit <= 0) return glass + line(c, points, `stroke="#5d6b66" stroke-opacity=".7" stroke-width="${n1(c.s * 0.035)}"`);
  return line(c, points, `stroke="${AMBER}" stroke-opacity="${n1(0.42 * lit)}" stroke-width="${n1(c.s * 0.36)}" filter="url(#glow-l)"`) +
    glass +
    line(c, points, `stroke="${AMBER}" stroke-opacity="${n1(0.95 * lit)}" stroke-width="${n1(c.s * 0.085)}" filter="url(#glow-s)"`) +
    line(c, points, `stroke="#fff3d6" stroke-opacity="${n1(lit)}" stroke-width="${n1(c.s * 0.03)}"`);
};

/** What of the line shows through a block it passes inside. */
const inside = (c: Cam, points: P[], lit: number): string =>
  lit <= 0 || points.length < 2 ? "" : line(c, points, `stroke="${AMBER}" stroke-opacity="${n1(0.34 * lit)}" stroke-width="${n1(c.s * 0.3)}" filter="url(#glow-l)"`) +
    line(c, points, `stroke="#ffd79a" stroke-opacity="${n1(0.5 * lit)}" stroke-width="${n1(c.s * 0.05)}" filter="url(#glow-s)"`);

const DEFS = `<defs>
<linearGradient id="top" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2b3639"/><stop offset=".55" stop-color="#1b2427"/><stop offset="1" stop-color="#141b1d"/></linearGradient>
<linearGradient id="left" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#172022"/><stop offset="1" stop-color="#0d1314"/></linearGradient>
<linearGradient id="right" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#10171a"/><stop offset="1" stop-color="#080c0d"/></linearGradient>
<linearGradient id="plate" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1a2224"/><stop offset="1" stop-color="#0c1112"/></linearGradient>
<radialGradient id="haze" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="${AMBER}" stop-opacity=".2"/><stop offset=".5" stop-color="${AMBER}" stop-opacity=".06"/><stop offset="1" stop-color="${AMBER}" stop-opacity="0"/></radialGradient>
<filter id="glow-l" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="16"/></filter>
<filter id="glow-s" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="2.6"/></filter>
<filter id="far-1" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="1.6"/></filter>
<filter id="far-2" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="3.8"/></filter>
<filter id="far-3" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="7"/></filter>
</defs>`;

const depth = (steps: number): string => (steps <= 0 ? "" : ` filter="url(#far-${Math.min(3, steps)})"`);

interface RailOptions {
  cam: Cam;
  blocks: number;
  /** The block in focus; the others blur with distance from it. */
  focus: number;
  /** Across the rail. The second line, when there is one, runs beside the first. */
  lanes: { y: number; lit: number; leaves?: number }[];
  bend?: number;
  seed: number;
}

/** A rail of blocks with one or two lines running through them, seen from above and to the side. */
const rail = (o: RailOptions): string => {
  const c = o.cam;
  const pitch = 2.5;
  const length = 1.15;
  const height = 1.05;
  const zc = 0.56;
  const random = seeded(o.seed);
  const wide = Math.max(...o.lanes.map((lane) => lane.y)) - Math.min(...o.lanes.map((lane) => lane.y));
  const y0 = Math.min(...o.lanes.map((lane) => lane.y)) - 0.85;
  const dy = wide + 1.7;
  const first = -3;
  const last = o.blocks + 2;
  const across = (lane: RailOptions["lanes"][number], x: number): number => {
    const bend = o.bend === undefined ? 0 : Math.tanh((x - (o.focus * pitch + length / 2)) / 0.42) * o.bend;
    const leave = lane.leaves === undefined ? 0 : Math.max(0, x - (lane.leaves * pitch + length)) ** 1.5 * 0.55;
    return lane.y + bend + leave;
  };
  const path = (lane: RailOptions["lanes"][number], from: number, to: number): P[] => {
    const points: P[] = [];
    for (let x = from; x < to; x += 0.14) points.push([x, across(lane, x), zc]);
    points.push([to, across(lane, to), zc]);
    // A straight stretch needs only its two ends.
    return points.filter((point, index) => index === 0 || index === points.length - 1 || Math.abs(points[index - 1]![1] + points[index + 1]![1] - 2 * point[1]) > 0.0004);
  };
  const out: string[] = [];
  // The plate everything stands on, and the light the lines throw on it.
  out.push(`<g${depth(1)}>${box(c, { x: first * pitch, y: y0 - 1.1, z: -0.3, dx: (last - first) * pitch, dy: dy + 2.2, dz: 0.3 }, 0.6)}</g>`);
  for (let k = last; k >= first; k -= 1) {
    const x = k * pitch;
    const blur = depth(Math.round(Math.abs(k - o.focus) * 0.8));
    const real = k >= 0 && k < o.blocks;
    const group: string[] = [];
    for (const lane of o.lanes) {
      const lit = lane.lit;
      const from = x + (real ? length : 0);
      const to = x + pitch;
      const mid: P = [(from + to) / 2, across(lane, (from + to) / 2), 0];
      if (lit > 0) group.push(`<ellipse cx="${n1(sx(c, mid))}" cy="${n1(sy(c, mid))}" rx="${n1(c.s * 1.25)}" ry="${n1(c.s * 0.42)}" fill="${AMBER}" fill-opacity="${n1(0.2 * lit)}" filter="url(#glow-l)"/>`);
      group.push(tube(c, path(lane, from, to), lit));
    }
    if (real) {
      group.push(box(c, { x, y: y0, z: 0, dx: length, dy, dz: height }));
      for (const lane of o.lanes) {
        if (lane.leaves !== undefined && k > lane.leaves) continue;
        group.push(inside(c, path(lane, x, x + length), lane.lit));
        group.push(port(c, x, across(lane, x), zc, 0.2, lane.lit));
      }
      const inset = 0.17;
      for (const [bx, by] of [[x + inset, y0 + inset], [x + length - inset, y0 + inset], [x + inset, y0 + dy - inset], [x + length - inset, y0 + dy - inset]] as const) group.push(bolt(c, [bx, by, height], 0.075));
    } else if (k % 2 === 0) {
      // Between and beyond the blocks: low clamps that hold the line.
      const y = o.lanes[0]!.y;
      group.push(box(c, { x: x + 0.2, y: y - 0.45 + random() * 0.1, z: 0, dx: 0.5, dy: 0.9, dz: 0.26 }, 0.7));
    }
    out.push(`<g${blur}>${group.join("")}</g>`);
  }
  return out.join("");
};

interface FieldOptions { cam: Cam; cols: number; rows: number; route: [number, number][]; seed: number; focus: [number, number] }

/** A plate of many small blocks with one lit route among them. */
const field = (o: FieldOptions): string => {
  const c = o.cam;
  const gap = 2.1;
  const random = seeded(o.seed);
  const on = new Set(o.route.map(([i, j]) => `${i}:${j}`));
  const centre = (i: number, j: number): P => [i * gap + 0.5, j * gap + 0.5, 0.3];
  const out: string[] = [];
  out.push(`<g${depth(1)}>${box(c, { x: -2, y: -2, z: -0.25, dx: o.cols * gap + 3, dy: o.rows * gap + 3, dz: 0.25 }, 0.5)}</g>`);
  // Unlit lines first: every block is joined to a neighbour.
  const dim: string[] = [];
  for (let i = 0; i < o.cols; i += 1) for (let j = 0; j < o.rows; j += 1) {
    if (random() < 0.55 && i + 1 < o.cols) dim.push(tube(c, [centre(i, j), centre(i + 1, j)], 0));
    if (random() < 0.4 && j + 1 < o.rows) dim.push(tube(c, [centre(i, j), centre(i, j + 1)], 0));
  }
  out.push(`<g${depth(1)}>${dim.join("")}</g>`);
  const lit: P[] = [];
  o.route.forEach(([i, j], index) => {
    const here = centre(i, j);
    void index;
    lit.push(here);
  });
  const glowUnder = o.route.map(([i, j]) => { const p = centre(i, j); return `<ellipse cx="${n1(sx(c, [p[0], p[1], 0]))}" cy="${n1(sy(c, [p[0], p[1], 0]))}" rx="${n1(c.s * 1.4)}" ry="${n1(c.s * 0.55)}" fill="${AMBER}" fill-opacity=".16" filter="url(#glow-l)"/>`; }).join("");
  out.push(glowUnder);
  for (let i = o.cols - 1; i >= 0; i -= 1) for (let j = 0; j < o.rows; j += 1) {
    const far = Math.round((Math.abs(i - o.focus[0]) + Math.abs(j - o.focus[1])) * 0.55);
    const tall = 0.42 + random() * 0.3;
    const piece = [box(c, { x: i * gap, y: j * gap, z: 0, dx: 1, dy: 1, dz: tall }, on.has(`${i}:${j}`) ? 1.4 : 0.8)];
    piece.push(bolt(c, [i * gap + 0.5, j * gap + 0.5, tall], 0.16));
    if (on.has(`${i}:${j}`)) piece.push(`<ellipse cx="${n1(sx(c, [i * gap + 0.5, j * gap + 0.5, tall]))}" cy="${n1(sy(c, [i * gap + 0.5, j * gap + 0.5, tall]))}" rx="${n1(c.s * 0.2)}" ry="${n1(c.s * 0.12)}" fill="${AMBER}" filter="url(#glow-s)"/>`);
    out.push(`<g${depth(far)}>${piece.join("")}</g>`);
  }
  out.push(tube(c, lit, 1));
  return out.join("");
};

const frame = (body: string, haze: [number, number, number]): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${DEFS}<rect width="${W}" height="${H}" fill="#0a0f10"/>` +
  `<ellipse cx="${haze[0]}" cy="${haze[1]}" rx="${haze[2]}" ry="${Math.round(haze[2] * 0.62)}" fill="url(#haze)"/>${body}</svg>`;

export type ArtName = "hero" | "close" | "field" | "many" | "pair" | "console";

const draw: Record<ArtName, () => string> = {
  // One run, lit from end to end.
  hero: () => frame(rail({ cam: { ox: -40, oy: 1085, s: 122 }, blocks: 8, focus: 4, lanes: [{ y: 0, lit: 1 }], bend: 0.32, seed: 7 }), [1150, 380, 760]),
  // The same line from close by.
  close: () => frame(rail({ cam: { ox: 240, oy: 1010, s: 150 }, blocks: 4, focus: 2, lanes: [{ y: 0, lit: 1 }], bend: 0.34, seed: 11 }), [1050, 380, 800]),
  // One lit route among many steps.
  field: () => frame(field({ cam: { ox: 330, oy: 620, s: 78 }, cols: 8, rows: 6, route: [[0, 4], [1, 4], [2, 4], [2, 3], [3, 3], [4, 3], [4, 2], [5, 2], [6, 2], [6, 1], [7, 1]], seed: 23, focus: [4, 3] }), [1000, 380, 760]),
  // Several runs, the same step.
  many: () => frame(rail({ cam: { ox: 300, oy: 900, s: 96 }, blocks: 6, focus: 3, lanes: [{ y: -1.5, lit: 0.9 }, { y: 0, lit: 1 }, { y: 1.5, lit: 0.8 }], seed: 31 }), [1100, 400, 760]),
  // Two runs side by side; one leaves the path the other keeps.
  pair: () => frame(rail({ cam: { ox: 420, oy: 860, s: 104 }, blocks: 6, focus: 3, lanes: [{ y: -0.75, lit: 1 }, { y: 0.75, lit: 0.85, leaves: 3 }], seed: 43 }), [1150, 360, 760]),
  // The rail from further off, for the foot of the page.
  console: () => frame(rail({ cam: { ox: 200, oy: 860, s: 62 }, blocks: 11, focus: 6, lanes: [{ y: 0, lit: 0.8 }], seed: 57 }), [900, 420, 900])
};

const cache = new Map<ArtName, string>();

/** One of the pictures as SVG text. */
export const art = (name: ArtName): string => {
  const have = cache.get(name);
  if (have !== undefined) return have;
  const made = draw[name]();
  cache.set(name, made);
  return made;
};

/** The same picture as a data address an image element can show. */
export const artAddress = (name: ArtName): string =>
  `data:image/svg+xml,${art(name).replace(/"/g, "'").replace(/%/g, "%25").replace(/#/g, "%23").replace(/</g, "%3C").replace(/>/g, "%3E")}`;
