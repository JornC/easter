import { loadAssets } from "./assets";
import { buildBounds, decodeFields, IceFields, LevelBounds, valuesAt, Values } from "./fields";
import { Music } from "./music";
import { MapLayers } from "./layers";
import { IceRenderer, hash2, Scene } from "./render";
import {
  ADVANCE_RATE,
  ADVANCE_START,
  camera,
  CLIP_LENGTH,
  FILM_FULL,
  FILM_LAKES,
  RETREAT_RATE,
  RETREAT_START,
  Run,
  TAU_CARD,
  TAU_FULL,
} from "./sequence";
import { DT, HISTORY, newOp, Op, OpKind, pointState, PointState, prune, SUB } from "./state";
import { IcePanel } from "./ui";

declare const ol: any;

type Drive = null | "advance" | "recede" | "drag";

interface Loaded {
  fields: IceFields;
  bounds: LevelBounds[];
  music: Uint8Array;
  thumb: string;
}

let loaded: Promise<Loaded> | null = null;

function load(onProgress: (done: number, total: number) => void): Promise<Loaded> {
  const assets = loadAssets(onProgress);
  if (!loaded) {
    loaded = assets
      .then(async (a) => {
        const fields = await decodeFields(a.fields);
        return { fields, bounds: buildBounds(fields), music: a.music, thumb: a.thumb };
      })
      .catch((e) => {
        loaded = null;
        throw e;
      });
  }
  return loaded;
}

/** The melt threshold of the default run before the retreat, just below the first departure. */
const MELT_IDLE = RETREAT_START;
/** The picture reaches the screen about a frame after it is drawn: draw what will be heard by then. */
const PICTURE_LATE = 0.017;
/** Film seconds the arrival time under the cursor must move before a drag picks or turns its direction. */
const DRAG_DEADBAND = 1;
/** Above the calculator's own layers; the nature areas go one higher. */
const ICE_Z_INDEX = 50;
/** Seconds between stars on the ice, about. */
const TWINKLE = 0.33;

/** The Saalian ice sheet on the map: the default run to the music, or pulled about by hand. */
export class IceAge {
  private readonly map: any;
  private readonly panel: IcePanel;
  private readonly saved: { center: number[]; resolution: number };
  private readonly unlisten: (() => void)[] = [];
  private readonly ctx: AudioContext | null;
  private data: Loaded | null = null;
  private renderer: IceRenderer | null = null;
  private run: Run | null = null;
  private layer: any = null;
  private layers: MapLayers;
  private interaction: any = null;
  private music: Music | null = null;
  private raf = 0;
  private disposed = false;
  private virtual: number | null = null;
  /** Capture runs without sound; the music is added to the video afterwards. */
  private silent = false;
  private lastNow = 0;
  /** Clip time of the last picture of the default run; NaN after moving the ice by hand. */
  private drawnTau = NaN;

  private mode: "show" | "manual" = "show";
  private tau = 0;
  private playing = true;
  /** The bar is held: the run waits at its thumb. */
  private scrubbing = false;
  /** Whether the run plays on once the bar is let go. */
  private resume = false;
  private musicOn = true;
  private follow = true;
  private base = { now: 0, tau: 0 };
  private cardShown = false;

  private readonly showGrow = newOp("grow", ADVANCE_START);
  private readonly showMelt = newOp("melt", MELT_IDLE);
  private ops: Op[] = [this.showGrow, this.showMelt];
  private readonly history = new Map<Op, number[]>();
  private drive: Drive = null;
  private target = 0;
  private dragIntent: OpKind | null = null;
  private dragRef = 0;
  private dragTarget = { grow: 0, melt: 0 };

  private readonly v: Values = { final: 0, arrive: 0, depart: 0, lake: 0, wet: 0 };
  private readonly ps: PointState = { ice: false, melted: false, age: 0, lakeAge: -1 };

  constructor(map: any, container: HTMLElement) {
    this.map = map;
    const view = map.getView();
    this.saved = { center: view.getCenter().slice(), resolution: view.getResolution() };
    this.layers = new MapLayers(map, ICE_Z_INDEX);
    // Made while the activating click is still being handled, so the browser lets it play.
    this.ctx = typeof AudioContext === "undefined" ? null : new AudioContext();
    this.panel = new IcePanel(container, {
      playPause: () => this.playPause(),
      replay: () => this.replay(),
      advance: () => this.startDrive("advance"),
      recede: () => this.startDrive("recede"),
      seek: (t, held) => this.seek(t, held),
      music: (on) => this.setMusic(on),
      follow: (on) => this.setFollow(on),
    });
    (window as any).__MAP_GAME_ICE__ = this;
    load((done, total) => this.panel.setLoading(done, total)).then(
      (data) => this.start(data),
      (e) => {
        if (!this.disposed) this.panel.setError(e instanceof Error ? e.message : String(e));
      },
    );
  }

  now(): number {
    return this.virtual ?? performance.now() / 1000;
  }

  private async start(data: Loaded) {
    if (this.disposed) return;
    this.data = data;
    this.panel.setThumb(data.thumb);
    if (this.ctx) {
      try {
        this.music = await Music.create(this.ctx, data.music);
      } catch (e) {
        this.panel.setError(`The music could not be decoded: ${e instanceof Error ? e.message : e}`);
        return;
      }
    }
    if (this.disposed) return;
    try {
      this.renderer = new IceRenderer(data.fields, data.bounds);
    } catch (e) {
      this.panel.setError(e instanceof Error ? e.message : String(e));
      return;
    }
    this.run = new Run(data.fields.steps, data.fields.loud);
    this.layer = new ol.layer.Layer({
      render: (frameState: any) => this.renderer!.render(frameState, this.scene()),
      zIndex: ICE_Z_INDEX,
    });
    this.map.addLayer(this.layer);
    this.addInteraction();
    this.watchUserView();
    this.watchFirstClick();
    this.panel.setReady();
    this.restartShow();
    this.loop();
  }

  private loop = () => {
    if (this.disposed || this.virtual !== null) return;
    this.frame();
    this.raf = requestAnimationFrame(this.loop);
  };

  private frame() {
    const now = this.now();
    const dt = Math.min(Math.max(now - this.lastNow, 0), 0.1);
    this.lastNow = now;
    if (this.mode === "show") this.frameShow(now);
    else this.frameManual(now, dt);
    this.panel.setTime(this.tau, this.mode === "manual");
    this.layers.fade((this.map.getView().getResolution() * this.map.getSize()[1]) / 1000);
    // Paused or at its end, the default run stands still: nothing new to draw.
    if (this.mode === "show" && this.tau === this.drawnTau) return;
    this.drawnTau = this.mode === "show" ? this.tau : NaN;
    this.map.render();
  }

  // The default run.

  private musicLeads(): boolean {
    return this.music !== null && !this.silent && this.musicOn && this.playing && this.mode === "show";
  }

  private frameShow(now: number) {
    if (this.playing) {
      this.tau = this.musicLeads() && this.music!.playing ? this.music!.tau() + PICTURE_LATE : this.base.tau + (now - this.base.now);
    }
    if (this.tau >= CLIP_LENGTH && this.playing) {
      this.tau = CLIP_LENGTH;
      this.playing = false;
      this.music?.stop();
      this.panel.setPlaying(false);
    }
    this.showOps(this.tau);
    if (this.follow) {
      const [x, y, h] = camera(this.tau);
      const view = this.map.getView();
      view.setCenter([x, y]);
      view.setResolution(h / this.map.getSize()[1]);
    }
    if (this.tau >= TAU_CARD) {
      if (!this.cardShown) {
        this.cardShown = true;
        this.panel.showCard();
      }
      this.panel.fadeCard((this.tau - TAU_CARD) / 1.6);
    } else if (this.cardShown) {
      this.cardShown = false;
      this.panel.hideCard();
    }
  }

  private showOps(tau: number) {
    for (let j = 0; j < HISTORY; j++) {
      this.showGrow.S[j] = this.run!.advance(tau - j * DT);
      this.showMelt.S[j] = this.run!.retreat(tau - j * DT);
    }
  }

  /** Clock or music in step with the current settings, from the current clip time. */
  private rebase() {
    this.base = { now: this.now(), tau: this.tau };
    if (this.musicLeads()) {
      if (this.music!.allowed) this.music!.play(this.tau);
    } else {
      this.music?.stop();
    }
    this.updateMusicNote();
  }

  private restartShow() {
    this.mode = "show";
    this.drive = null;
    this.tau = 0;
    this.playing = true;
    this.cardShown = false;
    this.panel.hideCard();
    this.ops = [this.showGrow, this.showMelt];
    this.history.clear();
    this.showOps(0);
    this.panel.setPlaying(true);
    this.rebase();
  }

  private replay() {
    this.musicOn = true;
    this.follow = true;
    this.panel.setFollow(true);
    this.restartShow();
  }

  private playPause() {
    if (this.mode === "show") {
      if (!this.playing && this.tau >= CLIP_LENGTH) {
        this.restartShow();
        return;
      }
      this.playing = !this.playing;
      this.rebase();
      this.panel.setPlaying(this.playing);
      return;
    }
    if (this.drive === "advance" || this.drive === "recede") {
      this.drive = null;
      this.panel.setPlaying(false);
    }
  }

  /** Moves the default run to clip time t, back from moving the ice by hand too. While the bar is held the run
   * waits there; let go, it plays on if it was playing, or had come to its end. */
  private seek(t: number, held: boolean) {
    if (!this.data) return;
    if (this.mode === "manual") {
      this.mode = "show";
      this.drive = null;
      this.ops = [this.showGrow, this.showMelt];
      this.history.clear();
      this.resume = true;
    } else if (!this.scrubbing) {
      if (!held && Math.abs(t - this.tau) < 0.15) return;
      this.resume = this.playing || this.tau >= CLIP_LENGTH;
    }
    this.tau = Math.min(Math.max(t, 0), CLIP_LENGTH);
    this.showOps(this.tau);
    if (held) {
      this.scrubbing = true;
      this.playing = false;
      this.music?.stop();
      return;
    }
    this.scrubbing = false;
    this.playing = this.resume && this.tau < CLIP_LENGTH;
    this.panel.setPlaying(this.playing);
    this.rebase();
  }

  private setMusic(on: boolean) {
    this.musicOn = on;
    if (this.mode === "show") this.rebase();
    this.updateMusicNote();
  }

  private setFollow(on: boolean) {
    this.follow = on;
    this.panel.setFollow(on);
  }

  private updateMusicNote() {
    let note = "";
    if (this.musicOn) {
      if (this.mode === "manual") note = "Music plays with the default run: drag the bar or press Replay.";
      else if (this.music && !this.music.allowed && !this.silent) note = "Click anywhere on the page to let the music play.";
    }
    this.panel.setMusic(this.musicOn, note);
  }

  // By hand.

  private toManual() {
    if (this.mode === "manual") return;
    const now = this.now();
    this.mode = "manual";
    this.playing = false;
    this.music?.stop();
    this.panel.setPlaying(false);
    this.history.clear();
    const ops: Op[] = [];
    for (const show of [this.showGrow, this.showMelt]) {
      if (show.kind === "melt" && show.S[0] <= MELT_IDLE) continue;
      const op = newOp(show.kind, show.S[HISTORY - 1]);
      op.S.set(show.S);
      const h: number[] = [];
      for (let j = HISTORY - 1; j >= 0; j--) h.push(now - j * DT, show.S[j]);
      this.history.set(op, h);
      ops.push(op);
    }
    this.ops = ops;
    this.updateMusicNote();
  }

  /** The newest operation of a kind, starting a new one where nothing would change yet. */
  private opOf(kind: OpKind): Op {
    const newest = this.ops[this.ops.length - 1];
    if (newest && newest.kind === kind) return newest;
    const op = newOp(kind, this.startOf(kind));
    this.ops.push(op);
    this.history.set(op, [this.now(), op.start]);
    return op;
  }

  /** Just below the first point a new operation of the kind would change. */
  private startOf(kind: OpKind): number {
    const f = this.data!.fields;
    let best = Infinity;
    for (let i = 0; i < f.final.length; i++) {
      if (f.final[i] <= 0) continue;
      const s = pointState(this.ops, this.ops.length, f.arrive[i], f.depart[i], f.wet[i], f.final[i], this.ps);
      if (kind === "grow" && !s.ice) best = Math.min(best, f.arrive[i]);
      if (kind === "melt" && s.ice) best = Math.min(best, f.depart[i]);
      if (kind === "melt" && s.melted && s.lakeAge < 0 && f.lake[i] > 0) best = Math.min(best, f.wet[i]);
    }
    if (best === Infinity) return kind === "grow" ? FILM_FULL : FILM_LAKES;
    return best - 0.05;
  }

  private startDrive(drive: "advance" | "recede") {
    if (!this.data) return;
    this.toManual();
    this.drive = drive;
    const op = this.opOf(drive === "advance" ? "grow" : "melt");
    this.target = drive === "advance" ? FILM_FULL : FILM_LAKES;
    if (op.S[0] >= this.target) this.drive = null;
    this.panel.setPlaying(this.drive !== null);
  }

  private frameManual(now: number, dt: number) {
    const newest = this.ops[this.ops.length - 1];
    if (newest && this.drive) {
      const h = this.history.get(newest)!;
      let s = h[h.length - 1];
      if (this.drive === "drag") {
        const target = this.dragTarget[newest.kind];
        const cap = (newest.kind === "grow" ? 30 : 7.5) * dt;
        if (target > s) s += Math.min((target - s) * (1 - Math.exp(-dt / 0.3)) + 0.02 * cap, cap, target - s);
      } else {
        const rate = newest.kind === "grow" ? ADVANCE_RATE : RETREAT_RATE;
        s = Math.min(s + rate * dt, this.target);
        if (s >= this.target) {
          this.drive = null;
          this.panel.setPlaying(false);
        }
      }
      h.push(now, s);
    }
    for (const op of this.ops) {
      const h = this.history.get(op)!;
      while (h.length > 4 && h[2] < now - (HISTORY + SUB) * DT) h.splice(0, 2);
      for (let j = 0; j < HISTORY; j++) op.S[j] = sampleAt(h, now - j * DT, op.start);
    }
    const before = this.ops.length;
    prune(this.ops);
    if (this.ops.length !== before) {
      for (const op of [...this.history.keys()]) if (!this.ops.includes(op)) this.history.delete(op);
    }
  }

  private addInteraction() {
    const shift = ol.events.condition.shiftKeyOnly;
    this.interaction = new ol.interaction.Pointer({
      handleDownEvent: (e: any) => {
        if (!shift(e) || !this.data) return false;
        this.toManual();
        this.drive = "drag";
        this.dragIntent = null;
        this.dragTarget = { grow: -Infinity, melt: -Infinity };
        this.dragRef = this.valuesAt(e.coordinate).arrive;
        this.setFollow(false);
        return true;
      },
      handleDragEvent: (e: any) => this.drag(e.coordinate),
      handleUpEvent: () => {
        this.drive = null;
        return false;
      },
    });
    this.map.addInteraction(this.interaction);
  }

  private valuesAt(c: number[]): Values {
    return valuesAt(this.data!.fields, c[0], c[1], this.v);
  }

  /** The edge follows the cursor: pulled outward it grows in the film's advance order, pushed back it melts in the
   * film's retreat order. Which way the user pulls shows in the arrival time under the cursor. */
  private drag(c: number[]) {
    const v = this.valuesAt(c);
    const a = v.arrive;
    if (this.dragIntent === null) {
      if (a > this.dragRef + DRAG_DEADBAND) this.dragIntent = "grow";
      else if (a < this.dragRef - DRAG_DEADBAND) this.dragIntent = "melt";
      else return;
      this.dragRef = a;
    } else if (this.dragIntent === "grow") {
      if (a < this.dragRef - DRAG_DEADBAND) {
        this.dragIntent = "melt";
        this.dragRef = a;
      } else this.dragRef = Math.max(this.dragRef, a);
    } else if (a > this.dragRef + DRAG_DEADBAND) {
      this.dragIntent = "grow";
      this.dragRef = a;
    } else this.dragRef = Math.min(this.dragRef, a);
    const op = this.opOf(this.dragIntent);
    if (this.dragIntent === "grow") this.dragTarget.grow = Math.max(op.S[0], Math.min(a + 0.3, FILM_FULL));
    else {
      const key = v.lake > 0 ? Math.max(v.depart, v.wet) : v.depart;
      this.dragTarget.melt = Math.max(op.S[0], Math.min(key + 0.2, FILM_LAKES));
    }
  }

  /** Browsers hold sound back until the page is clicked; the run goes on meanwhile and the music joins in step. */
  private watchFirstClick() {
    const click = () => {
      if (!this.music || this.music.allowed) return;
      this.music.resume().then(() => {
        if (!this.disposed) this.rebase();
      });
    };
    document.addEventListener("pointerdown", click, true);
    this.unlisten.push(() => document.removeEventListener("pointerdown", click, true));
  }

  private watchUserView() {
    const viewport: HTMLElement = this.map.getViewport();
    const off = (e: Event) => {
      if ((e as PointerEvent).shiftKey) return;
      if (this.follow) this.setFollow(false);
    };
    viewport.addEventListener("pointerdown", off);
    viewport.addEventListener("wheel", off, { passive: true });
    this.unlisten.push(() => {
      viewport.removeEventListener("pointerdown", off);
      viewport.removeEventListener("wheel", off);
    });
  }

  private scene(): Scene {
    const now = this.now();
    const grow = [...this.ops].reverse().find((o) => o.kind === "grow");
    const melt = [...this.ops].reverse().find((o) => o.kind === "melt");
    // A faint cold light over the map as the ice comes, gone soon after it breaks back
    const g = Math.min(Math.max(((grow?.S[0] ?? 106) - 106) / 64, 0), 1);
    const m = Math.min(Math.max(((melt?.S[0] ?? MELT_IDLE) - 256.7) / 6, 0), 1);
    const wash = 0.08 * g * g * (3 - 2 * g) * (1 - m * m * (3 - 2 * m));
    const show = this.mode === "show";
    const beat = show ? this.tau : now;
    // Stars come at uneven times, never on the notes; with the music they are as many and as big as it is loud.
    const k = Math.floor(beat / TWINKLE);
    const twinkles: [number, number][] = [];
    for (let i = k - 3; i <= k; i++) {
      const t = (i + 0.5 * hash2(i, 98)) * TWINKLE;
      twinkles.push([t, show ? this.run!.glow(t) : 0.5 + 0.5 * hash2(i, 99)]);
    }
    if (show) {
      const glow = this.run!.glow(beat);
      return { ops: this.ops, beat, twinkles, glow, frontUntil: TAU_FULL, sweeps: this.sweeps, wash };
    }
    const s = Math.floor(now / 9) * 9;
    return { ops: this.ops, beat, twinkles, glow: 0.6, frontUntil: Infinity, sweeps: [s - 9, s], wash };
  }

  private get sweeps(): number[] {
    return this.data!.fields.peaks;
  }

  // Frame-by-frame capture: the page runs on a clock set from outside, without sound.

  capture() {
    this.virtual = 0;
    this.lastNow = 0;
    cancelAnimationFrame(this.raf);
    this.silent = true;
    this.restartShow();
  }

  get stats(): { drawn: number; ms: number } {
    return { drawn: this.renderer?.drawn ?? 0, ms: this.renderer?.ms ?? 0 };
  }

  /** Moves the capture clock to t seconds and resolves once the map, tiles included, has drawn that moment. */
  step(t: number): Promise<void> {
    this.virtual = t;
    this.frame();
    return new Promise((resolve) => {
      this.map.once("rendercomplete", () => resolve());
      this.map.render();
    });
  }

  get clipTime(): number {
    return this.tau;
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.music?.dispose();
    if (!this.music) void this.ctx?.close();
    if (this.layer) this.map.removeLayer(this.layer);
    this.renderer?.dispose();
    this.layers.restore();
    if (this.interaction) this.map.removeInteraction(this.interaction);
    this.unlisten.forEach((u) => u());
    this.panel.dispose();
    if ((window as any).__MAP_GAME_ICE__ === this) delete (window as any).__MAP_GAME_ICE__;
    this.map.getView().animate({ center: this.saved.center, resolution: this.saved.resolution, duration: 900 });
  }
}

/** A threshold's value at time t from its [t, s, t, s, ...] history. */
function sampleAt(h: number[], t: number, start: number): number {
  if (t < h[0]) return start;
  for (let i = h.length - 2; i >= 0; i -= 2) {
    if (h[i] <= t) {
      if (i + 2 >= h.length) return h[i + 1];
      const u = (t - h[i]) / (h[i + 2] - h[i] || 1);
      return h[i + 1] + (h[i + 3] - h[i + 1]) * u;
    }
  }
  return start;
}
