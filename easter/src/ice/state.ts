// Which hexagons are ice. The ice is the result of a short history of operations. A grow freezes, in the film's
// advance order, every point the ice reaches by its threshold (film seconds); a melt frees, in the film's retreat order,
// every point the ice has left by its threshold. The newest operation that touches a point decides it. A point beyond
// the film's final edge never gets ice. Once freed, a point goes under a meltwater lake when a melt passes its wet time.

/** Real seconds of one animation step: a hexagon freezes or melts in one step, merges after a few. */
export const ANIM = 0.45;
/** Samples per animation step: fine enough that a change that comes on a note starts on it. */
export const SUB = 9;
/** S[j] of an operation is its threshold j / SUB animation steps ago, over six steps. */
export const HISTORY = 6 * SUB + 1;
/** Seconds between samples. */
export const DT = ANIM / SUB;
/** Age of a change that happened longer ago than the history reaches. */
export const OLD = 99;

export type OpKind = "grow" | "melt";

export interface Op {
  kind: OpKind;
  S: Float64Array;
  /** The threshold the operation started from. */
  start: number;
}

export function newOp(kind: OpKind, s: number): Op {
  return { kind, S: new Float64Array(HISTORY).fill(s), start: s };
}

/** Animation steps since the threshold passed key; -1 if it has not. A threshold only grows, so S falls with j. */
export function age(op: Op, key: number): number {
  const S = op.S;
  if (key > S[0]) return -1;
  if (key <= S[HISTORY - 1]) return OLD;
  let lo = 0;
  let hi = HISTORY - 2;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (key > S[mid + 1]) hi = mid;
    else lo = mid + 1;
  }
  return (lo + (S[lo] - key) / (S[lo] - S[lo + 1])) / SUB;
}

export interface PointState {
  ice: boolean;
  /** Freed by a melt while it was ice: a lake can lie there. */
  melted: boolean;
  /** Animation steps since the point last changed. */
  age: number;
  /** Animation steps since a lake came over the point; -1 while there is none. */
  lakeAge: number;
}

export function pointState(ops: readonly Op[], n: number, a: number, d: number, w: number, final: number, out: PointState) {
  out.ice = false;
  out.melted = false;
  out.age = OLD;
  out.lakeAge = -1;
  if (final <= 0) return out;
  for (let i = n - 1; i >= 0; i--) {
    const op = ops[i];
    const ag = age(op, op.kind === "grow" ? a : d);
    if (ag < 0) continue;
    pointState(ops, i, a, d, w, final, out);
    if (op.kind === "grow") {
      if (!out.ice) {
        out.ice = true;
        out.melted = false;
        out.age = ag;
        out.lakeAge = -1;
      }
    } else if (out.ice) {
      out.ice = false;
      out.melted = true;
      out.age = ag;
      out.lakeAge = age(op, w);
    } else if (out.melted && out.lakeAge < 0) {
      out.lakeAge = age(op, w);
    }
    return out;
  }
  return out;
}

export const FREE = 0;
export const ICE = 1;
export const MIXED = 2;
/** Every point was ice and a melt freed it. */
export const MELTED = 3;

export interface CellState {
  kind: number;
  /** Animation steps since the last change in the cell. */
  age: number;
  /** MELTED: animation steps since the lake came over all of the cell (wHi); -1 while it has not. */
  lakeAge: number;
  /** MELTED: animation steps since the lake came to the cell's first point (wLo); -1 while it has not. */
  lakeStart: number;
}

/**
 * The state of every point whose keys lie within the bounds. iceSign: 1 all inside the final edge, -1 all beyond it,
 * 0 both. MIXED when the points differ, or when the bounds cannot tell.
 */
export function cellState(
  ops: readonly Op[],
  n: number,
  aLo: number,
  aHi: number,
  dLo: number,
  dHi: number,
  wLo: number,
  wHi: number,
  iceSign: number,
  out: CellState,
): CellState {
  out.kind = FREE;
  out.age = OLD;
  out.lakeAge = -1;
  out.lakeStart = -1;
  if (iceSign < 0) return out;
  for (let i = n - 1; i >= 0; i--) {
    const op = ops[i];
    const grow = op.kind === "grow";
    const lo = grow ? aLo : dLo;
    const hi = grow ? aHi : dHi;
    if (lo > op.S[0]) continue;
    if (hi > op.S[0]) {
      out.kind = MIXED;
      return out;
    }
    const ag = age(op, hi);
    cellState(ops, i, aLo, aHi, dLo, dHi, wLo, wHi, iceSign, out);
    if (grow) {
      if (iceSign === 0) out.kind = MIXED;
      else if (out.kind !== ICE) {
        out.kind = ICE;
        out.age = ag;
      }
      out.lakeAge = out.lakeStart = -1;
    } else if (out.kind === ICE) {
      out.kind = MELTED;
      out.age = ag;
      out.lakeAge = age(op, wHi);
      out.lakeStart = age(op, wLo);
    } else if (out.kind === MELTED) {
      if (out.lakeAge < 0) out.lakeAge = age(op, wHi);
      if (out.lakeStart < 0) out.lakeStart = age(op, wLo);
    }
    return out;
  }
  return out;
}

/** Drop operations a newer one of the same kind covered so long ago that they no longer decide anything visible. */
export function prune(ops: Op[]) {
  for (let i = ops.length - 2; i >= 0; i--) {
    for (let j = i + 1; j < ops.length; j++) {
      if (ops[j].kind === ops[i].kind && ops[j].S[HISTORY - 1] >= ops[i].S[0]) {
        ops.splice(i, 1);
        break;
      }
    }
  }
}
