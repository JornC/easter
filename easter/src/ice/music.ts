// The Hebrides clip through Web Audio. Its clock is what the ice follows while the music plays: the time being heard
// right now, not the time being decoded.

export class Music {
  private readonly ctx: AudioContext;
  private readonly buffer: AudioBuffer;
  private readonly gain: GainNode;
  private source: AudioBufferSourceNode | null = null;
  /** Context time at which clip time 0 plays. */
  private zero = 0;

  private constructor(ctx: AudioContext, buffer: AudioBuffer) {
    this.ctx = ctx;
    this.buffer = buffer;
    this.gain = ctx.createGain();
    this.gain.connect(ctx.destination);
  }

  static async create(ctx: AudioContext, bytes: Uint8Array): Promise<Music> {
    const copy = bytes.slice().buffer;
    const buffer = await ctx.decodeAudioData(copy);
    return new Music(ctx, buffer);
  }

  get duration(): number {
    return this.buffer.duration;
  }

  get playing(): boolean {
    return this.source !== null;
  }

  /** False until the browser lets the page make sound; resume() from a click then. */
  get allowed(): boolean {
    return this.ctx.state === "running";
  }

  resume(): Promise<void> {
    return this.ctx.resume();
  }

  play(tau: number) {
    this.stop();
    if (tau >= this.buffer.duration) return;
    const at = this.ctx.currentTime + 0.06;
    const source = this.ctx.createBufferSource();
    source.buffer = this.buffer;
    source.connect(this.gain);
    this.gain.gain.cancelScheduledValues(at);
    this.gain.gain.setValueAtTime(tau > 0.05 ? 0 : 1, at);
    this.gain.gain.linearRampToValueAtTime(1, at + 0.12);
    source.start(at, Math.max(0, tau));
    source.onended = () => {
      if (this.source === source) this.source = null;
    };
    this.source = source;
    this.zero = at - Math.max(0, tau);
  }

  stop() {
    const source = this.source;
    if (!source) return;
    this.source = null;
    const at = this.ctx.currentTime;
    this.gain.gain.cancelScheduledValues(at);
    this.gain.gain.setValueAtTime(this.gain.gain.value, at);
    this.gain.gain.linearRampToValueAtTime(0, at + 0.08);
    source.stop(at + 0.1);
  }

  /** Clip time being heard now. */
  tau(): number {
    const ts = this.ctx.getOutputTimestamp();
    const heard =
      ts.performanceTime && ts.contextTime !== undefined
        ? ts.contextTime + (performance.now() - ts.performanceTime) / 1000
        : this.ctx.currentTime - this.ctx.baseLatency;
    return heard - this.zero;
  }

  dispose() {
    this.stop();
    void this.ctx.close();
  }
}
