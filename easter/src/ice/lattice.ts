// The AERIUS NL hexagon grid (ReceptorGridSettings.NL): flat-top hexagons, level 1 is 1 ha, each level up is the same
// grid at twice the size, all from the grid's bounding box minimum. Cells are axial (q, r) per level.

export const MIN_X = 3604;
export const MIN_Y = 296800;
export const MAX_X = 287959;
export const MAX_Y = 629300;
export const MAX_LEVEL = 5;

const R1 = Math.sqrt(10000 / ((3 * Math.sqrt(3)) / 2));
export const SQRT3 = Math.sqrt(3);

export const DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
];

const RADII = Array.from({ length: MAX_LEVEL + 2 }, (_, level) => R1 * 2 ** (level - 1));

export function radius(level: number): number {
  return RADII[level];
}

export function centreX(level: number, q: number): number {
  return MIN_X + 1.5 * RADII[level] * q;
}

export function centreY(level: number, q: number, r: number): number {
  return MIN_Y + SQRT3 * RADII[level] * (r + q / 2);
}

/** Fractional axial coordinates of a map point on a level's grid. */
export function axial(level: number, x: number, y: number): [number, number] {
  const rad = radius(level);
  const q = (x - MIN_X) / (1.5 * rad);
  return [q, (y - MIN_Y) / (SQRT3 * rad) - q / 2];
}

/** The cell of a level that holds a map point. */
export function cellAt(level: number, x: number, y: number): [number, number] {
  const [qf, rf] = axial(level, x, y);
  const sf = -qf - rf;
  let q = Math.round(qf);
  let r = Math.round(rf);
  const s = Math.round(sf);
  const dq = Math.abs(q - qf);
  const dr = Math.abs(r - rf);
  const ds = Math.abs(s - sf);
  if (dq > dr && dq > ds) q = -r - s;
  else if (dr > ds) r = -q - s;
  return [q, r];
}

/** Row and column of a cell in the rectangular layout AERIUS uses for receptor ids. */
export function toRowCol(q: number, r: number): [number, number] {
  const row = 2 * r + q;
  return [row, (q - (row & 1)) / 2];
}

export function fromRowCol(row: number, col: number): [number, number] {
  const q = 2 * col + (row & 1);
  return [q, (row - q) / 2];
}

/** Rows and columns of a level's grid over the NL bounding box. */
export function gridSize(level: number): [number, number] {
  const rad = radius(level);
  const rows = Math.floor((MAX_Y - MIN_Y) / ((rad * SQRT3) / 2)) + 1;
  const cols = Math.floor((MAX_X - MIN_X) / (3 * rad)) + 1;
  return [rows, cols];
}
