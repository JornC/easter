// The ice age's controls inside the game panel, its loading hexagon and the card that links to the film.

import { CLIP_LENGTH } from "./sequence";

export const FILM_VIDEO_ID = "ZyIgVr6lie0";
const FILM_TITLE = "How ice and sea made the Netherlands";

export interface IceActions {
  playPause(): void;
  replay(): void;
  advance(): void;
  recede(): void;
  /** Move the default run to clip time tau; held while the bar is being dragged. */
  seek(tau: number, held: boolean): void;
  music(on: boolean): void;
  follow(on: boolean): void;
}

const BLUE = "#3392e0";

function button(label: string, colour: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement("button");
  b.textContent = label;
  b.onclick = onClick;
  b.style.cssText = `
    flex: 1;
    padding: 0.55rem 0.6rem;
    border: none;
    border-radius: 0.5rem;
    background: ${colour};
    color: white;
    font-size: 0.85rem;
    font-weight: bold;
    cursor: pointer;
    text-shadow: 1px 1px 1px rgba(0, 0, 0, 0.2);
  `;
  return b;
}

function row(...children: HTMLElement[]): HTMLDivElement {
  const d = document.createElement("div");
  d.style.cssText = "display: flex; gap: 0.5rem; align-items: center;";
  children.forEach((c) => d.appendChild(c));
  return d;
}

function clock(seconds: number): string {
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function toggle(label: string, on: boolean, onChange: (on: boolean) => void): [HTMLLabelElement, HTMLInputElement] {
  const l = document.createElement("label");
  l.style.cssText = "display: flex; gap: 0.35rem; align-items: center; font-size: 0.85rem; color: #333; cursor: pointer;";
  const box = document.createElement("input");
  box.type = "checkbox";
  box.checked = on;
  box.onchange = () => onChange(box.checked);
  l.appendChild(box);
  l.appendChild(document.createTextNode(label));
  return [l, box];
}

/** Six triangles that fill in as the six parts of the pack arrive. */
function loadingHexagon(): [SVGSVGElement, SVGPolygonElement[]] {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "-1.1 -1.1 2.2 2.2");
  svg.setAttribute("width", "26");
  svg.setAttribute("height", "26");
  const parts: SVGPolygonElement[] = [];
  for (let k = 0; k < 6; k++) {
    const a0 = (Math.PI / 3) * k;
    const a1 = (Math.PI / 3) * (k + 1);
    const p = document.createElementNS(ns, "polygon");
    p.setAttribute("points", `0,0 ${Math.cos(a0)},${-Math.sin(a0)} ${Math.cos(a1)},${-Math.sin(a1)}`);
    p.setAttribute("fill", "#dbe9f5");
    p.setAttribute("stroke", "white");
    p.setAttribute("stroke-width", "0.06");
    svg.appendChild(p);
    parts.push(p);
  }
  return [svg, parts];
}

export class IcePanel {
  private readonly root = document.createElement("div");
  private readonly status = document.createElement("div");
  private readonly controls = document.createElement("div");
  private readonly playButton: HTMLButtonElement;
  private readonly timeline = document.createElement("input");
  private readonly timeNow = document.createElement("span");
  private held = false;
  private shownTime = "";
  private byHand = false;
  private readonly musicBox: HTMLInputElement;
  private readonly followBox: HTMLInputElement;
  private readonly musicNote = document.createElement("div");
  private loadingShown = false;
  private loadingTimer = 0;
  private hexParts: SVGPolygonElement[] = [];
  private card: HTMLDivElement | null = null;
  private thumb = "";

  private readonly anchor: HTMLElement;

  constructor(container: HTMLElement, actions: IceActions) {
    this.anchor = container.parentElement ?? document.body;
    this.root.style.cssText = "display: flex; flex-direction: column; gap: 0.55rem; width: 15rem;";
    this.status.style.cssText = "font-size: 0.85rem; color: #333; line-height: 1.35; min-height: 1.3rem;";
    this.status.textContent = "The Saalian ice age, 150,000 years ago.";

    this.playButton = button("Pause", "#ff9800", () => actions.playPause());
    const replay = button("Replay", BLUE, () => actions.replay());
    const advance = button("Advance", "#5aa9e6", () => actions.advance());
    const recede = button("Recede", "#5aa9e6", () => actions.recede());

    // The bar follows the run; dragging it holds the run at the thumb, and letting go plays on from there.
    const tl = this.timeline;
    tl.type = "range";
    tl.min = "0";
    tl.max = String(CLIP_LENGTH);
    tl.step = "any";
    tl.value = "0";
    tl.setAttribute("aria-label", "Position in the run");
    tl.style.cssText = "flex: 1; min-width: 0; margin: 0; accent-color: #3392e0; cursor: pointer;";
    let released = false;
    const up = () => {
      if (!this.held) return;
      this.held = false;
      released = true;
      actions.seek(Number(tl.value), false);
    };
    tl.addEventListener("pointerdown", () => {
      this.held = true;
      released = false;
      window.addEventListener("pointerup", up, { once: true });
      window.addEventListener("pointercancel", up, { once: true });
    });
    tl.addEventListener("keydown", () => (released = false));
    tl.addEventListener("input", () => actions.seek(Number(tl.value), this.held));
    tl.addEventListener("change", () => {
      if (released) released = false;
      else if (!this.held) actions.seek(Number(tl.value), false);
    });
    const timeStyle = "font-size: 0.78rem; color: #333; width: 2.1rem; font-variant-numeric: tabular-nums;";
    this.timeNow.style.cssText = timeStyle;
    this.timeNow.textContent = clock(0);
    const timeEnd = document.createElement("span");
    timeEnd.style.cssText = `${timeStyle} text-align: right;`;
    timeEnd.textContent = clock(CLIP_LENGTH);

    const [musicToggle, musicBox] = toggle("Music", true, (on) => actions.music(on));
    const [followToggle, followBox] = toggle("Camera follows", true, (on) => actions.follow(on));
    this.musicBox = musicBox;
    this.followBox = followBox;
    this.musicNote.style.cssText = "font-size: 0.75rem; color: #777; line-height: 1.3;";

    const hint = document.createElement("div");
    hint.style.cssText = `
      font-size: 0.78rem; color: #555; line-height: 1.4; padding: 0.45rem 0.55rem;
      background: #f2f7fc; border-radius: 0.3rem;
    `;
    hint.textContent = "Shift+drag on the map: pull the ice out, or push it back.";

    const film = document.createElement("a");
    film.href = `https://www.youtube.com/watch?v=${FILM_VIDEO_ID}`;
    film.target = "_blank";
    film.rel = "noopener";
    film.textContent = "Watch the film";
    film.style.cssText = "font-size: 0.8rem; color: #3392e0;";

    this.controls.style.cssText = "display: none; flex-direction: column; gap: 0.55rem;";
    this.controls.appendChild(row(this.playButton, replay));
    this.controls.appendChild(row(this.timeNow, tl, timeEnd));
    this.controls.appendChild(row(advance, recede));
    this.controls.appendChild(row(musicToggle, followToggle));
    this.controls.appendChild(this.musicNote);
    this.controls.appendChild(hint);
    this.controls.appendChild(film);

    this.root.appendChild(this.status);
    this.root.appendChild(this.controls);
    container.appendChild(this.root);
  }

  setLoading(done: number, total: number) {
    this.hexParts.forEach((p, k) => p.setAttribute("fill", k < done ? BLUE : "#dbe9f5"));
    if (this.loadingShown || this.loadingTimer) return;
    this.loadingTimer = window.setTimeout(() => {
      this.loadingShown = true;
      this.status.textContent = "";
      const [svg, parts] = loadingHexagon();
      this.hexParts = parts;
      const text = document.createElement("span");
      text.textContent = "Loading the ice age...";
      this.status.style.display = "flex";
      this.status.style.alignItems = "center";
      this.status.style.gap = "0.5rem";
      this.status.appendChild(svg);
      this.status.appendChild(text);
      this.setLoading(done, total);
    }, 300);
  }

  setReady() {
    clearTimeout(this.loadingTimer);
    this.status.style.display = "block";
    this.status.textContent = "The Saalian ice age, 150,000 years ago.";
    this.controls.style.display = "flex";
  }

  setError(message: string) {
    clearTimeout(this.loadingTimer);
    this.status.style.display = "block";
    this.status.innerHTML = "";
    const head = document.createElement("div");
    head.textContent = "The ice age could not load.";
    head.style.cssText = "color: #f44336; font-weight: bold;";
    const detail = document.createElement("div");
    detail.textContent = message;
    detail.style.cssText = "font-size: 0.75rem; color: #777;";
    this.status.appendChild(head);
    this.status.appendChild(detail);
  }

  setPlaying(playing: boolean) {
    this.playButton.textContent = playing ? "Pause" : "Play";
    this.playButton.style.background = playing ? "#ff9800" : "#4CAF50";
  }

  /** Where the default run is; byHand dims the bar while the ice is moved by hand. */
  setTime(tau: number, byHand: boolean) {
    if (!this.held) this.timeline.value = String(tau);
    const label = clock(tau);
    if (label !== this.shownTime) this.timeNow.textContent = this.shownTime = label;
    if (byHand !== this.byHand) {
      this.byHand = byHand;
      this.timeline.style.opacity = byHand ? "0.5" : "1";
      this.timeline.title = byHand ? "Drag to go back to the run" : "";
    }
  }

  setMusic(on: boolean, note: string) {
    this.musicBox.checked = on;
    this.musicNote.textContent = note;
  }

  setFollow(on: boolean) {
    this.followBox.checked = on;
  }

  setThumb(dataUrl: string) {
    this.thumb = dataUrl;
  }

  showCard() {
    if (this.card) return;
    const card = document.createElement("div");
    card.style.cssText = `
      position: absolute; right: calc(100% + 1.2rem); bottom: 0; transform: translate(0, 1rem);
      width: 21rem; padding: 1rem; background: rgba(255, 255, 255, 0.97);
      border: 2px solid ${BLUE}; border-radius: 1rem; box-shadow: 0 6px 28px rgba(0, 0, 0, 0.22);
      font-family: 'Arial', sans-serif; opacity: 0; box-sizing: border-box; text-align: left;
      display: flex; flex-direction: column; gap: 0.6rem;
    `;
    const close = document.createElement("button");
    close.textContent = "x";
    close.setAttribute("aria-label", "Close");
    close.style.cssText = `
      position: absolute; right: 0.5rem; top: 0.4rem; border: none; background: none;
      font-size: 1.1rem; color: #888; cursor: pointer;
    `;
    close.onclick = () => this.hideCard();
    const link = document.createElement("a");
    link.href = `https://www.youtube.com/watch?v=${FILM_VIDEO_ID}`;
    link.target = "_blank";
    link.rel = "noopener";
    const img = document.createElement("img");
    img.src = this.thumb;
    img.alt = FILM_TITLE;
    img.style.cssText = "width: 100%; aspect-ratio: 16 / 9; border-radius: 0.5rem; display: block;";
    link.appendChild(img);
    const title = document.createElement("div");
    title.textContent = FILM_TITLE;
    title.style.cssText = "font-size: 1rem; font-weight: bold; color: #222;";
    const sub = document.createElement("div");
    sub.textContent = "The short film this ice comes from, drawn in ink, to Mendelssohn's The Hebrides.";
    sub.style.cssText = "font-size: 0.82rem; color: #555; line-height: 1.35;";
    const watch = document.createElement("a");
    watch.href = link.href;
    watch.target = "_blank";
    watch.rel = "noopener";
    watch.textContent = "Watch on YouTube";
    watch.style.cssText = `
      display: block; text-align: center; padding: 0.65rem; border-radius: 0.5rem; background: ${BLUE};
      color: white; font-weight: bold; text-decoration: none; font-size: 0.95rem;
    `;
    const credits = document.createElement("div");
    credits.textContent =
      "Music: Mendelssohn, The Hebrides, Musopen Symphony Orchestra (public domain). Ice limits after Batchelor et al. (2019).";
    credits.style.cssText = "font-size: 0.7rem; color: #888; line-height: 1.3;";
    card.append(close, link, title, sub, watch, credits);
    this.anchor.appendChild(card);
    this.card = card;
  }

  /** Fades the card in on the run's own clock, so a frame-by-frame capture sees the same fade. */
  fadeCard(u: number) {
    if (!this.card) return;
    const e = Math.min(Math.max(u, 0), 1);
    const s = e * e * (3 - 2 * e);
    this.card.style.opacity = s.toFixed(3);
    this.card.style.transform = `translate(0, ${(1 - s).toFixed(3)}rem)`;
  }

  hideCard() {
    this.card?.remove();
    this.card = null;
  }

  dispose() {
    clearTimeout(this.loadingTimer);
    this.hideCard();
    this.root.remove();
  }
}
