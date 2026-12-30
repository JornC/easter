// The ice drawn with WebGL. Every hexagon is one instance of a quad and its shader draws what the canvas tiles held:
// fill, bevel, highlight, outline, flash and glint. Ice and lakes each go to a texture first, so that overlapping
// hexagons do not add up, then onto the canvas in one pass with the wash and the light sweeps.

/** Ice from the fresh edge (white) to deep inside the sheet (blue). */
const ICE = [
  [236, 245, 252],
  [226, 239, 250],
  [214, 232, 247],
  [201, 224, 243],
  [188, 215, 239],
  [175, 206, 235],
];
export const SHADES = ICE.length;

/** Outline blues, from a light cyan to a deeper blue. */
const EDGE = [
  [104, 184, 230],
  [84, 162, 220],
  [70, 140, 208],
  [72, 120, 198],
];
export const EDGES = EDGE.length;

/**
 * Floats per hexagon: centre x and y in device pixels from the canvas centre, the radius it is drawn at and the radius
 * its lines are sized for; kind, shade, hue and one unused; the alphas of fill (fresh water for a lake), outline,
 * flash and glint.
 */
export const STRIDE = 12;
/** Floats per star: centre x and y in device pixels from the top left, size, alpha. */
export const STAR_STRIDE = 4;
/** Light sweeps drawn at once at most. */
export const SWEEPS = 4;

const HEX_VS = `#version 300 es
layout(location = 0) in vec2 a_corner;
layout(location = 1) in vec4 a_geo;
layout(location = 2) in vec4 a_look;
layout(location = 3) in vec4 a_alpha;
uniform vec2 u_size;
uniform vec2 u_rot;
uniform float u_unit;
out vec2 v_q;
flat out vec4 v_look;
flat out vec4 v_alpha;
flat out float v_T;
flat out float v_k;
void main() {
  float k = a_geo.z / a_geo.w;
  float pad = u_unit + 1.5;
  vec2 local = a_corner * vec2(a_geo.z + pad, 0.8660254 * a_geo.z + pad);
  vec2 p = a_geo.xy + local;
  vec2 s = vec2(u_rot.x * p.x - u_rot.y * p.y, u_rot.y * p.x + u_rot.x * p.y) + 0.5 * u_size;
  gl_Position = vec4(2.0 * s.x / u_size.x - 1.0, 1.0 - 2.0 * s.y / u_size.y, 0.0, 1.0);
  v_q = local / k;
  v_look = a_look;
  v_alpha = a_alpha;
  v_T = a_geo.w;
  v_k = k;
}`;

const HEX_FS = `#version 300 es
precision highp float;
in vec2 v_q;
flat in vec4 v_look;
flat in vec4 v_alpha;
flat in float v_T;
flat in float v_k;
uniform vec3 u_ice[${SHADES}];
uniform vec3 u_edge[${EDGES}];
uniform float u_unit;
out vec4 o;

// Distance to a flat-top hexagon of circumradius R, negative inside.
float hexd(vec2 p, float R) {
  const vec3 k = vec3(-0.8660254, 0.5, 0.5773503);
  float r = 0.8660254 * R;
  p = abs(p);
  p -= 2.0 * min(dot(k.xy, p), 0.0) * k.xy;
  p -= vec2(clamp(p.x, -k.z * r, k.z * r), r);
  return length(p) * sign(p.y);
}
float fill(float d) { return clamp(0.5 - d * v_k, 0.0, 1.0); }
float line(float d, float w) {
  d = abs(d) * v_k;
  w *= 0.5 * v_k;
  return clamp(min(0.5, d + w) - max(-0.5, d - w), 0.0, 1.0);
}
vec4 pm(vec3 c, float a) { return vec4(c * a, a); }
vec4 ov(vec4 dst, vec4 src) { return src + dst * (1.0 - src.a); }

vec4 iceTile(vec2 q, float T, float dh, int shade) {
  vec3 col = u_ice[shade];
  float t = clamp((q.x + q.y) / (4.0 * T) + 0.5, 0.0, 1.0);
  vec4 c = pm(mix(min(col * 1.03, vec3(1.0)), col * 0.965, t), fill(dh));
  if (T >= 4.0) {
    float ring = max(fill(dh) - fill(hexd(q, T * (T > 30.0 ? 0.86 : 0.74))), 0.0);
    vec2 m = vec2(q.x, -q.y);
    float up = clamp(0.5 + dot(m, vec2(-0.8660254, 0.5)) * v_k, 0.0, 1.0) * clamp(0.5 + m.y * v_k, 0.0, 1.0);
    float down = clamp(0.5 + dot(m, vec2(0.8660254, -0.5)) * v_k, 0.0, 1.0) * clamp(0.5 - m.y * v_k, 0.0, 1.0);
    c = ov(c, pm(vec3(1.0), 0.55 * ring * up));
    c = ov(c, pm(vec3(40.0, 92.0, 140.0) / 255.0, 0.09 * ring * down));
  }
  if (T >= 9.0) {
    float r = length(q - vec2(-0.32, -0.36) * T) / (0.5 * T);
    c = ov(c, pm(vec3(1.0), 0.5 * clamp(1.0 - r, 0.0, 1.0) * fill(hexd(q, 0.9 * T))));
  }
  return c;
}

vec4 plain(vec2 q, float T, float dh, vec3 body, vec4 rim) {
  vec4 c = pm(body, fill(dh));
  if (T >= 3.0) c = ov(c, pm(rim.rgb, rim.a * line(hexd(q, T - 0.3 * u_unit), 0.8 * u_unit)));
  return c;
}

void main() {
  int kind = int(v_look.x + 0.5);
  vec2 q = v_q;
  float T = v_T;
  float dh = hexd(q, T);
  vec4 c;
  if (kind == 3) {
    c = plain(q, T, dh, vec3(22.0, 127.0, 181.0) / 255.0, vec4(137.0, 213.0, 239.0, 0.22 * 255.0) / 255.0);
    if (v_alpha.x > 0.0) c = ov(c, plain(q, T, dh, vec3(118.0, 212.0, 246.0) / 255.0, vec4(220.0, 246.0, 255.0, 0.8 * 255.0) / 255.0) * v_alpha.x);
  } else if (kind == 2) {
    c = pm(vec3(214.0, 238.0, 252.0) / 255.0, fill(dh)) * v_alpha.x;
  } else {
    c = vec4(0.0);
    if (kind == 1) c = pm(mix(vec3(1.0), vec3(232.0, 244.0, 252.0) / 255.0, clamp(length(q) / T, 0.0, 1.0)), fill(dh));
    c = ov(c, iceTile(q, T, dh, int(v_look.y + 0.5)) * v_alpha.x);
    c = ov(c, pm(u_edge[int(v_look.z + 0.5)], v_alpha.y * line(dh, min(0.6 + T * 0.03, 1.8) * u_unit)));
    if (v_alpha.z > 0.0) c = ov(c, pm(vec3(1.0), v_alpha.z * fill(dh)));
    if (v_alpha.w > 0.0) c = ov(c, pm(vec3(1.0), v_alpha.w * fill(hexd(q, 0.62 * T))));
  }
  o = c;
}`;

const SCREEN_VS = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const SCREEN_FS = `#version 300 es
precision highp float;
uniform sampler2D u_lakes;
uniform sampler2D u_ice;
uniform vec2 u_size;
uniform float u_wash;
uniform float u_lakeAlpha;
uniform vec4 u_sweep[${SWEEPS}];
uniform float u_sweepAlpha[${SWEEPS}];
out vec4 o;
void main() {
  vec2 uv = gl_FragCoord.xy / u_size;
  vec4 c = vec4(vec3(169.0, 218.0, 250.0) / 255.0 * u_wash, u_wash);
  c = texture(u_lakes, uv) * u_lakeAlpha + c * (1.0 - texture(u_lakes, uv).a * u_lakeAlpha);
  vec4 ice = texture(u_ice, uv);
  vec2 s = vec2(gl_FragCoord.x, u_size.y - gl_FragCoord.y);
  for (int i = 0; i < ${SWEEPS}; i++) {
    vec4 g = u_sweep[i];
    float t = clamp(dot(s - g.xy, g.zw) / dot(g.zw, g.zw), 0.0, 1.0);
    float a = u_sweepAlpha[i] * (1.0 - abs(2.0 * t - 1.0));
    ice = vec4(vec3(a * ice.a) + ice.rgb * (1.0 - a), ice.a);
  }
  o = ice * 0.95 + c * (1.0 - ice.a * 0.95);
}`;

const STAR_VS = `#version 300 es
layout(location = 0) in vec2 a_corner;
layout(location = 1) in vec4 a_star;
uniform vec2 u_size;
out vec2 v_uv;
flat out float v_alpha;
void main() {
  vec2 s = a_star.xy + a_corner * a_star.z * ${(64 / 60).toFixed(6)};
  gl_Position = vec4(2.0 * s.x / u_size.x - 1.0, 1.0 - 2.0 * s.y / u_size.y, 0.0, 1.0);
  v_uv = 0.5 + 0.5 * a_corner;
  v_alpha = a_star.w;
}`;

const STAR_FS = `#version 300 es
precision highp float;
uniform sampler2D u_star;
in vec2 v_uv;
flat in float v_alpha;
out vec4 o;
void main() { o = texture(u_star, v_uv) * v_alpha; }`;

/** A glint star at full strength, centred, with its tips 60 px out on a 128 px canvas. */
function starImage(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const ctx = c.getContext("2d")!;
  const x = 64;
  const y = 64;
  const size = 60;
  const g = ctx.createRadialGradient(x, y, 0, x, y, size * 0.9);
  g.addColorStop(0, "rgba(255,255,255,0.9)");
  g.addColorStop(0.25, "rgba(220,240,255,0.35)");
  g.addColorStop(1, "rgba(200,230,255,0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, size * 0.9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "white";
  ctx.beginPath();
  const w = size * 0.09;
  ctx.moveTo(x, y - size);
  ctx.quadraticCurveTo(x + w, y - w, x + size, y);
  ctx.quadraticCurveTo(x + w, y + w, x, y + size);
  ctx.quadraticCurveTo(x - w, y + w, x - size, y);
  ctx.quadraticCurveTo(x - w, y - w, x, y - size);
  ctx.fill();
  return c;
}

interface Target {
  texture: WebGLTexture;
  frame: WebGLFramebuffer;
}

export interface Frame {
  width: number;
  height: number;
  rotation: number;
  unit: number;
  ice: Float32Array;
  iceCount: number;
  lakes: Float32Array;
  lakeCount: number;
  stars: Float32Array;
  starCount: number;
  wash: number;
  lakeAlpha: number;
  /** Per sweep: start x, y and the run to its end in device pixels, then its alpha. */
  sweeps: number[][];
}

export class IceGL {
  readonly canvas: HTMLCanvasElement;
  private gl!: WebGL2RenderingContext;
  private hex!: WebGLProgram;
  private screen!: WebGLProgram;
  private star!: WebGLProgram;
  private hexVao!: WebGLVertexArrayObject;
  private starVao!: WebGLVertexArrayObject;
  private hexBuffer!: WebGLBuffer;
  private starBuffer!: WebGLBuffer;
  private starTexture!: WebGLTexture;
  private iceTarget: Target | null = null;
  private lakeTarget: Target | null = null;
  private width = 0;
  private height = 0;
  private readonly uniforms = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();

  constructor() {
    this.canvas = document.createElement("canvas");
    this.canvas.addEventListener("webglcontextlost", (e) => e.preventDefault());
    this.canvas.addEventListener("webglcontextrestored", () => this.init());
    this.init();
  }

  private init() {
    const gl = this.canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
    if (!gl) throw new Error("The ice is drawn with WebGL2, which this browser has turned off.");
    this.gl = gl;
    this.uniforms.clear();
    this.iceTarget = this.lakeTarget = null;
    this.width = this.height = 0;
    this.hex = this.program(HEX_VS, HEX_FS);
    this.screen = this.program(SCREEN_VS, SCREEN_FS);
    this.star = this.program(STAR_VS, STAR_FS);
    gl.useProgram(this.hex);
    gl.uniform3fv(this.uniform(this.hex, "u_ice"), ICE.flat().map((v) => v / 255));
    gl.uniform3fv(this.uniform(this.hex, "u_edge"), EDGE.flat().map((v) => v / 255));
    gl.useProgram(this.screen);
    gl.uniform1i(this.uniform(this.screen, "u_lakes"), 0);
    gl.uniform1i(this.uniform(this.screen, "u_ice"), 1);
    gl.useProgram(this.star);
    gl.uniform1i(this.uniform(this.star, "u_star"), 0);

    const corners = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    this.hexBuffer = gl.createBuffer()!;
    this.starBuffer = gl.createBuffer()!;
    this.hexVao = this.vao(corners, this.hexBuffer, [4, 4, 4]);
    this.starVao = this.vao(corners, this.starBuffer, [4]);

    this.starTexture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.starTexture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, starImage());
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  private program(vs: string, fs: string): WebGLProgram {
    const gl = this.gl;
    const p = gl.createProgram()!;
    for (const [type, src] of [
      [gl.VERTEX_SHADER, vs],
      [gl.FRAGMENT_SHADER, fs],
    ] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`Ice shader: ${gl.getShaderInfoLog(s)}`);
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`Ice shader: ${gl.getProgramInfoLog(p)}`);
    return p;
  }

  private uniform(p: WebGLProgram, name: string): WebGLUniformLocation | null {
    let m = this.uniforms.get(p);
    if (!m) this.uniforms.set(p, (m = new Map()));
    if (!m.has(name)) m.set(name, this.gl.getUniformLocation(p, name));
    return m.get(name)!;
  }

  /** A quad's corners at location 0 and per-instance vec4 attributes from location 1 on. */
  private vao(corners: WebGLBuffer, instances: WebGLBuffer, sizes: number[]): WebGLVertexArrayObject {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, instances);
    const stride = sizes.reduce((a, b) => a + b, 0) * 4;
    let offset = 0;
    sizes.forEach((size, i) => {
      gl.enableVertexAttribArray(i + 1);
      gl.vertexAttribPointer(i + 1, size, gl.FLOAT, false, stride, offset);
      gl.vertexAttribDivisor(i + 1, 1);
      offset += size * 4;
    });
    gl.bindVertexArray(null);
    return vao;
  }

  private target(old: Target | null, width: number, height: number): Target {
    const gl = this.gl;
    if (old) {
      gl.deleteTexture(old.texture);
      gl.deleteFramebuffer(old.frame);
    }
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const frame = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    return { texture, frame };
  }

  draw(f: Frame) {
    const gl = this.gl;
    if (gl.isContextLost()) return;
    if (this.canvas.width !== f.width || this.canvas.height !== f.height) {
      this.canvas.width = f.width;
      this.canvas.height = f.height;
    }
    if (this.width !== f.width || this.height !== f.height || !this.iceTarget || !this.lakeTarget) {
      this.width = f.width;
      this.height = f.height;
      this.iceTarget = this.target(this.iceTarget, f.width, f.height);
      this.lakeTarget = this.target(this.lakeTarget, f.width, f.height);
    }
    gl.viewport(0, 0, f.width, f.height);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    gl.useProgram(this.hex);
    gl.uniform2f(this.uniform(this.hex, "u_size"), f.width, f.height);
    gl.uniform2f(this.uniform(this.hex, "u_rot"), Math.cos(f.rotation), Math.sin(f.rotation));
    gl.uniform1f(this.uniform(this.hex, "u_unit"), f.unit);
    gl.bindVertexArray(this.hexVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.hexBuffer);
    for (const [target, data, n] of [
      [this.lakeTarget, f.lakes, f.lakeCount],
      [this.iceTarget, f.ice, f.iceCount],
    ] as const) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.frame);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (n === 0) continue;
      gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, n * STRIDE), gl.STREAM_DRAW);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.BLEND);
    gl.useProgram(this.screen);
    gl.uniform2f(this.uniform(this.screen, "u_size"), f.width, f.height);
    gl.uniform1f(this.uniform(this.screen, "u_wash"), f.wash);
    gl.uniform1f(this.uniform(this.screen, "u_lakeAlpha"), f.lakeAlpha);
    const sweep = new Float32Array(4 * SWEEPS);
    const sweepAlpha = new Float32Array(SWEEPS);
    f.sweeps.slice(0, SWEEPS).forEach((s, i) => {
      sweep.set(s.slice(0, 4), 4 * i);
      sweepAlpha[i] = s[4];
    });
    for (let i = f.sweeps.length; i < SWEEPS; i++) sweep[4 * i + 2] = 1;
    gl.uniform4fv(this.uniform(this.screen, "u_sweep"), sweep);
    gl.uniform1fv(this.uniform(this.screen, "u_sweepAlpha"), sweepAlpha);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.lakeTarget.texture);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.iceTarget.texture);
    gl.bindVertexArray(null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    if (f.starCount > 0) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(this.star);
      gl.uniform2f(this.uniform(this.star, "u_size"), f.width, f.height);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.starTexture);
      gl.bindVertexArray(this.starVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.starBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, f.stars.subarray(0, f.starCount * STAR_STRIDE), gl.STREAM_DRAW);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, f.starCount);
    }
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
  }

  /** Browsers keep only a few WebGL contexts and drop the oldest, which could be one of the calculator's. */
  dispose() {
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
