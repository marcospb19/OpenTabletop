const VERTEX = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
  gl_Position = vec4(p, 0, 1);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 size;     // of the page, in CSS pixels
uniform vec2 lamp;     // what it hangs over, likewise, from the top left
uniform float scale;
out vec4 color;

const float TAU = 6.2831853;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y);
}
mat2 turn(float a) { return mat2(cos(a), sin(a), -sin(a), cos(a)); }

void main() {
  vec2 p = vec2(gl_FragCoord.x, size.y * scale - gl_FragCoord.y) / scale;
  vec2 from = (p - lamp) / max(620., size.x * .5);
  float near = exp(-dot(from, from) * 1.5);

  const vec3 DARK = vec3(.032, .118, .082), GREEN = vec3(.118, .375, .262);
  float light = .1 + .84 * near;
  vec2 q = turn(TAU / 8.) * p / 124.;
  vec2 cell = abs(fract(q) - .5);
  float seam = .5 - max(cell.x, cell.y);
  vec2 in_ = fract(q) - .5;
  // Each pad swells between its seams, and leans away at them.
  float puff = smoothstep(0., .34, seam);
  vec2 slope = turn(-TAU / 8.) * (sign(in_) * pow(abs(in_) * 2., vec2(3.)));
  vec2 to = normalize(from + vec2(.001));
  light *= .9 + .1 * puff;
  light += dot(slope, to * .5 + vec2(0, .5)) * -.1 * (.35 + near);
  // The thread along the seams: a stitch, a gap.
  float along = cell.x > cell.y ? q.y : q.x;
  float stitch = smoothstep(.013, .006, seam) * smoothstep(.2, .28, abs(fract(along * 12.) - .5));
  float shine = stitch * (.035 + .1 * near);

  // Wool: short fibres every way, lit like the rest.
  float fibre = noise(turn(.4) * p * vec2(.16, .9)) + noise(turn(2.1) * p * vec2(.2, 1.)) + hash(floor(p * scale)) * .5 - 1.25;
  light *= 1. + fibre * .1;

  vec3 col = mix(DARK, GREEN, clamp(light, 0., 1.4));
  col += vec3(.05, .034, .0) * near * light;           // the lamp is warm
  col += shine * vec3(.72, .92, .74);
  col += (hash(gl_FragCoord.xy + 9.) - .5) / 200.;      // no bands in the dark
  color = vec4(col, 1);
}`;

function compile(gl: WebGL2RenderingContext): WebGLProgram | null {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (import.meta.env.DEV && !gl.getShaderParameter(shader, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}

/**
 * Draws on `canvas`, which covers the window: once, and again if the window changes size,
 * until what it returns is called. The light falls on `under`, wherever that is at the top
 * of the page.
 */
export function backdrop(canvas: HTMLCanvasElement, under: () => Element | null): () => void {
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "low-power" });
  const program = gl && compile(gl);
  if (!gl || !program) {
    canvas.hidden = true;
    return () => {};
  }
  gl.useProgram(program);
  const [size, lamp, scale] = ["size", "lamp", "scale"].map((name) => gl.getUniformLocation(program, name));

  const draw = () => {
    const dense = Math.min(devicePixelRatio, 2);
    canvas.width = Math.round(innerWidth * dense);
    canvas.height = Math.round(innerHeight * dense);
    gl.viewport(0, 0, canvas.width, canvas.height);
    const box = under()?.getBoundingClientRect();
    const scrolled = document.scrollingElement?.scrollTop ?? 0;
    gl.uniform2f(size!, innerWidth, innerHeight);
    gl.uniform2f(lamp!, box ? box.x + box.width / 2 : innerWidth / 2, box ? box.y + scrolled + box.height / 2 : innerHeight * 0.4);
    gl.uniform1f(scale!, dense);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  draw();
  addEventListener("resize", draw);
  return () => {
    removeEventListener("resize", draw);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  };
}
