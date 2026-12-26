import { NoWebGL } from '../failure';
import type { Camera } from '../core/camera';
import type { Shape } from '../data/decode';
import * as S from './shaders';

type Uniforms = Record<string, WebGLUniformLocation | null>;
interface Program { id: WebGLProgram; u: Uniforms }

export const FIND_BYTES = 16;

export interface Scene {
  ma: number;
  taxon: [number, number] | null;
  groups: number;
  /** How far a find's light spreads past its dated span, in Ma. Wider while time runs fast. */
  soft: number;
  trail: boolean;
}

export class Renderer {
  private gl: WebGL2RenderingContext;
  private sphere: Program;
  private land: Program;
  private line: Program;
  private trail: Program;
  private finds: Program;
  private compose: Program;
  private empty: WebGLVertexArrayObject;
  private platesTex: WebGLTexture;
  private landTex: WebGLTexture;
  private maps = new Map<number, WebGLTexture>();
  private pair: { a: number; b: number; mix: number } | null = null;
  private shrink: Program;
  private grow: Program;
  private glow: { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number }[] = [];
  /** Light per group, three buffers of four, and the colour they come to. */
  private groupTex: WebGLTexture[] = [];
  private groupFbo: WebGLFramebuffer;
  private sumTex: WebGLTexture;
  private sumFbo: WebGLFramebuffer;
  private resolve: Program;
  /** The part of the whole picture this canvas holds, in device pixels. A printed sheet is drawn in several. */
  private tile = { x: 0, y: 0, w: 1, h: 1 };
  private hdr: boolean;
  private landMesh: { vao: WebGLVertexArrayObject; count: number } | null = null;
  private coast: { vao: WebGLVertexArrayObject; count: number } | null = null;
  private trailVao: WebGLVertexArrayObject;
  private trailBuf: WebGLBuffer;
  private trailCount = 0;
  private findsVao: WebGLVertexArrayObject | null = null;
  private findsBuf: WebGLBuffer | null = null;
  findsLoaded = 0;
  /** Share of the finds drawn. Below 1 only while a slow device is moving. */
  share = 1;
  dpr = 1;
  /** Extra light on the finds, for paper. */
  boost = 1;
  /** How bright the finds are that are not lit. */
  grey = 0.2;

  constructor(readonly canvas: HTMLCanvasElement, private colors: Float32Array) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new NoWebGL('No WebGL2');
    this.gl = gl;
    this.hdr = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    this.sphere = this.program(S.sphereVS, S.sphereFS);
    this.land = this.program(S.landVS, S.landFS);
    this.line = this.program(S.lineVS, S.lineFS);
    this.trail = this.program(S.trailVS, S.lineFS);
    this.finds = this.program(S.findsVS, S.findsFS);
    this.compose = this.program(S.sphereVS, S.composeFS);
    this.resolve = this.program(S.sphereVS, S.resolveFS);
    this.shrink = this.program(S.sphereVS, S.shrinkFS);
    this.grow = this.program(S.sphereVS, S.growFS);
    // full-screen passes read no attribute, but Firefox wants the first one switched on
    this.empty = gl.createVertexArray()!;
    gl.bindVertexArray(this.empty);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(3), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 1, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.platesTex = this.texture(gl.NEAREST);
    this.landTex = this.texture(gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array(4));
    this.sumTex = this.texture(gl.LINEAR);
    for (let i = 0; i < 5; i++) this.glow.push({ tex: this.texture(gl.LINEAR), fbo: gl.createFramebuffer()!, w: 1, h: 1 });
    this.sumFbo = gl.createFramebuffer()!;
    this.groupFbo = gl.createFramebuffer()!;
    for (let i = 0; i < 3; i++) this.groupTex.push(this.texture(gl.NEAREST));
    this.trailVao = gl.createVertexArray()!;
    this.trailBuf = gl.createBuffer()!;
    gl.bindVertexArray(this.trailVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.trailBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  private program(vs: string, fs: string): Program {
    const gl = this.gl;
    const id = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      gl.attachShader(id, s);
    }
    gl.linkProgram(id);
    if (!gl.getProgramParameter(id, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(id) ?? 'link');
    const u: Uniforms = {};
    const n = gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < n; i++) {
      const name = gl.getActiveUniform(id, i)!.name;
      u[name.replace('[0]', '')] = gl.getUniformLocation(id, name);
    }
    return { id, u };
  }

  private texture(filter: number) {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  /** Take a size in CSS pixels. A browser may grant fewer pixels than asked; the picture then gets coarser, never cropped. */
  resize(width: number, height: number, dpr: number) {
    const { canvas, gl } = this;
    let w = Math.max(1, Math.round(width * dpr)), h = Math.max(1, Math.round(height * dpr));
    if (canvas.width === w && canvas.height === h && this.dpr === dpr) return;
    canvas.width = w; canvas.height = h;
    for (let i = 0; i < 8 && (gl.drawingBufferWidth < w || gl.drawingBufferHeight < h); i++) {
      dpr *= 0.98 * Math.min(gl.drawingBufferWidth / w, gl.drawingBufferHeight / h);
      w = Math.max(1, Math.round(width * dpr)); h = Math.max(1, Math.round(height * dpr));
      canvas.width = w; canvas.height = h;
    }
    this.dpr = dpr;
    this.tile = { x: 0, y: 0, w, h };
    this.buffers(w, h, dpr);
  }

  /** The glow keeps its width in CSS pixels whatever the density of the screen: `grain` device pixels to one. */
  private buffers(w: number, h: number, grain: number) {
    const gl = this.gl;
    const store = (tex: WebGLTexture, w: number, h: number) => {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      if (this.hdr) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    };
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.groupFbo);
    this.groupTex.forEach((t, i) => { store(t, w, h); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0); });
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2]);
    store(this.sumTex, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sumFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.sumTex, 0);
    this.glow.forEach((g, i) => {
      g.w = Math.max(1, Math.ceil(w / grain / 2 ** i)); g.h = Math.max(1, Math.ceil(h / grain / 2 ** i));
      store(g.tex, g.w, g.h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, g.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, g.tex, 0);
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Draw a sheet of any size piece by piece. The pieces overlap by more than the glow reaches, so no seam shows. */
  print(sheet: CanvasRenderingContext2D, dpr: number, cam: Camera, scene: Scene) {
    const { canvas, gl } = this, { width, height } = sheet.canvas;
    const grain = Math.max(1, Math.round(dpr)), unit = 16 * grain, margin = 6 * unit;
    const core = Math.max(unit, Math.floor((3072 - 2 * margin) / unit) * unit), side = core + 2 * margin;
    canvas.width = canvas.height = side;
    if (gl.drawingBufferWidth < side || gl.drawingBufferHeight < side) throw new Error('This browser gives too small a drawing surface for a poster.');
    this.dpr = dpr;
    this.buffers(side, side, grain);
    for (let y = 0; y < height; y += core) for (let x = 0; x < width; x += core) {
      this.tile = { x: x - margin, y: y - margin, w: width, h: height };
      this.draw(cam, scene);
      const w = Math.min(core, width - x), h = Math.min(core, height - y);
      sheet.drawImage(canvas, margin, margin, w, h, x, y, w, h);
    }
    // a browser that cannot hold the sheet leaves it blank without a word
    if (sheet.getImageData(width - 1, height - 1, 1, 1).data[3] !== 255) throw new Error(`This browser cannot hold a sheet of ${width} by ${height} pixels.`);
  }

  setTodaysLand(bytes: Uint8Array, w: number, h: number) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.landTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, bytes);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  }

  /** One elevation map, with smaller copies for when it is seen from afar. */
  setMap(i: number, image: ImageBitmap) {
    const gl = this.gl;
    const t = this.texture(gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.maps.set(i, t);
  }
  dropMap(i: number) { this.gl.deleteTexture(this.maps.get(i)!); this.maps.delete(i); }
  setPair(p: { a: number; b: number; mix: number } | null) { this.pair = p; }

  private shapeVao(s: Shape) {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, s.position, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.SHORT, true, 8, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribIPointer(1, 1, gl.SHORT, 8, 6);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    // 32 bits per vertex: some drivers rebuild 16-bit single attributes on every draw
    gl.bufferData(gl.ARRAY_BUFFER, Uint32Array.from(s.begin), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribIPointer(2, 1, gl.UNSIGNED_INT, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, s.index, gl.STATIC_DRAW);
    return vao;
  }

  setLand(shape: Shape) {
    const gl = this.gl;
    const vao = this.shapeVao(shape);
    // Vertices on the rim of a plate, whose edges belong to one triangle only
    const { index } = shape, n = shape.begin.length, edges = new Map<number, number>();
    for (let i = 0; i < index.length; i += 3) for (let e = 0; e < 3; e++) {
      const a = index[i + e], b = index[i + ((e + 1) % 3)], key = Math.min(a, b) * n + Math.max(a, b);
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
    const inner = new Float32Array(n).fill(1);
    for (const [key, uses] of edges) if (uses === 1) { inner[key % n] = 0; inner[Math.floor(key / n)] = 0; }
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, inner, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.landMesh = { vao, count: index.length };
  }

  setCoast(shape: Shape) {
    this.coast = { vao: this.shapeVao(shape), count: shape.index.length };
    this.gl.bindVertexArray(null);
  }

  /** Three rows: every plate now, and in either of the two elevation maps. */
  setPlates(q: Float32Array) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.platesTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, q.length / 12, 3, 0, gl.RGBA, gl.FLOAT, q);
  }

  setTrail(points: Float32Array) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.trailBuf);
    gl.bufferData(gl.ARRAY_BUFFER, points, gl.DYNAMIC_DRAW);
    this.trailCount = points.length / 4;
  }

  reserveFinds(count: number) {
    const gl = this.gl;
    this.findsVao = gl.createVertexArray()!;
    this.findsBuf = gl.createBuffer()!;
    gl.bindVertexArray(this.findsVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.findsBuf);
    gl.bufferData(gl.ARRAY_BUFFER, count * FIND_BYTES, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.SHORT, true, FIND_BYTES, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribIPointer(1, 2, gl.UNSIGNED_SHORT, FIND_BYTES, 8);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribIPointer(2, 1, gl.UNSIGNED_INT, FIND_BYTES, 12);
    gl.bindVertexArray(null);
  }

  addFinds(data: ArrayBuffer, first: number) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.findsBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, first * FIND_BYTES, new Uint8Array(data));
    this.findsLoaded = first + data.byteLength / FIND_BYTES;
  }

  /** Scale and offset from this canvas to the whole picture, in clip space. */
  private get place(): [number, number, number, number] {
    const { x, y, w, h } = this.tile, cw = this.canvas.width, ch = this.canvas.height;
    return [cw / w, ch / h, (2 * x + cw) / w - 1, 1 - (2 * y + ch) / h];
  }
  private part(m: Float32Array) {
    const [sx, sy, ox, oy] = this.place;
    if (sx === 1 && sy === 1) return m;
    const out = Float32Array.from(m);
    for (let c = 0; c < 16; c += 4) { out[c] = (m[c] - ox * m[c + 3]) / sx; out[c + 1] = (m[c + 1] - oy * m[c + 3]) / sy; }
    return out;
  }

  private common(p: Program, cam: Camera, ma: number) {
    const gl = this.gl;
    gl.useProgram(p.id);
    gl.uniform1i(p.u.uPlates, 0);
    gl.uniform1i(p.u.uLand, 1);
    gl.uniformMatrix4fv(p.u.uViewProj, false, this.part(cam.viewProj));
    gl.uniform3fv(p.u.uOut, cam.out);
    gl.uniform1f(p.u.uHorizon, 1 / cam.dist);
    gl.uniform1f(p.u.uDist, cam.dist);
    gl.uniform1f(p.u.uMa, ma);
    if (!p.u.uMapA) return;
    gl.uniform3fv(p.u.uRight, cam.right);
    gl.uniform3fv(p.u.uUp, cam.up);
    gl.uniform1i(p.u.uMapA, 2);
    gl.uniform1i(p.u.uMapB, 3);
    gl.uniform1f(p.u.uMix, this.pair?.mix ?? 0);
    gl.uniform1f(p.u.uPixel, (2 * cam.tan) / this.tile.h);
    // Slopes are drawn steeper than they are, more so from afar.
    gl.uniform1f(p.u.uRelief, 48 - 26 * cam.nearness);
  }

  draw(cam: Camera, scene: Scene) {
    const gl = this.gl;
    const { width, height } = this.canvas;
    const { ma } = scene;
    const ready = !!this.landMesh && !!this.pair;
    const s = Math.min(ma / 4, 1);
    const today = ready ? 1 - s * s * (3 - 2 * s) : 1;
    gl.viewport(0, 0, width, height);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.landTex);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, (this.pair && this.maps.get(this.pair.a)) ?? null);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, (this.pair && this.maps.get(this.pair.b)) ?? null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.platesTex);
    gl.disable(gl.DEPTH_TEST);

    // the globe
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.empty);
    this.common(this.sphere, cam, ma);
    const u = this.sphere.u;
    gl.uniform2fv(u.uShift, cam.shift);
    gl.uniform4fv(u.uTile, this.place);
    gl.uniform2f(u.uTan, cam.tan * cam.aspect, cam.tan);
    gl.uniform1f(u.uToday, today);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    if (this.landMesh && this.pair) {
      this.common(this.land, cam, ma);
      gl.uniform1f(this.land.u.uToday, today);
      gl.bindVertexArray(this.landMesh.vao);
      gl.drawElements(gl.TRIANGLES, this.landMesh.count, gl.UNSIGNED_INT, 0);
    }
    if (this.coast && today < 1) {
      this.common(this.line, cam, ma);
      gl.uniform4f(this.line.u.uColor, 0.75, 0.85, 0.92, 0.13 * (1 - today));
      gl.bindVertexArray(this.coast.vao);
      gl.drawElements(gl.LINES, this.coast.count, gl.UNSIGNED_INT, 0);
    }
    if (scene.trail && this.trailCount) {
      this.common(this.trail, cam, ma);
      gl.uniform4f(this.trail.u.uColor, 1, 0.98, 0.93, 0.75);
      gl.bindVertexArray(this.trailVao);
      gl.drawArrays(gl.LINE_STRIP, 0, this.trailCount);
    }

    if (!this.findsVao || !this.findsLoaded) return;
    // the finds, summed group by group and then laid over the globe
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.groupFbo);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.blendFunc(gl.ONE, gl.ONE);
    this.common(this.finds, cam, ma);
    const f = this.finds.u;
    // Points grow slowly as the ground comes closer; their light grows with them.
    const near = Math.max(0, cam.fitZoom - cam.zoom);
    const size = Math.max(1, (1 + near * 0.6) * this.dpr * 0.9 * Math.sqrt(this.boost));
    const count = Math.round(this.findsLoaded * this.share);
    gl.uniform1f(f.uSize, size);
    gl.uniform1f(f.uSoft, scene.soft);
    gl.uniform1f(f.uGain, ((0.5 + near * 0.35) * this.boost) / this.share);
    gl.uniform3i(f.uTaxon, scene.taxon?.[0] ?? 0, scene.taxon?.[1] ?? 0, scene.taxon ? 1 : 0);
    gl.uniform1i(f.uGroups, scene.groups);
    gl.bindVertexArray(this.findsVao);
    gl.drawArrays(gl.POINTS, 0, count);

    // one colour to a pixel
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.empty);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sumFbo);
    gl.useProgram(this.resolve.id);
    this.groupTex.forEach((t, i) => {
      gl.activeTexture(gl.TEXTURE2 + i);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.uniform1i(this.resolve.u[`uS${i}`], 2 + i);
    });
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform3fv(this.resolve.u.uColors, this.colors);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // the spill of light around them
    gl.useProgram(this.shrink.id);
    gl.uniform1i(this.shrink.u.uSum, 0);
    let from = { tex: this.sumTex, w: width, h: height };
    this.glow.forEach((g, i) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, g.fbo);
      gl.viewport(0, 0, g.w, g.h);
      gl.bindTexture(gl.TEXTURE_2D, from.tex);
      gl.uniform2f(this.shrink.u.uTexel, 0.5 / g.w, 0.5 / g.h);
      gl.uniform1f(this.shrink.u.uFirst, i ? 0 : 1);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      from = g;
    });
    gl.useProgram(this.grow.id);
    gl.uniform1i(this.grow.u.uSum, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = this.glow.length - 1; i > 0; i--) {
      const g = this.glow[i - 1], small = this.glow[i];
      gl.bindFramebuffer(gl.FRAMEBUFFER, g.fbo);
      gl.viewport(0, 0, g.w, g.h);
      gl.bindTexture(gl.TEXTURE_2D, small.tex);
      gl.uniform2f(this.grow.u.uTexel, 0.5 / small.w, 0.5 / small.h);
      gl.uniform1f(this.grow.u.uGain, 0.9);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);

    gl.useProgram(this.compose.id);
    gl.uniform1i(this.compose.u.uSum, 0);
    gl.uniform1i(this.compose.u.uGlow, 2);
    gl.uniform1f(this.compose.u.uBloom, 0.55);
    gl.uniform1f(this.compose.u.uGrey, this.grey);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.glow[0].tex);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sumTex);
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_COLOR, gl.ZERO, gl.ONE);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }
}
