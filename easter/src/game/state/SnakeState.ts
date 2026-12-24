export type Hex = {
  q: number;
  r: number;
};

export type Direction = "N" | "NE" | "SE" | "S" | "SW" | "NW";

const STEPS: Record<Direction, Hex> = {
  N: { q: 0, r: 1 },
  NE: { q: 1, r: 0 },
  SE: { q: 1, r: -1 },
  S: { q: 0, r: -1 },
  SW: { q: -1, r: 0 },
  NW: { q: -1, r: 1 },
};

const OPPOSITE: Record<Direction, Direction> = {
  N: "S",
  NE: "SW",
  SE: "NW",
  S: "N",
  SW: "NE",
  NW: "SE",
};

const MIN_LENGTH = 6;

export function hexKey({ q, r }: Hex): string {
  return `${q},${r}`;
}

export class SnakeLogic {
  private body: Hex[] = [];
  private direction: Direction = "NE";
  private lastMove: Direction | null = null;
  private minLength = MIN_LENGTH;
  private food: Hex = { q: 0, r: 0 };
  private eaten = 0;
  private pickFood: () => Hex;

  constructor(pickFood: () => Hex) {
    this.pickFood = pickFood;
  }

  // The snake starts as one hexagon and unrolls to its length from the last level.
  reset(start: Hex, keepLength: boolean): void {
    this.minLength = keepLength
      ? Math.max(this.minLength, this.body.length)
      : MIN_LENGTH;
    this.body = [start];
    this.direction = "NE";
    this.lastMove = null;
    this.eaten = 0;
    this.placeFood();
  }

  turn(direction: Direction): void {
    if (this.lastMove && OPPOSITE[this.lastMove] === direction) return;
    this.direction = direction;
  }

  step(): { ate: boolean; dead: boolean } {
    const head = this.body[this.body.length - 1];
    const move = STEPS[this.direction];
    const next = { q: head.q + move.q, r: head.r + move.r };
    this.lastMove = this.direction;
    this.body.push(next);

    const ate = hexKey(next) === hexKey(this.food);
    if (ate) {
      this.eaten++;
      if (this.body.length <= this.minLength) this.minLength++;
      this.placeFood();
    } else if (this.body.length > this.minLength) {
      this.body.shift();
    }

    const dead = this.body
      .slice(0, -1)
      .some((hex) => hexKey(hex) === hexKey(next));
    return { ate, dead };
  }

  private placeFood(): void {
    do {
      this.food = this.pickFood();
    } while (this.body.some((hex) => hexKey(hex) === hexKey(this.food)));
  }

  getBody(): Hex[] {
    return this.body;
  }

  getFood(): Hex {
    return this.food;
  }

  getEaten(): number {
    return this.eaten;
  }
}
