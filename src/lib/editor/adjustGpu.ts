// Runs the color adjustments (adjust.ts) on a whole picture. The graphics chip does it, so a
// slider stays smooth on a 5K picture; without one it's done a pixel at a time.

import { applySteps, MAX_STEPS, sharpen, SHARPEST, type Step } from "./adjust";
import { free } from "./canvasStore";

/** The furthest sharpening looks, in pixels. */
const REACH = 3;
/** The longest side of what's done at once: a tall scrolling capture takes several. */
const TILE = 8192;

const VERTEX = `attribute vec2 p; varying vec2 at;
void main() { at = vec2(p.x, 1.0 - p.y); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
const FRAGMENT = `precision highp float;
varying vec2 at; uniform sampler2D pic; uniform int count; uniform vec2 dot; uniform float crisp;
uniform mat3 mixes[${MAX_STEPS}]; uniform vec2 rest[${MAX_STEPS}];
// How far a pixel is from one around it, which counts less the more see-through it is.
vec3 off(vec3 c, vec2 by) { vec4 n = texture2D(pic, at + by * dot); return (c - n.rgb) * n.a; }
void main() {
  vec4 c = texture2D(pic, at);
  if (crisp > 0.0) c.rgb = clamp(c.rgb + (off(c.rgb, vec2(1, 0)) + off(c.rgb, vec2(-1, 0)) + off(c.rgb, vec2(0, 1)) + off(c.rgb, vec2(0, -1))
    + off(c.rgb, vec2(1, 1)) + off(c.rgb, vec2(-1, 1)) + off(c.rgb, vec2(1, -1)) + off(c.rgb, vec2(-1, -1))) * crisp / 8.0, 0.0, 1.0);
  for (int i = 0; i < ${MAX_STEPS}; i++) {
    if (i >= count) break;
    c.rgb = clamp(c.rgb * mixes[i] + rest[i].x, 0.0, 1.0);
    if (rest[i].y != 1.0) c.rgb = pow(c.rgb, vec3(rest[i].y));
  }
  gl_FragColor = vec4(c.rgb * c.a, c.a);
}`;

/** `x` and `y` are where it starts in the picture. Beside another tile it has `left` and `top`, a
 *  few pixels of that one, for sharpening. */
type Tile = { x: number; y: number; w: number; h: number; left: number; top: number; tex: WebGLTexture };
type Gpu = { gl: WebGLRenderingContext; canvas: HTMLCanvasElement; at: Record<"count" | "mixes" | "rest" | "dot" | "crisp", WebGLUniformLocation | null>; side: number };

let gpu: Gpu | null = null;
/** The picture on the graphics chip, kept while a slider is dragged. */
let held: { src: HTMLCanvasElement; tiles: Tile[] } | null = null;
let letGo: ReturnType<typeof setTimeout> | undefined;

function start(): Gpu | null {
  if (gpu && !gpu.gl.isContextLost()) return gpu;
  gpu = held = null;
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl", { antialias: false, depth: false, stencil: false, premultipliedAlpha: true });
  if (!gl) return null;
  const program = gl.createProgram()!;
  for (const [kind, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const s = gl.createShader(kind)!;
    gl.shaderSource(s, code);
    gl.compileShader(s);
    gl.attachShader(program, s);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error("color adjustments: no shader", gl.getProgramInfoLog(program));
    return null;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(program, "p");
  gl.enableVertexAttribArray(p);
  gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  // The picture's own colors, not multiplied by how see-through they are.
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  const at = { count: gl.getUniformLocation(program, "count"), mixes: gl.getUniformLocation(program, "mixes"), rest: gl.getUniformLocation(program, "rest"), dot: gl.getUniformLocation(program, "dot"), crisp: gl.getUniformLocation(program, "crisp") };
  return (gpu = { gl, canvas, at, side: Math.min(TILE, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) });
}

/** Gives back the memory the graphics chip had for a picture. */
function drop() {
  clearTimeout(letGo);
  if (!gpu) return;
  for (const t of held?.tiles ?? []) gpu.gl.deleteTexture(t.tex);
  held = null;
  gpu.canvas.width = gpu.canvas.height = 1;
}

function load({ gl, side }: Gpu, src: HTMLCanvasElement): Tile[] {
  if (held?.src === src) return held.tiles;
  drop();
  const tiles: Tile[] = [];
  const whole = src.width <= side && src.height <= side;
  const step = whole ? side : side - REACH * 2;
  for (let py = 0; py < src.height; py += step)
    for (let px = 0; px < src.width; px += step) {
      const [left, top] = [px ? REACH : 0, py ? REACH : 0];
      const [x, y] = [px - left, py - top];
      const [w, h] = [Math.min(side, src.width - x), Math.min(side, src.height - y)];
      let part = src;
      if (!whole) {
        part = document.createElement("canvas");
        [part.width, part.height] = [w, h];
        part.getContext("2d")!.drawImage(src, -x, -y);
      }
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, part);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
      if (part !== src) free(part);
      tiles.push({ x, y, w, h, left, top, tex });
    }
  held = { src, tiles };
  return tiles;
}

function byChip(src: HTMLCanvasElement, steps: Step[], crisp: number, far: number, ctx: CanvasRenderingContext2D): boolean {
  const g = steps.length <= MAX_STEPS ? start() : null;
  if (!g) return false;
  const { gl, canvas, at } = g;
  const tiles = load(g, src);
  // Each row of a mix is a column here: the shader multiplies from the left.
  if (steps.length) {
    gl.uniformMatrix3fv(at.mixes, false, steps.flatMap((s) => s.mix));
    gl.uniform2fv(at.rest, steps.flatMap((s) => [s.add, s.power]));
  }
  gl.uniform1f(at.crisp, (crisp / 100) * SHARPEST);
  gl.uniform1i(at.count, steps.length);
  for (const t of tiles) {
    if (canvas.width !== t.w || canvas.height !== t.h) [canvas.width, canvas.height] = [t.w, t.h];
    // A chip short of memory gives a smaller surface than it was asked for.
    if (gl.drawingBufferWidth !== t.w || gl.drawingBufferHeight !== t.h) return false;
    gl.viewport(0, 0, t.w, t.h);
    gl.uniform2f(at.dot, far / t.w, far / t.h);
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (gl.getError() !== gl.NO_ERROR || gl.isContextLost()) return false;
    const [w, h] = [t.w - t.left, t.h - t.top];
    ctx.drawImage(canvas, t.left, t.top, w, h, t.x + t.left, t.y + t.top, w, h);
  }
  return true;
}

/** A copy of `src`, sharpened by `crisp` (0 to 100) and with the steps done to it. `px` is the picture's pixels per
 *  point: sharpening looks a point away, or on a Retina picture it would hardly show. */
export function adjusted(src: HTMLCanvasElement, steps: Step[], crisp = 0, px = 1): HTMLCanvasElement {
  const far = Math.min(REACH, Math.max(1, Math.round(px)));
  const out = document.createElement("canvas");
  [out.width, out.height] = [src.width, src.height];
  const ctx = out.getContext("2d")!;
  if (!byChip(src, steps, crisp, far, ctx)) {
    drop();
    for (let y = 0; y < src.height; y += 512) {
      const h = Math.min(512, src.height - y);
      const from = src.getContext("2d")!;
      let img: ImageData;
      if (crisp) {
        const top = Math.min(y, far);
        const more = Math.min(src.height, y + h + far) - (y - top);
        img = new ImageData(sharpen(from.getImageData(0, y - top, src.width, more).data, src.width, h, crisp, far, top), src.width, h);
      } else img = from.getImageData(0, y, src.width, h);
      applySteps(img.data, steps);
      ctx.putImageData(img, 0, y);
    }
  }
  clearTimeout(letGo);
  letGo = setTimeout(drop, 3000);
  return out;
}
