import { PULSE, Step, SWELL } from "./fields";

// The default run, in seconds into the music clip (6:24 of the Hebrides recording is 0). Big moves change pace only
// where the music turns: the build at 6:44 (19.81), the climax at 7:00.8 (36.77), the drop to the quiet theme at
// 7:33.3 (69.33). Times of the film are its own seconds (the ice field's arrival and departure times).

export const CLIP_LENGTH = 146;
/** The ice stands at 7:31. */
export const TAU_FULL = 67;
export const TAU_RETREAT = 69.33;
export const TAU_CARD = 128.5;
export const FILM_FULL = 222.2;
/** The ice has left the grid (284.9) and the meltwater lakes are full (292.0). */
export const FILM_LAKES = 292.1;

/** Monotone cubic through keys (Fritsch-Carlson); flat beyond the ends. */
export function monotone(keys: ReadonlyArray<readonly [number, number]>): (t: number) => number {
  const n = keys.length;
  const xs = keys.map((k) => k[0]);
  const ys = keys.map((k) => k[1]);
  const delta = xs.slice(0, -1).map((x, i) => (ys[i + 1] - ys[i]) / (xs[i + 1] - x));
  const m = xs.map((_, i) => (i === 0 ? delta[0] : i === n - 1 ? delta[n - 2] : (delta[i - 1] + delta[i]) / 2));
  for (let i = 0; i < n - 1; i++) {
    if (delta[i] === 0) {
      m[i] = m[i + 1] = 0;
      continue;
    }
    const a = m[i] / delta[i];
    const b = m[i + 1] / delta[i];
    const h = a * a + b * b;
    if (h > 9) {
      const t = 3 / Math.sqrt(h);
      m[i] = t * a * delta[i];
      m[i + 1] = t * b * delta[i];
    }
  }
  return (t: number) => {
    if (t <= xs[0]) return ys[0];
    if (t >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (t > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i];
    const u = (t - xs[i]) / h;
    const u2 = u * u;
    const u3 = u2 * u;
    return (
      (2 * u3 - 3 * u2 + 1) * ys[i] +
      (u3 - 2 * u2 + u) * h * m[i] +
      (-2 * u3 + 3 * u2) * ys[i + 1] +
      (u3 - u2) * h * m[i + 1]
    );
  };
}

/** One even pace from a to b, eased in and out over `ease` seconds at both ends. */
export function steady(t0: number, y0: number, t1: number, y1: number, ease: number): (t: number) => number {
  const v = (y1 - y0) / (t1 - t0 - ease);
  return (t: number) => {
    if (t <= t0) return y0;
    if (t >= t1) return y1;
    const u = t - t0;
    if (u < ease) return y0 + (v * u * u) / (2 * ease);
    const left = t1 - t;
    if (left < ease) return y1 - (v * left * left) / (2 * ease);
    return y0 + v * (u - ease / 2);
  };
}

// The ice rolls in over the grid's northern edge on the quiet notes, sweeps south on the build, reaches Amsterdam and
// Zwolle on the climax, pushes its tongues down to Veenendaal and Elst on the loud stretch and stands at 7:31 (67).
// The film's last seconds of advance are the Achterhoek and the Lower Rhine.
export const ADVANCE_START = 106;
const ADVANCE_KEYS: ReadonlyArray<readonly [number, number]> = [
  [0, ADVANCE_START],
  [19.81, 124],
  [36.77, 146],
  [60.5, 190],
  [TAU_FULL, FILM_FULL],
];
const smoothAdvance = monotone(ADVANCE_KEYS);

// It draws back over the quiet theme at one even pace, in the film's own order, and the meltwater lakes fill behind it
// from their deepest hollows, the big western lake last: the ice is gone by 8:19 and the lakes are full by 8:32.
export const RETREAT_START = 256.4;
const smoothRetreat = steady(TAU_RETREAT, RETREAT_START, TAU_CARD, FILM_LAKES, 5);

/** How much a pulse note and a whole swell weigh in the flow, against an accent of weight 1. */
const PULSE_SHARE = 0.3;
const SWELL_SHARE = 1;
/** Seconds over which the notes are spread into a flow, and over which the flow is averaged. */
const FLOW = 0.8;
const AVERAGE = 5;
/** Share of the pace that stays even, whatever the notes do. */
const CALM = 0.4;
/** Seconds over which the loudness is spread for the light on the ice. */
const GLOW = 0.5;
/** Samples per second of the loudness. */
const RATE = 100;

/**
 * The run's two thresholds over clip time. The ice keeps to its smooth course through the turns of the music, and
 * within it flows a little faster where the notes a listener feels come thick and strong (tools/ice/marks.json),
 * slower where they thin out. It never moves on a single note.
 */
export class Run {
  readonly advance: (tau: number) => number;
  readonly retreat: (tau: number) => number;
  /** How loud the music is around clip time tau, about 0.35 to 1.2: the light on the ice follows it. */
  readonly glow: (tau: number) => number;

  constructor(steps: readonly Step[], loud: Float32Array) {
    const d = new Float64Array(loud.length);
    for (const s of steps) {
      const k0 = Math.min(Math.round(s.t * RATE), d.length - 1);
      if (s.tier === SWELL) {
        const k1 = Math.min(Math.max(Math.round(s.until * RATE), k0 + 1), d.length);
        for (let k = k0; k < k1; k++) d[k] += SWELL_SHARE / (k1 - k0);
      } else d[k0] += s.tier === PULSE ? PULSE_SHARE : s.weight;
    }
    const near = blur(d, FLOW * RATE);
    const wide = blur(d, AVERAGE * RATE);
    const floor = (0.1 * d.reduce((a, b) => a + b, 0)) / d.length;
    const pace = near.map((v, k) => CALM + ((1 - CALM) * (v + floor)) / (wide[k] + floor));
    this.advance = along(smoothAdvance, 0, TAU_FULL, pace);
    this.retreat = along(smoothRetreat, TAU_RETREAT, TAU_CARD, pace);
    const level = blur(Float64Array.from(loud), GLOW * RATE);
    const sorted = Float64Array.from(level).sort();
    const q90 = sorted[Math.floor(0.9 * (sorted.length - 1))];
    this.glow = (tau: number) => {
      const k = Math.min(Math.max(Math.round(tau * RATE), 0), level.length - 1);
      return Math.min(Math.max(level[k] / q90, 0.35), 1.2);
    };
  }
}

/** a, blurred about like a gaussian of sigma samples: three passes of a running mean. */
function blur(a: Float64Array, sigma: number): Float64Array {
  const half = Math.max(1, Math.round(Math.sqrt(sigma * sigma + 1 / 4) - 1 / 2));
  let src = a;
  for (let pass = 0; pass < 3; pass++) {
    const out = new Float64Array(src.length);
    let sum = 0;
    for (let k = -half; k <= half; k++) sum += src[Math.min(Math.max(k, 0), src.length - 1)];
    for (let k = 0; k < src.length; k++) {
      out[k] = sum / (2 * half + 1);
      sum += src[Math.min(k + half + 1, src.length - 1)] - src[Math.max(k - half, 0)];
    }
    src = out;
  }
  return src;
}

/** f from first to last, with its time running at pace: it starts and ends where f does. */
function along(f: (t: number) => number, first: number, last: number, pace: Float64Array): (tau: number) => number {
  const k0 = Math.round(first * RATE);
  const n = Math.round(last * RATE) - k0;
  const sum = new Float64Array(n + 1);
  for (let k = 0; k < n; k++) sum[k + 1] = sum[k] + pace[Math.min(k0 + k, pace.length - 1)];
  return (tau: number) => {
    if (tau <= first || tau >= last) return f(tau);
    const x = (tau - first) * RATE;
    const k = Math.min(Math.floor(x), n - 1);
    const at = sum[k] + (sum[k + 1] - sum[k]) * (x - k);
    return f(first + ((last - first) * at) / sum[n]);
  };
}

export function rate(f: (t: number) => number, t: number): number {
  return Math.max((f(t + 0.05) - f(t - 0.05)) / 0.1, 0);
}

// Camera: shots of a centre in map metres and the height of ground in view in km, each held from one time to the
// next, with slow moves between them. It follows the front into the Gelderse Vallei (Amersfoort near 0:45, Veenendaal
// near 0:55) and holds on the Rhine near Arnhem, where the Vallei tongue and the front from the east meet and the ice
// stands. During the retreat it rises over the meltwater lakes and ends on the whole country, left of the panel.
const SHOTS: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [0, 30.5, 175000, 540000, 205],
  [35.5, 47.5, 158000, 480000, 70],
  [51.0, 56.0, 166000, 453000, 24],
  [59.0, 68.5, 179000, 444500, 18],
  [71.5, 76.5, 182000, 452000, 30],
  [79.8, 86.5, 183000, 461000, 55],
  [89.5, 113.0, 184000, 470000, 95],
  [115.3, 116.7, 168000, 485000, 200],
  [119.0, CLIP_LENGTH, 238000, 466000, 380],
];
const CAM = SHOTS.flatMap(([t0, t1, x, y, km]) => [
  [t0, x, y, km],
  [t1, x, y, km],
]);
const camX = monotone(CAM.map((k) => [k[0], k[1]] as const));
const camY = monotone(CAM.map((k) => [k[0], k[2]] as const));
const camH = monotone(CAM.map((k) => [k[0], Math.log(k[3])] as const));
export function camera(tau: number): [number, number, number] {
  return [camX(tau), camY(tau), Math.exp(camH(tau)) * 1000];
}

/** Average pace of the default run in film seconds per second, for the Advance and Recede buttons. */
export const ADVANCE_RATE = (FILM_FULL - ADVANCE_START) / TAU_FULL;
export const RETREAT_RATE = (FILM_LAKES - RETREAT_START) / (TAU_CARD - TAU_RETREAT);
