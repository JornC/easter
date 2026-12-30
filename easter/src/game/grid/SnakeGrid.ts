import type { Map as OLMap } from "ol";
import { Polygon } from "ol/geom";
import { Feature } from "ol";
import { createOL } from "./ol-wrapper";
import { Hex, hexKey } from "../state/SnakeState";

declare const ol: any;

const BORDER_WIDTH = 4;

export interface SnakeColors {
  snake: string;
  food: string;
  border: string;
}

export interface SnakeGridConfig {
  hexSize: number;
  gridOrigin: [number, number]; // a hexagon center on the AERIUS grid
  colors: SnakeColors;
}

export class SnakeGrid {
  private map: OLMap;
  private layer: any;
  private origin: [number, number];
  private sideLength: number;
  private snakeStyle: any;
  private snake: globalThis.Map<string, Feature> = new globalThis.Map();
  private food: Feature;

  constructor(map: OLMap, config: SnakeGridConfig) {
    this.map = map;
    this.origin = config.gridOrigin;

    // Same hexagon size as the other games: the area is hexSize squared
    const targetArea = Math.pow(config.hexSize, 2);
    this.sideLength = Math.sqrt((2 * targetArea) / (3 * Math.sqrt(3)));

    const OL = createOL(ol);
    const style = (fill: string) =>
      new OL.Style.base({
        stroke: new OL.Style.stroke({
          color: config.colors.border,
          width: BORDER_WIDTH,
        }),
        fill: new OL.Style.fill({ color: fill }),
      });
    this.snakeStyle = style(config.colors.snake);

    this.layer = new OL.Vector.layer({
      source: new OL.Vector.source(),
      declutter: false,
    });
    this.food = new Feature();
    this.food.setStyle(style(config.colors.food));
    this.layer.getSource().addFeature(this.food);
    this.map.addLayer(this.layer);
  }

  // Nearest hexagon on the AERIUS grid, for flat-top hexagons
  toHex(x: number, y: number): Hex {
    const dx = x - this.origin[0];
    const dy = y - this.origin[1];
    const q = ((2 / 3) * dx) / this.sideLength;
    const r = ((-1 / 3) * dx + (Math.sqrt(3) / 3) * dy) / this.sideLength;
    return hexRound(q, r);
  }

  toMap({ q, r }: Hex): [number, number] {
    return [
      this.origin[0] + this.sideLength * (3 / 2) * q,
      this.origin[1] + this.sideLength * Math.sqrt(3) * (q / 2 + r),
    ];
  }

  draw(body: Hex[], food: Hex): void {
    const source = this.layer.getSource();
    const keys = new Set(body.map(hexKey));

    for (const [key, feature] of this.snake) {
      if (!keys.has(key)) {
        source.removeFeature(feature);
        this.snake.delete(key);
      }
    }

    for (const hex of body) {
      const key = hexKey(hex);
      if (!this.snake.has(key)) {
        const feature = new Feature(this.hexagon(hex));
        feature.setStyle(this.snakeStyle);
        this.snake.set(key, feature);
        source.addFeature(feature);
      }
    }

    this.food.setGeometry(this.hexagon(food));
  }

  fit(center: [number, number], halfSize: number): void {
    const [x, y] = center;
    this.map
      .getView()
      .fit([x - halfSize, y - halfSize, x + halfSize, y + halfSize], {
        padding: [50, 50, 50, 50],
        duration: 1000,
      });
  }

  private hexagon(hex: Hex): Polygon {
    const [cx, cy] = this.toMap(hex);
    const corners: [number, number][] = [];
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI / 3) * i;
      corners.push([
        cx + this.sideLength * Math.cos(angle),
        cy + this.sideLength * Math.sin(angle),
      ]);
    }
    return new Polygon([[...corners, corners[0]]]);
  }

  dispose(): void {
    this.map.removeLayer(this.layer);
    this.layer.getSource().clear();
    this.snake.clear();
  }
}

function hexRound(q: number, r: number): Hex {
  const s = -q - r;

  let rq = Math.round(q);
  let rr = Math.round(r);
  const rs = Math.round(s);

  const qDiff = Math.abs(rq - q);
  const rDiff = Math.abs(rr - r);
  const sDiff = Math.abs(rs - s);

  if (qDiff > rDiff && qDiff > sDiff) {
    rq = -rr - rs;
  } else if (rDiff > sDiff) {
    rr = -rq - rs;
  }

  return { q: rq, r: rr };
}
