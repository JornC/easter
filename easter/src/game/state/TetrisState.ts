// Cells sit on the AERIUS receptor grid: x counts half columns, y counts half rows.
export type Cell = {
  x: number;
  y: number;
};

export interface TetrisConfig {
  start: [number, number];
  gridOrigin: [number, number];
  hexSize: number;
}

export interface TetrisCell {
  cell: Cell;
  fill: string;
  pivot: boolean;
}

export interface TetrisStatus {
  state: "countdown" | "playing" | "over";
  countdown: number;
  score: number;
  lines: number;
  level: number;
  best: number;
}

type Piece = { shape: number[][]; fill: string };
type Block = { cell: Cell; fill: string };
type Flash = { blocks: Block[]; fill: string | null };

const PERIOD_MS = 300;
// Each level ticks this much faster, down to MIN_PERIOD_MS
const SPEED_UP = 0.9;
const MIN_PERIOD_MS = 150;
const ARENA_WIDTH = 9;
const ARENA_HEIGHT = 20;
const LINE_SCORES = [40, 100, 300, 1200];
const BEST_SCORE_KEY = "easter_tetris_best";

const WALL_FILL = "#a88";
const LID_FILL = "#acc";
const PIECE_FILLS = ["#5199f3", "#72CB3B", "#FFD500", "#FF971C", "#FF3213"];
const FLASH_FILLS = ["#fff", "#000"];

const UP = 0;
const TOP_RIGHT = 1;
const BOTTOM_RIGHT = 2;
const DOWN = 3;
const BOTTOM_LEFT = 4;
const TOP_LEFT = 5;

const MOVES: Cell[] = [
  { x: 0, y: 2 },
  { x: 1, y: 1 },
  { x: 1, y: -1 },
  { x: 0, y: -2 },
  { x: -1, y: -1 },
  { x: -1, y: 1 },
];

// Each shape lists the arms walked out from its pivot cell.
const SHAPES: number[][][] = [
  [[UP], [BOTTOM_RIGHT], [BOTTOM_LEFT]], // fidget
  [[TOP_LEFT], [BOTTOM_RIGHT, UP]], // tank left
  [[TOP_RIGHT], [BOTTOM_LEFT, UP]], // tank right
  [[TOP_LEFT], [TOP_RIGHT, TOP_RIGHT]], // L left
  [[TOP_RIGHT], [TOP_LEFT, TOP_LEFT]], // L right
  [[TOP_LEFT], [TOP_RIGHT, UP]], // arch
  [[DOWN], [TOP_RIGHT, UP]], // snake left
  [[DOWN], [TOP_LEFT, UP]], // snake right
  [[DOWN], [UP, UP]], // snake straight
  [[DOWN, TOP_RIGHT, UP]], // block
];

export function hexRadius(hexSize: number): number {
  return Math.sqrt((2 * hexSize * hexSize) / (3 * Math.sqrt(3)));
}

export function cellToPoint(cell: Cell, config: TetrisConfig): [number, number] {
  const radius = hexRadius(config.hexSize);
  return [
    config.gridOrigin[0] + cell.x * radius * 1.5,
    config.gridOrigin[1] + (cell.y * radius * Math.sqrt(3)) / 2,
  ];
}

function pointToCell(point: [number, number], config: TetrisConfig): Cell {
  const radius = hexRadius(config.hexSize);
  const fx = (point[0] - config.gridOrigin[0]) / (radius * 1.5);
  const fy = (point[1] - config.gridOrigin[1]) / ((radius * Math.sqrt(3)) / 2);
  const even = { x: 2 * Math.round(fx / 2), y: 2 * Math.round(fy / 2) };
  const odd = {
    x: 2 * Math.round((fx - 1) / 2) + 1,
    y: 2 * Math.round((fy - 1) / 2) + 1,
  };
  const distance = (cell: Cell) => {
    const [x, y] = cellToPoint(cell, config);
    return (x - point[0]) ** 2 + (y - point[1]) ** 2;
  };
  return distance(even) <= distance(odd) ? even : odd;
}

function key(cell: Cell): string {
  return `${cell.x},${cell.y}`;
}

function step(cell: Cell, move: number): Cell {
  const delta = MOVES[((move % 6) + 6) % 6];
  return { x: cell.x + delta.x, y: cell.y + delta.y };
}

function shapeCells(shape: number[][], pivot: Cell, rotation: number): Cell[] {
  const cells = [pivot];
  for (const arm of shape) {
    let cell = pivot;
    for (const move of arm) {
      cell = step(cell, move + rotation);
      cells.push(cell);
    }
  }
  return cells;
}

function randomPiece(): Piece {
  return {
    shape: SHAPES[Math.floor(Math.random() * SHAPES.length)],
    fill: PIECE_FILLS[Math.floor(Math.random() * PIECE_FILLS.length)],
  };
}

export class TetrisLogic {
  private onUpdate: (status: TetrisStatus) => void;
  private walls: Cell[] = [];
  private wallKeys = new Set<string>();
  private lid: Cell[] = [];
  private upperRows: Cell[][] = [];
  private lowerRows: Cell[][] = [];
  private spawn: Cell;
  private preview: Cell;
  private bounds: [Cell, Cell];

  private blocks = new Map<string, Block>();
  private flashes = new Set<Flash>();
  private piece: Piece | null = null;
  private next: Piece | null = null;
  private location: Cell;
  private rotation = 0;
  private bottom = false;
  private pieceCells: Cell[] = [];
  private skipNextCycle = false;

  private state: TetrisStatus["state"] = "countdown";
  private countdown = 0;
  private score = 0;
  private lines = 0;
  private best: number;

  private loopId: number | null = null;
  private timeouts = new Set<number>();

  constructor(config: TetrisConfig, onUpdate: (status: TetrisStatus) => void) {
    this.onUpdate = onUpdate;
    this.best = Number(localStorage.getItem(BEST_SCORE_KEY)) || 0;

    const origin = pointToCell(config.start, config);
    this.buildArena(origin);
    this.spawn = { x: origin.x + 4, y: origin.y - 2 };
    this.preview = { x: origin.x + ARENA_WIDTH + 4, y: origin.y - 9 };
    this.location = this.spawn;
    this.bounds = [
      { x: origin.x - 1, y: origin.y - 2 * ARENA_HEIGHT - 3 },
      { x: this.preview.x + 2, y: origin.y + 2 },
    ];
  }

  // Same arena as the 2021 game: walls, a zigzag floor and a lid that is only drawn.
  private buildArena(origin: Cell): void {
    const left = origin.x - 1;
    const right = origin.x + ARENA_WIDTH;
    const floor = origin.y - 2 * ARENA_HEIGHT - 3;

    for (let y = floor; y < origin.y; y += 2) this.addWall({ x: left, y });
    for (let y = floor; y <= origin.y + 1; y += 2) this.addWall({ x: right, y });
    for (let x = left; x <= right; x += 2) this.addWall({ x, y: floor });
    for (let x = origin.x; x < right; x += 2) this.addWall({ x, y: floor + 1 });

    for (let x = left; x <= right; x += 2) this.lid.push({ x, y: origin.y + 1 });
    for (let x = origin.x; x < right; x += 2) this.lid.push({ x, y: origin.y + 2 });

    for (let y = floor + 3; y < origin.y; y += 2) {
      const evens: Cell[] = [];
      const above: Cell[] = [];
      const below: Cell[] = [];
      for (let x = origin.x; x < right; x += 2) evens.push({ x, y });
      for (let x = origin.x + 1; x < right - 1; x += 2) {
        above.push({ x, y: y + 1 });
        below.push({ x, y: y - 1 });
      }
      this.upperRows.push([...evens, ...above]);
      this.lowerRows.push([...evens, ...below]);
    }
  }

  private addWall(cell: Cell): void {
    if (this.wallKeys.has(key(cell))) return;
    this.wallKeys.add(key(cell));
    this.walls.push(cell);
  }

  start(): void {
    this.stopTimers();
    this.blocks.clear();
    this.flashes.clear();
    this.piece = null;
    this.next = null;
    this.pieceCells = [];
    this.skipNextCycle = false;
    this.score = 0;
    this.lines = 0;
    this.state = "countdown";
    this.countdown = 4;

    for (let second = 1; second <= 4; second++) {
      this.later(second * 1000, () => {
        this.countdown = 4 - second;
        if (this.countdown === 0) {
          this.play();
        } else {
          this.update();
        }
      });
    }
    this.update();
  }

  private play(): void {
    this.state = "playing";
    this.startLoop();
    this.stageNext();
    this.update();
  }

  private cycle(): void {
    if (this.skipNextCycle) {
      this.skipNextCycle = false;
      return;
    }

    if (!this.tryMove(DOWN)) {
      this.settle();
      this.completeRows();
      this.stageNext();
    }
    this.update();
  }

  private stageNext(): void {
    this.piece = this.next ?? randomPiece();
    this.next = randomPiece();
    this.location = this.spawn;
    this.rotation = 0;
    this.bottom = false;
    this.pieceCells = shapeCells(this.piece.shape, this.spawn, 0);

    if (this.collides(this.pieceCells)) {
      this.gameOver();
    }
  }

  private gameOver(): void {
    this.stopLoop();
    this.state = "over";
    if (this.score > this.best) {
      this.best = this.score;
      localStorage.setItem(BEST_SCORE_KEY, this.score.toString());
    }
  }

  private settle(): void {
    const fill = this.piece!.fill;
    for (const cell of this.pieceCells) {
      this.blocks.set(key(cell), { cell, fill });
    }
  }

  private completeRows(): void {
    const level = this.level();
    const cleared = this.clearRows(this.upperRows) + this.clearRows(this.lowerRows);
    if (cleared > 0) {
      this.skipNextCycle = true;
    }
    if (this.level() > level) {
      this.startLoop();
    }
  }

  private clearRows(rows: Cell[][]): number {
    const complete = rows.filter((row) =>
      row.every((cell) => this.blocks.has(key(cell))),
    );
    if (complete.length === 0) return 0;

    this.lines += complete.length;
    this.score += complete.length * LINE_SCORES[complete.length - 1] * this.level();

    const flash: Flash = { blocks: [], fill: null };
    for (const row of complete) {
      for (const cell of row) {
        flash.blocks.push(this.blocks.get(key(cell))!);
        this.blocks.delete(key(cell));
      }
    }
    this.flash(flash);
    this.later(this.period() - 20, () => this.dropRows(rows, complete));

    return complete.length;
  }

  private flash(flash: Flash): void {
    const frame = this.period() / 6;
    this.flashes.add(flash);
    for (let i = 1; i <= 5; i++) {
      this.later(i * frame, () => {
        flash.fill = FLASH_FILLS[(i - 1) % 2];
        this.update();
      });
    }
    this.later(frame * 5.5, () => {
      this.flashes.delete(flash);
      this.update();
    });
  }

  private dropRows(rows: Cell[][], complete: Cell[][]): void {
    let count = 0;
    for (const row of rows) {
      if (row === complete[count]) count++;
      if (count === 0) continue;

      for (const cell of row) {
        const block = this.blocks.get(key(cell));
        if (!block) continue;
        this.blocks.delete(key(cell));
        const moved = { x: cell.x, y: cell.y - 2 * count };
        this.blocks.set(key(moved), { cell: moved, fill: block.fill });
      }
    }
    this.update();
  }

  private collides(cells: Cell[]): boolean {
    return cells.some(
      (cell) => this.wallKeys.has(key(cell)) || this.blocks.has(key(cell)),
    );
  }

  private place(location: Cell, rotation: number): boolean {
    const cells = shapeCells(this.piece!.shape, location, rotation);
    if (this.collides(cells)) return false;

    this.location = location;
    this.rotation = rotation;
    this.pieceCells = cells;
    return true;
  }

  private tryMove(move: number): boolean {
    return this.place(step(this.location, move), this.rotation);
  }

  private input(action: () => boolean): void {
    if (this.state === "playing" && action()) {
      this.update();
    }
  }

  // Sideways moves zigzag between the lower and upper neighbor.
  private moveSideways(top: number, bottom: number): void {
    this.input(() => {
      const move = this.bottom ? top : bottom;
      this.bottom = !this.bottom;
      return this.tryMove(move);
    });
  }

  moveLeft(): void {
    this.moveSideways(TOP_LEFT, BOTTOM_LEFT);
  }

  moveRight(): void {
    this.moveSideways(TOP_RIGHT, BOTTOM_RIGHT);
  }

  moveDown(): void {
    this.input(() => this.tryMove(DOWN));
  }

  rotateClockwise(): void {
    this.input(() => this.place(this.location, this.rotation + 1));
  }

  rotateCounterClockwise(): void {
    this.input(() => this.place(this.location, this.rotation - 1));
  }

  isPlaying(): boolean {
    return this.state === "playing";
  }

  getBounds(): [Cell, Cell] {
    return this.bounds;
  }

  getCells(): TetrisCell[] {
    const cells: TetrisCell[] = [];
    const add = (cell: Cell, fill: string, pivot = false) =>
      cells.push({ cell, fill, pivot });

    this.walls.forEach((cell) => add(cell, WALL_FILL));
    this.lid.forEach((cell) => add(cell, LID_FILL));
    this.blocks.forEach((block) => add(block.cell, block.fill));
    this.flashes.forEach((flash) =>
      flash.blocks.forEach((block) => add(block.cell, flash.fill ?? block.fill)),
    );

    const piece = this.piece;
    if (piece) {
      this.pieceCells.forEach((cell, i) => add(cell, piece.fill, i === 0));
    }
    const next = this.next;
    if (next) {
      shapeCells(next.shape, this.preview, 0).forEach((cell, i) =>
        add(cell, next.fill, i === 0),
      );
    }
    return cells;
  }

  getStatus(): TetrisStatus {
    return {
      state: this.state,
      countdown: this.countdown,
      score: this.score,
      lines: this.lines,
      level: this.level(),
      best: this.best,
    };
  }

  private level(): number {
    return Math.floor(this.lines / 10) + 1;
  }

  private period(): number {
    return Math.max(MIN_PERIOD_MS, PERIOD_MS * SPEED_UP ** (this.level() - 1));
  }

  private update(): void {
    this.onUpdate(this.getStatus());
  }

  private later(ms: number, action: () => void): void {
    const id = window.setTimeout(() => {
      this.timeouts.delete(id);
      action();
    }, ms);
    this.timeouts.add(id);
  }

  private startLoop(): void {
    this.stopLoop();
    this.loopId = window.setInterval(() => this.cycle(), this.period());
  }

  private stopLoop(): void {
    if (this.loopId !== null) {
      window.clearInterval(this.loopId);
      this.loopId = null;
    }
  }

  private stopTimers(): void {
    this.stopLoop();
    this.timeouts.forEach((id) => window.clearTimeout(id));
    this.timeouts.clear();
  }

  dispose(): void {
    this.stopTimers();
  }
}
