import { GridColors } from "../game/grid/HexGrid";
import { GameOfLifeColors } from "../game/grid/GameOfLifeGrid";
import { SnakeColors } from "../game/grid/SnakeGrid";
import { TetrisConfig } from "../game/state/TetrisState";

export interface GameOfLifeConfig {
  hexSize: number;
  colors: GameOfLifeColors;
}

export const GAME_OF_LIFE_CONFIG: Record<"NL" | "UK", GameOfLifeConfig> = {
  NL: {
    hexSize: 100,
    colors: {
      alive: "#4CAF50",
      dead: "#e8f5e9",
      border: "#81c784",
    },
  },
  UK: {
    hexSize: 400,
    colors: {
      alive: "#4CAF50",
      dead: "#e8f5e9",
      border: "#81c784",
    },
  },
};

// Start points of the 2021 calculator easter egg, on each AERIUS receptor grid.
export const TETRIS_CONFIG: Record<"NL" | "UK", TetrisConfig> = {
  NL: {
    start: [132679, 486085],
    gridOrigin: [3604, 296800],
    hexSize: 100,
  },
  UK: {
    // Lough Neagh: in NI, so it fits on both the NI and the GB map
    start: [111900, 537450],
    gridOrigin: [-4000, 4000],
    hexSize: 400,
  },
};

const blueColors: GridColors = {
  outerRingFill: "#64b5f6",
  outerRingBorder: "#42a5f5",
  innerFill: "#bbdefb",
  innerBorder: "#64b5f6",
  innerHover: "#42a5f5",
  revealedFill: "#bbdefbaa",
};

const purpleColors: GridColors = {
  outerRingFill: "#ab47bc",
  outerRingBorder: "#9c27b0",
  innerFill: "#e1bee7",
  innerBorder: "#ab47bc",
  innerHover: "#9c27b0",
  revealedFill: "#e1bee7aa",
};

const orangeColors: GridColors = {
  outerRingFill: "#fb8c00",
  outerRingBorder: "#f57c00",
  innerFill: "#ffe0b2",
  innerBorder: "#fb8c00",
  innerHover: "#f57c00",
  revealedFill: "#ffe0b2aa",
};

const tealColors: GridColors = {
  outerRingFill: "#26a69a",
  outerRingBorder: "#00897b",
  innerFill: "#b2dfdb",
  innerBorder: "#26a69a",
  innerHover: "#00897b",
  revealedFill: "#b2dfdbaa",
};

export interface LevelConfig {
  rings: number;
  minePercentage: number;
  center: [number, number];
  hexSize: number;
  colors: GridColors;
}

export interface LocalityConfig {
  levels: LevelConfig[];
}

export const LOCALITIES: Record<"NL" | "UK", LocalityConfig> = {
  NL: {
    levels: [
      {
        rings: 5,
        minePercentage: 0.15,
        center: [182932, 461370],
        hexSize: 100,
        colors: blueColors,
      },
      {
        rings: 7,
        minePercentage: 0.18,
        center: [154641, 462552],
        hexSize: 100,
        colors: purpleColors,
      },
      {
        rings: 10,
        minePercentage: 0.2,
        center: [209268, 461102],
        hexSize: 100,
        colors: orangeColors,
      },
      {
        rings: 14,
        minePercentage: 0.22,
        center: [190190, 442243],
        hexSize: 100,
        colors: tealColors,
      },
    ],
  },
  UK: {
    levels: [
      {
        rings: 5,
        minePercentage: 0.15,
        center: [150853, 533333],
        hexSize: 400,
        colors: blueColors,
      },
      {
        rings: 7,
        minePercentage: 0.18,
        center: [319106, 176791],
        hexSize: 400,
        colors: purpleColors,
      },
      {
        rings: 10,
        minePercentage: 0.2,
        center: [326179, 673887],
        hexSize: 400,
        colors: orangeColors,
      },
      {
        rings: 14,
        minePercentage: 0.22,
        center: [460744, 451988],
        hexSize: 400,
        colors: tealColors,
      },
    ],
  },
};

export interface SnakeLevel {
  center: [number, number];
  size: number; // metres
  goal: number;
  speed: number; // milliseconds per step
}

export interface SnakeConfig {
  hexSize: number;
  gridOrigin: [number, number]; // a hexagon center on the AERIUS grid
  colors: SnakeColors;
  levels: SnakeLevel[];
}

const snakeColors: SnakeColors = {
  snake: "#000000",
  food: "#ff0000",
  border: "#ffffff",
};

export const SNAKE_CONFIG: Record<"NL" | "UK", SnakeConfig> = {
  NL: {
    hexSize: 100,
    gridOrigin: [3604, 296800],
    colors: snakeColors,
    // The levels of the old calculator snake
    levels: [
      { center: [223506, 557867], size: 2000, goal: 5, speed: 750 },
      { center: [193447, 413606], size: 800, goal: 12, speed: 350 },
      { center: [146917, 397487], size: 1600, goal: 7, speed: 500 },
      { center: [134168, 463949], size: 2000, goal: 14, speed: 200 },
      { center: [186468, 463520], size: 4000, goal: 12, speed: 120 },
      { center: [190097, 308083], size: 4000, goal: 15, speed: 80 },
    ],
  },
  UK: {
    hexSize: 400,
    gridOrigin: [-4000, 4000],
    colors: snakeColors,
    // In NI, to fit both the NI and the GB map: Strangford, Gullion, Mourne, Causeway, Antrim Glens, Sperrins
    levels: [
      { center: [165533, 514327], size: 8000, goal: 5, speed: 750 },
      { center: [110524, 478498], size: 3200, goal: 12, speed: 350 },
      { center: [140395, 483344], size: 6400, goal: 7, speed: 500 },
      { center: [113839, 599880], size: 8000, goal: 14, speed: 200 },
      { center: [131505, 575341], size: 16000, goal: 12, speed: 120 },
      { center: [76794, 558827], size: 16000, goal: 15, speed: 80 },
    ],
  },
};
