import { BELOW, ABOVE, IceFields, LevelBounds, valuesAt, valuesAtCell, Values } from "./fields";
import { centreX, centreY, DIRS, MAX_LEVEL, MIN_X, MIN_Y, radius } from "./lattice";
import { CellState, cellState, FREE, ICE, MELTED, Op, pointState, PointState } from "./state";
import { EDGES, Frame, IceGL, SHADES, STAR_STRIDE, STRIDE } from "./gl";

// Draws the ice as AERIUS hexagons. A cell is drawn whole at the highest level where all of it is ice and has been for
// a while; elsewhere it splits into its seven children, down to level 1 at every edge. Coarse cells overlap their
// finer neighbours a little, never leave gaps.

/** Animation steps a cell of each level waits after its last change before it joins into one hexagon. */
const MERGE = [0, 0, 1.6, 2.6, 3.6, 4.6];
/** Film seconds per level that a cell splits ahead of an oncoming melt. */
const SPLIT = 0.45;
/** Animation steps a lake hexagon takes to fill once the water comes. */
const LAKE_FILL = 0.9;
/** Seconds a glint lasts, and the share of hexagons that glint at a time when the music is loud. */
const GLINT_LIFE = 0.6;
const GLINT_SHARE = 0.012;
/** Animation steps that ice counts as young, for the stars of the advance. */
const YOUNG = 4;
/** Outline strength by a hexagon's radius in CSS pixels: faint where small hexagons would make a dense mesh. */
const OUTLINE_SMALL = [2.5, 0.3];
const OUTLINE_LARGE = [20, 0.85];
/** Lake opacity in close and in wide views (km of ground in view). */
const LAKE_CLOSE = [40, 0.75];
const LAKE_WIDE = [250, 0.82];
/** Smallest radius in CSS pixels a level is drawn at. */
const MIN_PX = 1.6;

const K_ICE = 0;
const K_FREEZE = 1;
const K_MELT = 2;
const K_LAKE = 3;

/** Hash of a cell to [0, 1). */
function hash(level: number, q: number, r: number): number {
  let h = Math.imul(q, 374761393) ^ Math.imul(r, 668265263) ^ Math.imul(level, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function hash2(a: number, b: number): number {
  return hash(7, a, b);
}

export interface Scene {
  ops: Op[];
  /** Seconds, for effects that only need to move. */
  now: number;
  /** Seconds of the clip, or of the effect clock without music. */
  beat: number;
  /** Times on the beat clock and strengths of the stars on the ice. */
  twinkles: ReadonlyArray<readonly [number, number]>;
  /** How brightly the ice shines with the music, about 0.35 to 1.2. */
  glow: number;
  /** Until this time on the beat clock the ice advances and stars keep to young ice, near the front. */
  frontUntil: number;
  /** Times on the beat clock that a light sweeps over the ice. */
  sweeps: readonly number[];
  wash: number;
}

/** Cells reached this frame: an open-addressing hash set of level, row and column. */
class Seen {
  private keys = new Int32Array(1 << 15).fill(-1);
  private n = 0;

  static key(level: number, q: number, r: number): number {
    const row = 2 * r + q;
    return (level << 26) + row * 8192 + ((q - (row & 1)) >> 1);
  }

  clear() {
    if (this.n > 0) this.keys.fill(-1);
    this.n = 0;
  }

  /** False if the key was there already. */
  add(key: number): boolean {
    if (2 * this.n >= this.keys.length) this.grow();
    const keys = this.keys;
    const mask = keys.length - 1;
    const h = Math.imul(key, -1640531535);
    let i = (h ^ (h >>> 15)) & mask;
    for (;;) {
      const k = keys[i];
      if (k === key) return false;
      if (k === -1) {
        keys[i] = key;
        this.n++;
        return true;
      }
      i = (i + 1) & mask;
    }
  }

  private grow() {
    const old = this.keys;
    this.keys = new Int32Array(old.length * 2).fill(-1);
    this.n = 0;
    for (let i = 0; i < old.length; i++) if (old[i] !== -1) this.add(old[i]);
  }
}

class Records {
  n = 0;
  level = new Int8Array(4096);
  q = new Int32Array(4096);
  r = new Int32Array(4096);
  kind = new Int8Array(4096);
  p = new Float32Array(4096);
  depth = new Float32Array(4096);

  push(level: number, q: number, r: number, kind: number, p: number, depth: number) {
    if (this.n === this.level.length) this.grow();
    const i = this.n++;
    this.level[i] = level;
    this.q[i] = q;
    this.r[i] = r;
    this.kind[i] = kind;
    this.p[i] = p;
    this.depth[i] = depth;
  }

  private grow() {
    const size = this.level.length * 2;
    const copy = <T extends Int8Array | Int32Array | Float32Array>(a: T, make: (n: number) => T): T => {
      const b = make(size);
      b.set(a);
      return b;
    };
    this.level = copy(this.level, (n) => new Int8Array(n));
    this.q = copy(this.q, (n) => new Int32Array(n));
    this.r = copy(this.r, (n) => new Int32Array(n));
    this.kind = copy(this.kind, (n) => new Int8Array(n));
    this.p = copy(this.p, (n) => new Float32Array(n));
    this.depth = copy(this.depth, (n) => new Float32Array(n));
  }
}

export class IceRenderer {
  readonly element: HTMLCanvasElement;
  private readonly fields: IceFields;
  private readonly bounds: LevelBounds[];
  private readonly gl = new IceGL();
  private readonly frame: Frame = {
    width: 0,
    height: 0,
    rotation: 0,
    unit: 1,
    ice: new Float32Array(4096 * STRIDE),
    iceCount: 0,
    lakes: new Float32Array(1024 * STRIDE),
    lakeCount: 0,
    stars: new Float32Array(64 * STAR_STRIDE),
    starCount: 0,
    wash: 0,
    lakeAlpha: 1,
    sweeps: [],
  };
  private readonly records = new Records();
  private readonly seen = new Seen();
  private readonly v: Values = { final: 0, arrive: 0, depart: 0, lake: 0, wet: 0 };
  private readonly ps: PointState = { ice: false, melted: false, age: 0, lakeAge: -1 };
  private readonly cs: CellState = { kind: 0, age: 0, lakeAge: -1, lakeStart: -1 };
  private ops: Op[] = [];
  private n = 0;
  private minLevel = 1;
  private xmin = 0;
  private xmax = 0;
  private ymin = 0;
  private ymax = 0;
  private rotation = 0;
  private ratio = 1;
  private km = 1;
  private melt: Op | null = null;
  private meltRamp = 0;
  /** Hexagons drawn and milliseconds spent in the last frame. */
  drawn = 0;
  ms = 0;

  constructor(fields: IceFields, bounds: LevelBounds[]) {
    this.fields = fields;
    this.bounds = bounds;
    this.element = this.gl.canvas;
    this.element.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none";
  }

  /** The state of the ice at a map point. */
  stateAt(ops: Op[], x: number, y: number, out: PointState): PointState {
    const v = valuesAt(this.fields, x, y, this.v);
    return pointState(ops, ops.length, v.arrive, v.depart, v.wet, v.final, out);
  }

  render(frameState: any, scene: Scene): HTMLCanvasElement {
    const ratio: number = frameState.pixelRatio;
    const [cssW, cssH] = frameState.size;
    const W = Math.round(cssW * ratio);
    const H = Math.round(cssH * ratio);
    const res: number = frameState.viewState.resolution;
    const [cx, cy] = frameState.viewState.center;
    const scale = ratio / res;
    this.ratio = ratio;
    this.km = (res * cssH) / 1000;
    this.rotation = frameState.viewState.rotation;
    [this.xmin, this.ymin, this.xmax, this.ymax] = frameState.extent;
    this.minLevel = MAX_LEVEL;
    for (let k = 1; k <= MAX_LEVEL; k++) {
      if ((radius(k) * scale) / ratio >= MIN_PX) {
        this.minLevel = k;
        break;
      }
    }
    this.ops = scene.ops;
    this.n = scene.ops.length;
    const newest = this.ops[this.n - 1];
    this.melt = newest && newest.kind === "melt" ? newest : null;
    this.meltRamp = this.melt ? Math.min(1, (this.melt.S[0] - this.melt.start) / (SPLIT * 4)) : 0;

    const t0 = performance.now();
    this.collect();
    this.draw(scene, W, H, cx, cy, scale);
    this.ms = performance.now() - t0;
    return this.element;
  }

  private collect() {
    this.records.n = 0;
    this.seen.clear();
    const top = MAX_LEVEL;
    const rad = radius(top);
    const halfH = (rad * Math.sqrt(3)) / 2;
    const row0 = Math.floor((this.ymin - MIN_Y) / halfH) - 2;
    const row1 = Math.ceil((this.ymax - MIN_Y) / halfH) + 2;
    const col0 = Math.floor((this.xmin - MIN_X) / (3 * rad)) - 1;
    const col1 = Math.ceil((this.xmax - MIN_X) / (3 * rad)) + 1;
    for (let row = Math.max(row0, 0); row <= row1; row++) {
      for (let col = Math.max(col0, 0); col <= col1; col++) {
        const q = 2 * col + (row & 1);
        this.visit(top, q, (row - q) / 2);
      }
    }
  }

  private inView(level: number, q: number, r: number): boolean {
    const rad = radius(level);
    const x = centreX(level, q);
    const y = centreY(level, q, r);
    return x + rad >= this.xmin && x - rad <= this.xmax && y + rad >= this.ymin && y - rad <= this.ymax;
  }

  private splitting(level: number, dLo: number): boolean {
    return this.melt !== null && dLo - this.melt.S[0] < SPLIT * (level - 1) * this.meltRamp;
  }

  private visit(level: number, q: number, r: number) {
    if (!this.inView(level, q, r)) return;
    if (level >= this.fields.level) {
      const b = this.bounds[level];
      const i = b.index(q, r);
      if (i < 0) return;
      const cs = cellState(this.ops, this.n, b.aLo[i], b.aHi[i], b.dLo[i], b.dHi[i], b.wLo[i], b.wHi[i], b.ice[i], this.cs);
      if (cs.kind === FREE) return;
      if (cs.kind === ICE && cs.age >= MERGE[level] && !this.splitting(level, b.dLo[i])) {
        this.pushWhole(level, q, r, K_ICE, cs.age);
        return;
      }
      if (cs.kind === MELTED && cs.age >= 1) {
        if (b.lake[i] === BELOW || cs.lakeStart < 0) return;
        if (b.lake[i] === ABOVE && cs.lakeAge >= LAKE_FILL + MERGE[level]) {
          this.records.push(level, q, r, K_LAKE, 1, 0);
          return;
        }
      }
      this.descend(level, q, r);
      return;
    }
    if (level === 2 && this.minLevel === 1) {
      this.visitTwo(q, r);
      return;
    }
    this.point(level, q, r);
  }

  private descend(level: number, q: number, r: number) {
    if (level <= this.minLevel) {
      this.point(level, q, r);
      return;
    }
    const below = level - 1;
    for (let k = -1; k < 6; k++) {
      const cq = 2 * q + (k < 0 ? 0 : DIRS[k][0]);
      const cr = 2 * r + (k < 0 ? 0 : DIRS[k][1]);
      if (k >= 0 && !this.seen.add(Seen.key(below, cq, cr))) continue;
      this.visit(below, cq, cr);
    }
  }

  private readonly kids = Array.from({ length: 7 }, () => ({ q: 0, r: 0, ice: false, melted: false, age: 0, lakeAge: -1, final: 0, lake: 0 }));

  /** A level-2 cell from its seven level-1 children: one hexagon if they all agree and have settled. */
  private visitTwo(q: number, r: number) {
    let allIce = true;
    let allLake = true;
    let minAge = Infinity;
    let minLakeAge = Infinity;
    let minD = Infinity;
    let depth = 0;
    for (let k = -1; k < 6; k++) {
      const c = this.kids[k + 1];
      c.q = 2 * q + (k < 0 ? 0 : DIRS[k][0]);
      c.r = 2 * r + (k < 0 ? 0 : DIRS[k][1]);
      const v = valuesAtCell(this.fields, 1, c.q, c.r, this.v);
      const s = pointState(this.ops, this.n, v.arrive, v.depart, v.wet, v.final, this.ps);
      c.ice = s.ice;
      c.melted = s.melted;
      c.age = s.age;
      c.lakeAge = s.lakeAge;
      c.final = v.final;
      c.lake = v.lake;
      allIce &&= s.ice;
      allLake &&= s.melted && v.lake > 0;
      minAge = Math.min(minAge, s.age);
      minLakeAge = Math.min(minLakeAge, s.lakeAge);
      minD = Math.min(minD, v.depart);
      if (k < 0) depth = v.final;
    }
    if (allIce && minAge >= MERGE[2] && !this.splitting(2, minD)) {
      this.records.push(2, q, r, K_ICE, minAge, depth);
      return;
    }
    if (allLake && minLakeAge >= LAKE_FILL + MERGE[2]) {
      this.records.push(2, q, r, K_LAKE, 1, 0);
      return;
    }
    for (let k = 0; k < 7; k++) {
      const c = this.kids[k];
      if (k > 0 && !this.seen.add(Seen.key(1, c.q, c.r))) continue;
      this.pushPoint(1, c.q, c.r, c.ice, c.melted, c.age, c.lakeAge, c.final, c.lake);
    }
  }

  private point(level: number, q: number, r: number) {
    const v = valuesAtCell(this.fields, level, q, r, this.v);
    const s = pointState(this.ops, this.n, v.arrive, v.depart, v.wet, v.final, this.ps);
    this.pushPoint(level, q, r, s.ice, s.melted, s.age, s.lakeAge, v.final, v.lake);
  }

  private pushPoint(level: number, q: number, r: number, ice: boolean, melted: boolean, age: number, lakeAge: number, final: number, lake: number) {
    if (ice) {
      if (age < 1) this.records.push(level, q, r, K_FREEZE, age, final);
      else this.records.push(level, q, r, K_ICE, age, final);
      return;
    }
    if (!melted) return;
    if (age < 1) this.records.push(level, q, r, K_MELT, age, 0);
    if (lake > 0 && lakeAge >= 0) this.records.push(level, q, r, K_LAKE, Math.min(1, lakeAge / LAKE_FILL), 0);
  }

  private pushWhole(level: number, q: number, r: number, kind: number, age: number) {
    const v = valuesAtCell(this.fields, level, q, r, this.v);
    this.records.push(level, q, r, kind, age, v.final);
  }

  private draw(scene: Scene, W: number, H: number, cx: number, cy: number, scale: number) {
    const rec = this.records;
    const f = this.frame;
    const unit = Math.max(1, W / 1600);
    const now = scene.now;
    const outline: number[] = [];
    for (let level = this.minLevel; level <= MAX_LEVEL; level++) {
      const u = Math.log((radius(level) * scale) / this.ratio / OUTLINE_SMALL[0]) / Math.log(OUTLINE_LARGE[0] / OUTLINE_SMALL[0]);
      outline[level] = OUTLINE_SMALL[1] + (OUTLINE_LARGE[1] - OUTLINE_SMALL[1]) * Math.min(Math.max(u, 0), 1);
    }
    if (f.ice.length < rec.n * STRIDE) f.ice = new Float32Array(rec.n * 2 * STRIDE);
    if (f.lakes.length < rec.n * STRIDE) f.lakes = new Float32Array(rec.n * 2 * STRIDE);
    const ice = f.ice;
    const lakes = f.lakes;
    let ni = 0;
    let nl = 0;
    const put = (out: Float32Array, j: number, x: number, y: number, R: number, T: number, kind: number, shade: number, hue: number, a: number, e: number, fl: number, gl: number) => {
      const o = j * STRIDE;
      out[o] = x;
      out[o + 1] = y;
      out[o + 2] = R;
      out[o + 3] = T;
      out[o + 4] = kind;
      out[o + 5] = shade;
      out[o + 6] = hue;
      out[o + 8] = a;
      out[o + 9] = e;
      out[o + 10] = fl;
      out[o + 11] = gl;
    };

    for (let i = 0; i < rec.n; i++) {
      const level = rec.level[i];
      const q = rec.q[i];
      const r = rec.r[i];
      const X = centreX(level, q);
      const Y = centreY(level, q, r);
      const x = (X - cx) * scale;
      const y = (cy - Y) * scale;
      const T = radius(level) * scale;
      const kind = rec.kind[i];
      const p = rec.p[i];
      if (kind === K_LAKE) {
        put(lakes, nl++, x, y, T * Math.min(1, 0.25 + 1.5 * p), T, K_LAKE, 0, 0, p < 1 ? 1 - p : 0, 0, 0, 0);
        continue;
      }
      if (kind === K_MELT) {
        put(ice, ni++, x, y, T * (1 - 0.45 * p), T, K_MELT, 0, 0, 1 - p, 0, 0, 0);
        continue;
      }
      const h = hash(level, q, r);
      const deep = Math.min(Math.max(rec.depth[i] / 60, 0), 1);
      const shade = Math.min(SHADES - 1, Math.floor(deep * 4.5 + h * 1.5));
      // Slow waves fixed to the ground: one moves the outline strength over the sheet, the other its hue.
      const wa = 0.5 + 0.5 * Math.sin(2 * Math.PI * ((X * 0.0008 + Y * 0.0006) / 28 - now / 7 + h * 0.3));
      const wb = 0.5 + 0.5 * Math.sin(2 * Math.PI * ((X * 0.0005 - Y * 0.00085) / 45 - now / 13));
      const hue = Math.min(EDGES - 1, Math.floor(wb * EDGES));
      const alpha = Math.min(1, outline[level] * (0.45 + 0.45 * wa + 0.2 * Math.min(scene.glow, 1)));
      if (kind === K_FREEZE) {
        const t = p - 1;
        put(ice, ni++, x, y, T * (0.3 + 0.7 * (1 + 2.2 * t * t * t + 1.2 * t * t)), T, K_FREEZE, shade, hue, p * p, p * alpha, 0, 0);
        continue;
      }
      const glint = T >= 3 ? this.glint(h, scene) : 0;
      put(ice, ni++, x, y, T, T, K_ICE, shade, hue, 1, alpha, 0, glint);
    }
    this.drawn = rec.n;
    const w = Math.min(Math.max(Math.log(this.km / LAKE_CLOSE[0]) / Math.log(LAKE_WIDE[0] / LAKE_CLOSE[0]), 0), 1);
    f.width = W;
    f.height = H;
    f.rotation = this.rotation;
    f.unit = unit;
    f.iceCount = ni;
    f.lakeCount = nl;
    f.wash = scene.wash;
    f.lakeAlpha = LAKE_CLOSE[1] + (LAKE_WIDE[1] - LAKE_CLOSE[1]) * w;
    f.sweeps = this.sweeps(scene, W, H);
    f.starCount = this.sparkle(scene, W, H, cx, cy, scale);
    this.gl.draw(f);
  }

  /** Each hexagon has its own turns of GLINT_LIFE and glints in a few of them, more often when the music is loud. */
  private glint(h: number, scene: Scene): number {
    const turn = scene.beat / GLINT_LIFE + h * 7;
    const id = Math.floor(h * 1048576);
    if (hash2(id, Math.floor(turn)) >= GLINT_SHARE * scene.glow) return 0;
    return Math.sin(Math.PI * (turn - Math.floor(turn)));
  }

  /** Bands of light that sweep over the ice after a swell: start, run and alpha of each gradient. */
  private sweeps(scene: Scene, W: number, H: number): number[][] {
    const DURATION = 2.4;
    const out: number[][] = [];
    for (const t0 of scene.sweeps) {
      const u = (scene.beat - t0) / DURATION;
      if (u < 0 || u > 1) continue;
      const span = W + H;
      const c = -0.25 * span + u * 1.5 * span;
      out.push([c - 0.18 * span, 0, 0.36 * span, 0.36 * span, 0.3 * Math.sin(u * Math.PI)]);
    }
    return out;
  }

  /** Stars on the ice, more and bigger when the music is loud. */
  private sparkle(scene: Scene, W: number, H: number, cx: number, cy: number, scale: number): number {
    const LIFE = 0.6;
    const onsets = scene.twinkles;
    let lo = 0;
    let hi = onsets.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (onsets[mid][0] < scene.beat - LIFE) lo = mid + 1;
      else hi = mid;
    }
    const unit = Math.max(1, W / 1600);
    const cos = Math.cos(this.rotation);
    const sin = Math.sin(this.rotation);
    let n = 0;
    for (let i = lo; i < onsets.length && onsets[i][0] <= scene.beat; i++) {
      const [t0, strength] = onsets[i];
      const u = (scene.beat - t0) / LIFE;
      const count = Math.round(1 + 2 * Math.min(strength, 1.2));
      for (let j = 0; j < count; j++) {
        // While the ice advances a star lands on young ice, near the front; it tries a few places for one.
        let sx = 0;
        let sy = 0;
        let found = false;
        for (let k = 0; k < 8 && !found; k++) {
          sx = hash2(i, 16 * j + 2 * k) * W;
          sy = hash2(i, 16 * j + 2 * k + 1) * H;
          const X = sx - W / 2;
          const Y = sy - H / 2;
          const s = this.stateAt(this.ops, cx + (cos * X + sin * Y) / scale, cy + (sin * X - cos * Y) / scale, this.ps);
          found = s.ice && (scene.beat >= scene.frontUntil || s.age < YOUNG);
        }
        if (!found) continue;
        const env = u < 0.2 ? u / 0.2 : 1 - (u - 0.2) / 0.8;
        if ((n + 1) * STAR_STRIDE > this.frame.stars.length) {
          const more = new Float32Array(this.frame.stars.length * 2);
          more.set(this.frame.stars);
          this.frame.stars = more;
        }
        const o = n++ * STAR_STRIDE;
        this.frame.stars[o] = sx;
        this.frame.stars[o + 1] = sy;
        this.frame.stars[o + 2] = (7 + 9 * Math.min(strength, 1.5)) * unit * (0.5 + 0.5 * env);
        this.frame.stars[o + 3] = env;
      }
    }
    return n;
  }

  dispose() {
    this.gl.dispose();
  }
}
