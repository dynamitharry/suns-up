// Paints the world in linear HDR light and sends it through Phase Studio's lens.
import { quad, dome, world, shrink, grow, lens } from "./shaders";

type Vec = readonly number[];
type Target = { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number };
type Program = { id: WebGLProgram; at: Map<string, WebGLUniformLocation | null> };
export type Uniforms = Record<string, number | Vec>;

export function createEngine(canvas: HTMLCanvasElement, loaded: () => void) {
  const context = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    powerPreference: "high-performance",
  });
  if (!context || !context.getExtension("EXT_color_buffer_float")) return;
  const gl = context;
  gl.getExtension("OES_texture_float_linear");
  const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
  gl.bindVertexArray(gl.createVertexArray());

  function program(fragment: string): Program {
    const id = gl.createProgram()!;
    const parts = ([[gl.VERTEX_SHADER, quad], [gl.FRAGMENT_SHADER, fragment]] as const).map(([type, source]) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, source);
      gl.compileShader(s);
      gl.attachShader(id, s);
      return s;
    });
    gl.linkProgram(id);
    if (!gl.getProgramParameter(id, gl.LINK_STATUS))
      throw new Error(parts.map((s) => gl.getShaderInfoLog(s)).join("\n"));
    parts.forEach((s) => gl.deleteShader(s));
    return { id, at: new Map() };
  }
  const programs = { world: program(world), dome: program(dome), shrink: program(shrink), grow: program(grow), lens: program(lens) };
  let using = programs.world;
  const use = (p: Program) => gl.useProgram((using = p).id);
  function at(name: string) {
    let u = using.at.get(name);
    if (u === undefined) using.at.set(name, (u = gl.getUniformLocation(using.id, name)));
    return u;
  }
  function sampler(name: string, tex: WebGLTexture, unit: number) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(at(name), unit);
  }
  function picture(url: string) {
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    const img = new Image();
    img.onload = () => {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
      loaded();
    };
    img.src = url;
    return tex;
  }
  const maps = ["day.jpg", "night.jpg", "relief.png"].map((f) => picture(`${import.meta.env.BASE_URL}earth/${f}`));

  function target(w: number, h: number): Target {
    const tex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fbo, w, h };
  }
  function paint(t: Target | null) {
    const w = t?.w ?? canvas.width, h = t?.h ?? canvas.height;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t?.fbo ?? null);
    gl.viewport(0, 0, w, h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  const sky = target(384, 192);
  gl.bindTexture(gl.TEXTURE_2D, sky.tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  let skyFor = "";

  let scene: Target | undefined, chain: Target[] = [];
  /** `scale` is scene pixels per CSS pixel. The lens always runs at full sharpness. */
  function draw(w: number, h: number, scale: number, values: Uniforms, glow: number) {
    const full = [Math.round(w * devicePixelRatio), Math.round(h * devicePixelRatio)];
    if (canvas.width !== full[0] || canvas.height !== full[1]) [canvas.width, canvas.height] = full;
    const sw = Math.round(w * scale), sh = Math.round(h * scale);
    if (scene?.w !== sw || scene.h !== sh) {
      for (const t of scene ? [scene, ...chain] : []) {
        gl.deleteTexture(t.tex);
        gl.deleteFramebuffer(t.fbo);
      }
      scene = target(sw, sh);
      chain = [];
      for (let i = 1; i <= 6; i++) chain.push(target(Math.max(2, sw >> i), Math.max(2, sh >> i)));
    }
    gl.disable(gl.BLEND);
    const sun = String(values.sun);
    if (values.view && sun !== skyFor) {
      skyFor = sun;
      use(programs.dome);
      gl.uniform2f(at("res"), sky.w, sky.h);
      gl.uniform3fv(at("sun"), values.sun as number[]);
      paint(sky);
    }
    use(programs.world);
    gl.uniform2f(at("res"), sw, sh);
    for (const [name, v] of Object.entries(values)) {
      if (typeof v === "number") gl.uniform1f(at(name), v);
      else if (v.length === 2) gl.uniform2fv(at(name), v as number[]);
      else gl.uniform3fv(at(name), v as number[]);
    }
    ["dayMap", "nightMap", "relief"].forEach((name, i) => sampler(name, maps[i], i));
    sampler("sky", sky.tex, 3);
    paint(scene);

    use(programs.shrink);
    chain.forEach((t, i) => {
      sampler("src", (chain[i - 1] ?? scene!).tex, 0);
      gl.uniform2f(at("res"), t.w, t.h);
      paint(t);
    });
    use(programs.grow);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.uniform1f(at("gain"), 0.85);
    for (let i = chain.length - 1; i > 0; i--) {
      const t = chain[i - 1];
      sampler("src", chain[i].tex, 0);
      gl.uniform2f(at("res"), t.w, t.h);
      paint(t);
    }
    gl.disable(gl.BLEND);
    use(programs.lens);
    sampler("src", scene.tex, 0);
    sampler("halo", chain[0].tex, 1);
    gl.uniform2f(at("res"), canvas.width, canvas.height);
    gl.uniform1f(at("glow"), glow);
    gl.uniform1f(at("seed"), 17);
    paint(null);
  }
  return { draw };
}
