import type { Map as OLMap } from "ol";
import { Feature } from "ol";
import { Polygon } from "ol/geom";
import { createOL, OLComponents } from "./ol-wrapper";
import {
  Cell,
  TetrisConfig,
  TetrisLogic,
  cellToPoint,
  hexRadius,
} from "../state/TetrisState";

declare const ol: any;

export class TetrisGrid {
  private map: OLMap;
  private layer: any;
  private config: TetrisConfig;
  private logic: TetrisLogic;
  private OL: OLComponents;
  private features = new globalThis.Map<string, { feature: Feature; style: string }>();
  private styles = new globalThis.Map<string, any>();
  private keyListener: (e: KeyboardEvent) => void;

  constructor(map: OLMap, config: TetrisConfig, logic: TetrisLogic) {
    this.map = map;
    this.config = config;
    this.logic = logic;

    this.OL = createOL(ol);
    this.layer = new this.OL.Vector.layer({
      source: new this.OL.Vector.source(),
      declutter: false,
      updateWhileAnimating: true,
      updateWhileInteracting: true,
    });
    this.map.addLayer(this.layer);

    // Capture phase, so the map and the host page do not also act on game keys.
    this.keyListener = (e: KeyboardEvent) => this.handleKey(e);
    window.addEventListener("keydown", this.keyListener, true);

    this.update();
    this.zoomToArena();
  }

  private handleKey(e: KeyboardEvent): void {
    if (!this.logic.isPlaying() || e.ctrlKey || e.metaKey || e.altKey) return;

    const target = e.target as HTMLElement | null;
    if (
      target &&
      (["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName) ||
        target.isContentEditable)
    ) {
      return;
    }

    const action = this.actionFor(e);
    if (!action) return;

    e.preventDefault();
    e.stopPropagation();
    action();
  }

  private actionFor(e: KeyboardEvent): (() => void) | null {
    switch ((e.key || "").toLowerCase()) {
      case "arrowleft":
      case "a":
        return () => this.logic.moveLeft();
      case "arrowright":
      case "d":
        return () => this.logic.moveRight();
      case "arrowdown":
      case "s":
        return () => this.logic.moveDown();
      case "arrowup":
      case "q":
        return () => this.logic.rotateClockwise();
      case "e":
        return () => this.logic.rotateCounterClockwise();
      case "shift":
        if (e.location === KeyboardEvent.DOM_KEY_LOCATION_LEFT) {
          return () => this.logic.rotateCounterClockwise();
        }
        if (e.location === KeyboardEvent.DOM_KEY_LOCATION_RIGHT) {
          return () => this.logic.rotateClockwise();
        }
        return null;
      default:
        return null;
    }
  }

  update(): void {
    const cells = new globalThis.Map<string, { cell: Cell; style: string }>();
    for (const { cell, fill, pivot } of this.logic.getCells()) {
      cells.set(`${cell.x},${cell.y}`, { cell, style: pivot ? `${fill}*` : fill });
    }

    const source = this.layer.getSource();
    for (const [key, entry] of this.features) {
      if (!cells.has(key)) {
        source.removeFeature(entry.feature);
        this.features.delete(key);
      }
    }

    for (const [key, { cell, style }] of cells) {
      let entry = this.features.get(key);
      if (!entry) {
        entry = { feature: this.createHex(cell), style: "" };
        this.features.set(key, entry);
        source.addFeature(entry.feature);
      }
      if (entry.style !== style) {
        entry.feature.setStyle(this.getStyle(style));
        entry.style = style;
      }
    }
  }

  private getStyle(name: string): any {
    let style = this.styles.get(name);
    if (!style) {
      const pivot = name.endsWith("*");
      style = new this.OL.Style.base({
        fill: new this.OL.Style.fill({ color: name.replace("*", "") }),
        stroke: pivot
          ? new this.OL.Style.stroke({ color: "#000", width: 3 })
          : undefined,
        zIndex: pivot ? 1 : 0,
      });
      this.styles.set(name, style);
    }
    return style;
  }

  private createHex(cell: Cell): Feature {
    const [x, y] = cellToPoint(cell, this.config);
    const radius = hexRadius(this.config.hexSize);
    const half = (radius * Math.sqrt(3)) / 2;
    const ring = [
      [x + radius / 2, y + half],
      [x + radius, y],
      [x + radius / 2, y - half],
      [x - radius / 2, y - half],
      [x - radius, y],
      [x - radius / 2, y + half],
      [x + radius / 2, y + half],
    ];
    return new Feature({ geometry: new Polygon([ring]) });
  }

  private zoomToArena(): void {
    const [low, high] = this.logic.getBounds();
    const radius = hexRadius(this.config.hexSize);
    const [minX, minY] = cellToPoint(low, this.config);
    const [maxX, maxY] = cellToPoint(high, this.config);
    this.map
      .getView()
      .fit([minX - radius, minY - radius, maxX + radius, maxY + radius], {
        padding: [50, 50, 50, 50],
        duration: 1000,
      });
  }

  dispose(): void {
    window.removeEventListener("keydown", this.keyListener, true);
    this.map.removeLayer(this.layer);
    this.layer.getSource().clear();
    this.layer = null;
    this.features.clear();
  }
}
