import type { Map } from "ol";
import { SnakeConfig } from "../config/levels";
import { SnakeGrid } from "../game/grid/SnakeGrid";
import { Direction, Hex, SnakeLogic } from "../game/state/SnakeState";
import { SnakeControls } from "../game/ui/SnakeControls";

const SECOND = 1000;
const COUNTDOWN_FROM = 3;
// Fruit falls within the level size divided by this, around the level center
const FIELD_RATIO = 1.5;
const GREEN = "#4CAF50";
const RED = "#f44336";

const KEYS: Record<string, Direction> = {
  Numpad8: "N",
  KeyO: "N",
  Numpad7: "NW",
  KeyU: "NW",
  Numpad9: "NE",
  KeyI: "NE",
  Numpad4: "SW",
  KeyJ: "SW",
  Numpad5: "S",
  KeyK: "S",
  Numpad6: "SE",
  KeyL: "SE",
};

export class SnakeController {
  private config: SnakeConfig;
  private grid: SnakeGrid;
  private logic: SnakeLogic;
  private controls: SnakeControls;
  private level = 0;
  private timer: number | undefined;

  constructor(map: Map, config: SnakeConfig, container: HTMLElement) {
    this.config = config;
    this.grid = new SnakeGrid(map, config);
    this.logic = new SnakeLogic(() => this.pickFood());
    this.controls = new SnakeControls(container, () => this.newGame());

    this.setupLevel(0);
    this.controls.setButton("Start");
  }

  private newGame() {
    this.setupLevel(0);
    this.play();
  }

  private setupLevel(index: number) {
    this.level = index;
    const { center, size, goal } = this.config.levels[index];

    this.grid.fit(center, size / FIELD_RATIO);
    this.logic.reset(this.grid.toHex(center[0], center[1]), index > 0);
    this.draw();

    this.controls.setLevel(index + 1, this.config.levels.length, goal);
    this.controls.setFruit(0, goal);
    this.controls.setMessage("");
  }

  private play() {
    this.controls.setButton(null);
    window.addEventListener("keydown", this.onKey, true);
    this.countdown(COUNTDOWN_FROM);
  }

  private stopKeys() {
    window.removeEventListener("keydown", this.onKey, true);
  }

  private countdown(left: number) {
    this.timer = window.setTimeout(() => {
      if (left > 0) {
        this.controls.setMessage(`${left}!`);
        this.countdown(left - 1);
      } else {
        this.controls.setMessage("Go!", GREEN);
        this.move();
      }
    }, SECOND);
  }

  private move() {
    const { goal, speed } = this.config.levels[this.level];

    this.timer = window.setTimeout(() => {
      const { ate, dead } = this.logic.step();
      this.draw();
      if (ate) this.controls.setFruit(this.logic.getEaten(), goal);

      if (dead) {
        this.gameOver();
      } else if (this.logic.getEaten() >= goal) {
        this.levelComplete();
      } else {
        this.move();
      }
    }, speed);
  }

  private gameOver() {
    this.stopKeys();
    this.controls.setMessage("You have died.", RED);
    this.controls.setButton("Try again");
  }

  private levelComplete() {
    this.stopKeys();
    this.controls.setMessage("Level complete!", GREEN);

    this.timer = window.setTimeout(() => {
      if (this.level + 1 < this.config.levels.length) {
        this.setupLevel(this.level + 1);
        this.play();
      } else {
        this.controls.setMessage("Game complete!\nCongratulations!", GREEN);
        this.controls.setButton("Play again");
      }
    }, SECOND);
  }

  private onKey = (event: KeyboardEvent) => {
    const direction: Direction | undefined = KEYS[event.code];
    if (!direction || event.ctrlKey || event.altKey || event.metaKey) return;
    if (isTyping(event.target)) return;

    event.preventDefault();
    event.stopPropagation();
    this.logic.turn(direction);
  };

  private pickFood(): Hex {
    const { center, size } = this.config.levels[this.level];
    const half = size / FIELD_RATIO;
    return this.grid.toHex(
      center[0] + (Math.random() * 2 - 1) * half,
      center[1] + (Math.random() * 2 - 1) * half,
    );
  }

  private draw() {
    this.grid.draw(this.logic.getBody(), this.logic.getFood());
  }

  dispose() {
    window.clearTimeout(this.timer);
    this.stopKeys();
    this.grid.dispose();
    this.controls.dispose();
  }
}

function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName))
  );
}
