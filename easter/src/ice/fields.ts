import { centreX, centreY, DIRS, MAX_LEVEL, MIN_X, MIN_Y, radius, SQRT3 } from "./lattice";

// The film's Saalian ice on the AERIUS grid (built by tools/ice/build_fields.py). Samples sit on one level's cell
// centres; values between them are linear over the triangles between three neighbouring centres.

export interface IceFields {
  level: number;
  rows: number;
  cols: number;
  tStop: number;
  tBreak: number;
  tClear: number;
  tFull: number;
  final: Float32Array;
  arrive: Float32Array;
  depart: Float32Array;
  lake: Float32Array;
  wet: Float32Array;
  steps: Step[];
  /** Loudness of the clip every 10 ms, 0 to 1. */
  loud: Float32Array;
  peaks: number[];
}

export const ACCENT = 0;
export const PULSE = 1;
export const SWELL = 2;

/** A note the run flows with, as heard: its attack (s), its tier (ACCENT, PULSE or SWELL), when a swell is fullest (s),
 * and how hard an accent is (about 0.7 to 1.3). */
export interface Step {
  t: number;
  tier: number;
  until: number;
  weight: number;
}

export interface Values {
  final: number;
  arrive: number;
  depart: number;
  lake: number;
  wet: number;
}

const OUTSIDE: Values = { final: -20, arrive: 999, depart: 999, lake: -50, wet: 999 };

export async function decodeFields(gz: Uint8Array): Promise<IceFields> {
  const stream = new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip"));
  const buf = await new Response(stream).arrayBuffer();
  const view = new DataView(buf);
  const magic = String.fromCharCode(...new Uint8Array(buf, 0, 4));
  if (magic !== "ICE3") throw new Error(`Unknown ice field format ${magic}`);
  const level = view.getUint16(4, true);
  const rows = view.getUint16(6, true);
  const cols = view.getUint16(8, true);
  const tStop = view.getFloat32(10, true);
  const tBreak = view.getFloat32(14, true);
  const tClear = view.getFloat32(18, true);
  const tFull = view.getFloat32(22, true);
  const jsonLength = view.getUint32(26, true);
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 30, jsonLength)));
  let at = 30 + jsonLength;
  const plane = (scale: number, offset: number) => {
    const out = new Float32Array(rows * cols);
    for (let row = 0; row < rows; row++) {
      let v = 0;
      for (let col = 0; col < cols; col++) {
        v = ((v + view.getInt16(at, true)) << 16) >> 16;
        at += 2;
        out[row * cols + col] = v / scale + offset;
      }
    }
    return out;
  };
  const final = plane(100, 0);
  const arrive = plane(100, 100);
  const depart = plane(100, 250);
  const lake = plane(10, 0);
  const wet = plane(100, 250);
  return {
    level,
    rows,
    cols,
    tStop,
    tBreak,
    tClear,
    tFull,
    final,
    arrive,
    depart,
    lake,
    wet,
    steps: meta.steps.map(([t, tier, until, weight]: number[]) => ({ t, tier, until, weight })),
    loud: Float32Array.from(meta.loud as number[], (v) => v / 255),
    peaks: meta.peaks,
  };
}

/** Index of a sample cell, or -1 outside the grid. */
export function sampleIndex(f: IceFields, q: number, r: number): number {
  const row = 2 * r + q;
  if (row < 0 || row >= f.rows) return -1;
  const col = (q - (row & 1)) / 2;
  if (col < 0 || col >= f.cols) return -1;
  return row * f.cols + col;
}

function sampleInto(f: IceFields, q: number, r: number, w: number, out: Values) {
  const i = sampleIndex(f, q, r);
  if (i < 0) {
    out.final += w * OUTSIDE.final;
    out.arrive += w * OUTSIDE.arrive;
    out.depart += w * OUTSIDE.depart;
    out.lake += w * OUTSIDE.lake;
    out.wet += w * OUTSIDE.wet;
    return;
  }
  out.final += w * f.final[i];
  out.arrive += w * f.arrive[i];
  out.depart += w * f.depart[i];
  out.lake += w * f.lake[i];
  out.wet += w * f.wet[i];
}

/** The values at a cell centre. From the sample level up, centres are samples. */
export function valuesAtCell(f: IceFields, level: number, q: number, r: number, out: Values): Values {
  if (level < f.level) return valuesAt(f, centreX(level, q), centreY(level, q, r), out);
  const k = 1 << (level - f.level);
  const i = sampleIndex(f, q * k, r * k);
  const src = i < 0 ? null : f;
  out.final = src ? f.final[i] : OUTSIDE.final;
  out.arrive = src ? f.arrive[i] : OUTSIDE.arrive;
  out.depart = src ? f.depart[i] : OUTSIDE.depart;
  out.lake = src ? f.lake[i] : OUTSIDE.lake;
  out.wet = src ? f.wet[i] : OUTSIDE.wet;
  return out;
}

/** The fields at a map point. */
export function valuesAt(f: IceFields, x: number, y: number, out: Values): Values {
  const rad = radius(f.level);
  const qf = (x - MIN_X) / (1.5 * rad);
  const rf = (y - MIN_Y) / (SQRT3 * rad) - qf / 2;
  const q0 = Math.floor(qf);
  const r0 = Math.floor(rf);
  const fq = qf - q0;
  const fr = rf - r0;
  out.final = out.arrive = out.depart = out.lake = out.wet = 0;
  if (fq + fr <= 1) {
    sampleInto(f, q0, r0, 1 - fq - fr, out);
    sampleInto(f, q0 + 1, r0, fq, out);
    sampleInto(f, q0, r0 + 1, fr, out);
  } else {
    sampleInto(f, q0 + 1, r0 + 1, fq + fr - 1, out);
    sampleInto(f, q0, r0 + 1, 1 - fq, out);
    sampleInto(f, q0 + 1, r0, 1 - fr, out);
  }
  return out;
}

// Bounds of what the fields can be anywhere inside a cell, per level from the sample level up. A sample level cell's
// own hexagon lies inside the six triangles around its centre, so its bounds are its own sample and its six
// neighbours. A cell one level up holds its centre child and halves of six more, so its bounds join those seven.
// A cell below the sample level lies within the bounds of the sample cell that holds its centre.

export const BELOW = -1;
export const MIXED = 0;
export const ABOVE = 1;

export class LevelBounds {
  readonly level: number;
  readonly rows: number;
  readonly cols: number;
  readonly aLo: Float32Array;
  readonly aHi: Float32Array;
  readonly dLo: Float32Array;
  readonly dHi: Float32Array;
  readonly wLo: Float32Array;
  readonly wHi: Float32Array;
  readonly ice: Int8Array;
  readonly lake: Int8Array;

  constructor(level: number, rows: number, cols: number) {
    this.level = level;
    this.rows = rows;
    this.cols = cols;
    const n = rows * cols;
    this.aLo = new Float32Array(n).fill(999);
    this.aHi = new Float32Array(n).fill(999);
    this.dLo = new Float32Array(n).fill(999);
    this.dHi = new Float32Array(n).fill(999);
    this.wLo = new Float32Array(n).fill(999);
    this.wHi = new Float32Array(n).fill(999);
    this.ice = new Int8Array(n).fill(BELOW);
    this.lake = new Int8Array(n).fill(BELOW);
  }

  index(q: number, r: number): number {
    const row = 2 * r + q;
    if (row < 0 || row >= this.rows) return -1;
    const col = (q - (row & 1)) / 2;
    if (col < 0 || col >= this.cols) return -1;
    return row * this.cols + col;
  }
}

function joinSign(a: number, b: number): number {
  return a === b ? a : MIXED;
}

function signOf(v: number): number {
  return v > 0 ? ABOVE : BELOW;
}

export function buildBounds(f: IceFields): LevelBounds[] {
  const levels: LevelBounds[] = [];
  const base = new LevelBounds(f.level, f.rows, f.cols);
  for (let row = 0; row < f.rows; row++) {
    for (let col = 0; col < f.cols; col++) {
      const q = 2 * col + (row & 1);
      const r = (row - q) / 2;
      const i = row * f.cols + col;
      let aLo = Infinity;
      let aHi = -Infinity;
      let dLo = Infinity;
      let dHi = -Infinity;
      let wLo = Infinity;
      let wHi = -Infinity;
      let ice = signOf(f.final[i]);
      let lake = signOf(f.lake[i]);
      for (let k = -1; k < 6; k++) {
        const j = k < 0 ? i : sampleIndex(f, q + DIRS[k][0], r + DIRS[k][1]);
        const a = j < 0 ? OUTSIDE.arrive : f.arrive[j];
        const d = j < 0 ? OUTSIDE.depart : f.depart[j];
        aLo = Math.min(aLo, a);
        aHi = Math.max(aHi, a);
        dLo = Math.min(dLo, d);
        dHi = Math.max(dHi, d);
        const w = j < 0 ? OUTSIDE.wet : f.wet[j];
        wLo = Math.min(wLo, w);
        wHi = Math.max(wHi, w);
        ice = joinSign(ice, signOf(j < 0 ? OUTSIDE.final : f.final[j]));
        lake = joinSign(lake, signOf(j < 0 ? OUTSIDE.lake : f.lake[j]));
      }
      base.aLo[i] = aLo;
      base.aHi[i] = aHi;
      base.dLo[i] = dLo;
      base.dHi[i] = dHi;
      base.wLo[i] = wLo;
      base.wHi[i] = wHi;
      base.ice[i] = ice;
      base.lake[i] = lake;
    }
  }
  levels[f.level] = base;
  for (let level = f.level + 1; level <= MAX_LEVEL; level++) {
    const below = levels[level - 1];
    const rows = Math.ceil(below.rows / 2) + 2;
    const cols = Math.ceil(below.cols / 2) + 2;
    const b = new LevelBounds(level, rows, cols);
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const q = 2 * col + (row & 1);
        const r = (row - q) / 2;
        const i = row * cols + col;
        let aLo = Infinity;
        let aHi = -Infinity;
        let dLo = Infinity;
        let dHi = -Infinity;
        let wLo = Infinity;
        let wHi = -Infinity;
        let ice = Number.NaN;
        let lake = Number.NaN;
        for (let k = -1; k < 6; k++) {
          const cq = 2 * q + (k < 0 ? 0 : DIRS[k][0]);
          const cr = 2 * r + (k < 0 ? 0 : DIRS[k][1]);
          const j = below.index(cq, cr);
          const ja = j < 0 ? -1 : j;
          aLo = Math.min(aLo, ja < 0 ? OUTSIDE.arrive : below.aLo[ja]);
          aHi = Math.max(aHi, ja < 0 ? OUTSIDE.arrive : below.aHi[ja]);
          dLo = Math.min(dLo, ja < 0 ? OUTSIDE.depart : below.dLo[ja]);
          dHi = Math.max(dHi, ja < 0 ? OUTSIDE.depart : below.dHi[ja]);
          wLo = Math.min(wLo, ja < 0 ? OUTSIDE.wet : below.wLo[ja]);
          wHi = Math.max(wHi, ja < 0 ? OUTSIDE.wet : below.wHi[ja]);
          const si = ja < 0 ? BELOW : below.ice[ja];
          const sl = ja < 0 ? BELOW : below.lake[ja];
          ice = Number.isNaN(ice) ? si : joinSign(ice, si);
          lake = Number.isNaN(lake) ? sl : joinSign(lake, sl);
        }
        b.aLo[i] = aLo;
        b.aHi[i] = aHi;
        b.dLo[i] = dLo;
        b.dHi[i] = dHi;
        b.wLo[i] = wLo;
        b.wHi[i] = wHi;
        b.ice[i] = ice;
        b.lake[i] = lake;
      }
    }
    levels[level] = b;
  }
  return levels;
}

/** Map coordinates of a cell's centre. */
export function centre(level: number, q: number, r: number): [number, number] {
  return [centreX(level, q), centreY(level, q, r)];
}
