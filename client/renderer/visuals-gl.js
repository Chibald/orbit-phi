// WebGL drawing of the five moods: one small fragment shader each, laid over one another while they cross-fade.
// Every shader works out two amounts per pixel, ember and ink, so only orbit's two colours appear, or the clip's colour for ember.
(function () {
  const BEAMS = 8;

  const VERTEX = 'attribute vec2 position; void main() { gl_Position = vec4(position, 0.0, 1.0); }';

  const COMMON = `
precision highp float;
uniform vec2 uSize;      // canvas pixels
uniform vec4 uCenter;    // x, y, scale, focus (1 on the QR screen)
uniform vec4 uMotion;    // time, travel, spin, warp (how fast we fly)
uniform vec4 uSound;     // bass, mid, high, flash
uniform vec4 uShow;      // build, seconds since the drop, dim, weight of this mood
uniform float uPunch;    // 1 on a kick, fading out
uniform float uSnare;    // 1 on a snare, fading out
uniform vec4 uRays[${BEAMS}];   // origin x, origin y, direction x, direction y
uniform vec4 uStyles[${BEAMS}]; // intensity, tone (0 ember, 1 ink), width, unused

const float TAU = 6.2831853;
uniform vec4 uView;      // the part of the stage that is drawn: x, y, width, height (more than the stage when it fills the screen)
uniform float uRim;      // 1 shows the rippling rim around the gate, 0 leaves the room to the spectrum ring
uniform vec3 uEmber;     // the accent colour: ember, or the colour of the clip
#define EMBER uEmber
const vec3 INK = vec3(0.933, 0.918, 0.941);
float ember = 0.0, ink = 0.0;

void addEmber(float a) { ember = 1.0 - (1.0 - ember) * (1.0 - clamp(a, 0.0, 1.0)); }
void addInk(float a) { ink = 1.0 - (1.0 - ink) * (1.0 - clamp(a, 0.0, 1.0)); }
void addTone(float a, float tone) { addEmber(a * (1.0 - tone)); addInk(a * tone); }

float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }

// A bright line with a soft glow, from a distance in pixels.
float line(float distance, float width) {
  float core = 1.0 - smoothstep(width - 0.8, width + 0.8, distance);
  return core + 0.32 * exp(-distance / (width * 4.0 + 2.0));
}

// Depth rings of a tunnel. radius is in stage pixels; returns the line and the number of the ring.
float ringLine(float radius, float spacing, float width, out float number) {
  float v = spacing / max(radius, 1.0) + uMotion.y;
  number = floor(v + 0.5);
  float distance = abs(v - number) * radius * radius / spacing;
  return line(distance, width * (1.5 + 1.2 * uPunch));
}

float haze(float radius, float inner) { return smoothstep(inner * 0.35, inner * 2.2, radius); }

// Stars that fly outward from the centre; they stretch into streaks when the speed goes up.
float stars(vec2 p, float cells, float stretch) {
  float radius = length(p);
  float angle = (atan(p.y, p.x) / TAU + 0.5) * cells;
  float cell = floor(angle);
  float seed = hash(cell + 1.0);
  float travel = fract(seed + uMotion.y * 0.125 * (1.0 + floor(seed * 2.0)));
  float at = 40.0 + 1100.0 * travel * travel;
  float tail = 2.0 + at * stretch * uMotion.w * 0.035;
  float along = max(0.0, abs(radius - at + tail * 0.5) - tail * 0.5);
  float across = abs(angle - cell - 0.2 - 0.6 * hash(cell + 7.0)) * radius * TAU / cells;
  return exp(-(along * along + across * across) * 0.35) * travel * smoothstep(1.0, 0.9, travel);
}

// Lasers: straight rays with a hot core, a wide glow and drifting smoke in them.
void lasers(vec2 q) {
  for (int i = 0; i < ${BEAMS}; i++) {
    vec4 style = uStyles[i];
    if (style.x <= 0.003) continue;
    vec4 ray = uRays[i];
    vec2 d = q - ray.xy;
    float along = dot(d, ray.zw);
    if (along <= 0.0) continue;
    float across = abs(d.x * ray.w - d.y * ray.z);
    float spread = style.z * (1.7 + 0.6 * uPunch) * (1.0 + along * 0.0016);
    float core = exp(-across * across / (spread * spread));
    float glow = exp(-across / (spread * 7.0));
    float smoke = 0.8 + 0.2 * sin(along * 0.018 - uMotion.x * 2.4 + float(i) * 1.9) * sin(along * 0.0047 + uMotion.x * 0.9);
    float light = style.x * smoke * exp(-along * 0.00065) * smoothstep(0.0, 60.0, along);
    addTone(light * (core * 0.9 + glow * 0.34), style.y);
    addInk(light * core * core * core * 0.45);
    addInk(light * (core * 0.8 + glow * 0.2) * uSnare);
  }
}

// Specks that come rushing out of the depth, in three layers: small and slow far away, long and fast close by.
void sparks(vec2 p) {
  float radius = length(p);
  float turn = atan(p.y, p.x) / TAU + 0.5;
  for (int i = 0; i < 3; i++) {
    float layer = float(i);
    float cells = 46.0 + layer * 34.0;
    float angle = turn * cells + layer * 0.37;
    float cell = mod(floor(angle), cells);
    float seed = hash(cell + layer * 71.0);
    float travel = fract(seed * 7.0 + uMotion.y * (0.09 + 0.05 * layer) + uMotion.x * 0.03);
    float at = 90.0 + 900.0 * travel * travel;
    float tail = 3.0 + at * (0.012 + 0.02 * uPunch + 0.01 * uMotion.w);
    float along = max(0.0, abs(radius - at) - tail);
    float across = abs(fract(angle) - 0.2 - 0.6 * seed) * radius * TAU / cells;
    float size = 0.8 + 2.2 * travel * step(0.7, seed);
    float speck = exp(-(along * along + across * across) / (size * size));
    float light = speck * smoothstep(0.0, 0.2, travel) * (0.55 + 0.45 * uPunch + 0.3 * uSound.z);
    addTone(light, step(0.3, seed));
  }
}

// The glowing gate in the middle: a dark heart, a white hot edge and a rim that ripples with the music.
void portal(float radius, float angle) {
  float heart = 62.0 * (1.0 + 0.22 * uPunch + 0.12 * uSound.x);
  float inside = smoothstep(heart - 5.0, heart + 3.0, radius);
  ember *= inside;
  ink *= inside;
  float edge = radius - heart;
  if (edge > -6.0) {
    float outward = max(edge, 0.0);
    addInk(exp(-abs(edge - 3.0) / (5.0 + 9.0 * uPunch)) * (0.75 + 0.25 * uPunch));
    addEmber(exp(-outward / (34.0 + 46.0 * uPunch)) * inside * (0.6 + 0.4 * uPunch));
  }
  float t = uMotion.x;
  float ripple = sin(angle * 5.0 + t * 1.7) * 0.5 + sin(angle * 9.0 - t * 2.9) * 0.3 + sin(angle * 17.0 + t * 4.3) * 0.2;
  float rim = heart + 34.0 + 26.0 * uPunch + ripple * (5.0 + 30.0 * uSound.y);
  float distance = abs(radius - rim);
  addInk(line(distance, 1.2 + 1.6 * uPunch) * 0.55 * uRim);
  addEmber(exp(-distance / 11.0) * (0.3 + 0.45 * uPunch) * uRim);
  // Thin tendrils that lick outward from the rim.
  float tendril = pow(abs(sin(angle * 7.0 + sin(radius * 0.021 - t * 1.3) * 2.2 + t * 0.4)), 40.0);
  addInk(tendril * exp(-max(radius - rim, 0.0) / (90.0 + 160.0 * uPunch)) * step(rim, radius) * (0.16 + 0.3 * uPunch) * uRim);
}

// A heavy ring that every kick blasts out from the gate.
void blast(float radius) {
  float kick = clamp(uPunch, 0.0, 1.0);
  if (kick < 0.04) return;
  float distance = abs(radius - (70.0 + (1.0 - kick) * 560.0));
  addEmber(line(distance, 2.0 + 12.0 * kick) * kick * 0.9);
  addInk(exp(-distance / 4.0) * kick * kick * 0.5);
}

// A white blade that shoots out sideways from the gate on every snare, with short spokes around it.
void crack(vec2 p, float radius, float angle) {
  if (uSnare < 0.04) return;
  float reach = 120.0 + (1.0 - uSnare) * 900.0;
  float blade = line(abs(p.y), 0.8 + 3.0 * uSnare) * (1.0 - smoothstep(reach * 0.5, reach, abs(p.x)));
  addInk(blade * uSnare * smoothstep(60.0, 90.0, abs(p.x)));
  float spokes = pow(abs(sin(angle * 12.0)), 60.0) * smoothstep(80.0, 100.0, radius) * exp(-max(radius - 100.0, 0.0) / (40.0 + 120.0 * uSnare));
  addInk(spokes * uSnare * 0.8);
}

// One ring that rolls out from the centre when the drop lands.
void shock(float radius) {
  float age = uShow.y;
  if (age > 1.6) return;
  float fade = 1.0 - age / 1.6;
  float distance = abs(radius - (60.0 + age * 700.0));
  addEmber(line(distance, 3.0 + 7.0 * fade) * fade * fade);
  addInk(exp(-distance / 3.0) * fade * fade * 0.6);
}
`;

  const MAIN = `
void main() {
  vec2 q = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y) * (uView.z / uSize.x) + uView.xy;
  // A kick shakes the camera, except behind the QR code.
  float hit = min(uPunch, 1.5);
  vec2 jolt = vec2(sin(uMotion.x * 47.0), cos(uMotion.x * 61.0)) * hit * hit * 18.0 * (1.0 - uCenter.w);
  vec2 p = (q - uCenter.xy + jolt) / uCenter.z;
  float radius = length(p);
  float angle = atan(p.y, p.x);
  // The whole tunnel jumps towards you on a kick.
  float zoom = 1.0 + 0.2 * uPunch;
  scene(q, p / zoom, radius / zoom, angle);
  sparks(p);
  portal(radius, angle);
  blast(radius);
  crack(p, radius, angle);
  shock(radius * uCenter.z);
  lasers(q + jolt);

  // Calm where text has to be read: the bottom strip with the track, and on the QR screen the left side.
  float shade = uShow.z * (1.0 - 0.55 * smoothstep(565.0, 625.0, q.y));
  shade *= mix(1.0, mix(0.16, 1.0, smoothstep(470.0, 640.0, q.x)), uCenter.w);
  shade *= 1.0 - 0.45 * smoothstep(0.55, 1.15, length((q - uView.xy - uView.zw * 0.5) / (uView.zw * vec2(0.594, 0.653))));
  float lift = 1.0 + 0.3 * uPunch;
  float e = pow(ember, 1.25) * lift * shade, k = pow(ink, 1.25) * lift * shade;
  e = min(e, 1.0);
  k = min(k, 1.0);
  float alpha = 1.0 - (1.0 - e) * (1.0 - k);
  vec3 color = (EMBER * e * (1.0 - k) + INK * k) / max(e * (1.0 - k) + k, 0.0001);
  // Dithering keeps the soft glows free of bands.
  float grain = (fract(52.9829 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.00584)))) - 0.5) / 160.0;
  gl_FragColor = vec4(clamp(color * alpha + grain * step(0.004, alpha), 0.0, 1.0), alpha) * uShow.w;
}
`;

  // Each mood only describes its own scene.
  const SCENES = {
    // Smooth round tunnel that breathes with the music.
    wave: `
void scene(vec2 q, vec2 p, float radius, float angle) {
  float bend = 0.035 + 0.075 * uSound.y;
  float wobble = radius * (1.0 + bend * sin(angle * 3.0 + uMotion.x * 0.8 + radius * 0.012) * sin(angle * 2.0 - uMotion.x * 0.5));
  float number;
  float ring = ringLine(wobble, 900.0, 0.5 + radius * 0.0028, number) * haze(radius, 90.0);
  float accent = step(mod(number, 4.0), 0.5);
  addInk(ring * (0.2 + 0.2 * uSound.y) * (1.0 - accent));
  addEmber(ring * (0.62 + 0.3 * uSound.w) * accent);

  float strand = fract((angle / TAU) * 24.0 + 40.0 / (radius + 40.0) + uMotion.z / TAU * 2.0);
  float across = abs(strand - 0.5) * radius * TAU / 24.0;
  addInk(exp(-across * 0.8) * 0.13 * haze(radius, 130.0));

  float halo = abs(wobble - 118.0 - 34.0 * uSound.x);
  addEmber(line(halo, 1.8) * 0.75 * uRim);
  addEmber(exp(-radius / 80.0) * (0.45 + 0.35 * uSound.w));
  addInk(stars(p, 70.0, 0.4) * 0.6);
}`,
    // Club tunnel: heavy octagon frames that storm at you on every beat.
    pulse: `
void scene(vec2 q, vec2 p, float radius, float angle) {
  float sector = TAU / 8.0;
  float local = mod(angle + uMotion.z, sector) - sector * 0.5;
  float flat_ = radius * cos(local);
  float number, second;
  float ring = ringLine(flat_, 760.0, 1.0 + radius * 0.0075, number) * haze(radius, 80.0);
  float inner = ringLine(flat_ * 1.07, 760.0, 0.5 + radius * 0.001, second) * haze(radius, 110.0);
  float accent = step(mod(number, 2.0), 0.5);
  addEmber(ring * accent * (0.6 + 0.3 * uSound.w));
  addInk(ring * (1.0 - accent) * (0.3 + 0.15 * uSound.w));
  addInk(inner * 0.2);

  float edge = abs(abs(local) - sector * 0.5) * radius;
  addEmber(line(edge, 1.0) * 0.4 * haze(radius, 150.0));
  addEmber(exp(-radius / 90.0) * (0.35 + 0.45 * uSound.w));
  addInk(exp(-radius / 22.0) * (0.3 + 0.4 * uSound.w));
  addInk(stars(p, 90.0, 1.0) * 0.7);
}`,
    // Hyperspace: a twisting hexagon and needle-sharp streaks.
    spark: `
void scene(vec2 q, vec2 p, float radius, float angle) {
  float sector = TAU / 6.0;
  float twist = uMotion.z + 90.0 / (radius + 60.0) * 2.4;
  float local = mod(angle + twist, sector) - sector * 0.5;
  float flat_ = radius * cos(local);
  float number;
  float ring = ringLine(flat_, 1100.0, 0.4 + radius * 0.0022, number) * haze(radius, 100.0);
  float chosen = step(mod(number, 4.0), 0.5);
  float broken = step(0.3, abs(local) / sector + 0.22 * chosen);
  addEmber(ring * broken * (0.55 + 0.35 * uSound.w));
  addInk(ring * chosen * (1.0 - broken) * 0.8);

  float edge = abs(abs(local) - sector * 0.5) * radius;
  addInk(line(edge, 0.6) * 0.22 * haze(radius, 140.0));
  addInk(stars(p, 160.0, 2.6) * 0.85);
  addEmber(stars(p * 0.8 + 3.0, 110.0, 3.4) * 0.9);
  float spikes = pow(abs(sin(angle * 12.0 + uMotion.z * 2.0)), 24.0);
  addEmber(exp(-abs(radius - 70.0 - 90.0 * spikes * uSound.x) / 4.0) * 0.6);
  addEmber(exp(-radius / 45.0) * (0.4 + 0.5 * uSound.w));
}`,
    // Deep space: drifting clouds, slow rings, a few bright stars.
    mist: `
float value(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n = i.x + i.y * 57.0;
  return mix(mix(hash(n), hash(n + 1.0), f.x), mix(hash(n + 57.0), hash(n + 58.0), f.x), f.y);
}
float cloud(vec2 p) { return value(p) * 0.55 + value(p * 2.07 + 11.0) * 0.3 + value(p * 4.31 + 23.0) * 0.15; }
void scene(vec2 q, vec2 p, float radius, float angle) {
  float t = uMotion.x;
  float swirl = angle + 110.0 / (radius + 120.0) + t * 0.03;
  vec2 around = vec2(cos(swirl), sin(swirl)) * (radius * 0.006 + 0.6);
  vec2 drift = vec2(sin(t * 0.03), cos(t * 0.02)) * 3.0;
  float first = cloud(around + drift);
  float second = cloud(around * 1.6 - drift.yx + first * 1.4);
  addEmber(smoothstep(0.42, 0.95, second) * (0.42 + 0.2 * uSound.w));
  addInk(smoothstep(0.55, 0.95, first * second * 1.7) * 0.2);

  float number;
  float ring = ringLine(radius * (1.0 + 0.05 * (first - 0.5)), 560.0, 0.7 + radius * 0.0015, number) * haze(radius, 90.0);
  addInk(ring * (0.13 + 0.12 * uSound.y));
  addEmber(line(abs(radius - 96.0 - 40.0 * uSound.x), 1.0) * 0.45);
  addEmber(exp(-radius / 60.0) * 0.55);

  vec2 grid = q / 46.0 + vec2(sin(t * 0.02) * 4.0, sin(t * 0.04));
  vec2 cell = floor(grid);
  float seed = hash(cell.x * 3.1 + cell.y * 17.7);
  vec2 at = vec2(hash(seed * 91.0), hash(seed * 47.0)) * 0.7 + 0.15;
  float star = exp(-length(grid - cell - at) * 46.0 * (0.9 - 0.4 * seed));
  addInk(star * step(0.6, seed) * (0.6 + 0.4 * sin(t * 0.7 + seed * 40.0)));
}`,
    // Square shaft of heavy panels that light up with the bass.
    block: `
void scene(vec2 q, vec2 p, float radius, float angle) {
  float c = cos(uMotion.z), s = sin(uMotion.z);
  vec2 turned = mat2(c, s, -s, c) * p;
  vec2 size = abs(turned);
  float square = max(size.x, size.y);
  float side = size.x > size.y ? (turned.x > 0.0 ? 0.0 : 1.0) : (turned.y > 0.0 ? 2.0 : 3.0);
  float across = (size.x > size.y ? turned.y : turned.x) / max(square, 1.0); // -1..1 along a side

  float v = 620.0 / max(square, 1.0) + uMotion.y;
  float row = floor(v);
  float column = floor((across + 1.0) * 2.0);
  float seed = hash(mod(row, 64.0) * 7.0 + column * 13.0 + side * 31.0);
  float depthGap = min(fract(v), 1.0 - fract(v)) * square * square / 620.0;
  float sideGap = abs((across + 1.0) * 2.0 - floor((across + 1.0) * 2.0 + 0.5)) * 0.5 * square;
  float gap = min(depthGap, sideGap);
  float inside = smoothstep(3.0, 3.0 + square * 0.025, gap);
  float lit = step(0.66, seed) * haze(square, 80.0);
  addEmber(inside * lit * (0.34 + 0.3 * uSound.w) * step(0.83, seed));
  addInk(inside * lit * 0.11 * (1.0 - step(0.83, seed)));
  addInk(line(depthGap, 0.6 + square * 0.005) * 0.3 * haze(square, 100.0));
  addEmber(line(sideGap, 0.6) * 0.28 * haze(square, 140.0));
  addEmber(line(abs(square - 92.0 - 30.0 * uSound.x), 4.0) * (0.55 + 0.3 * uSound.w));
  addEmber(exp(-square / 70.0) * (0.3 + 0.5 * uSound.w));
}`
  };

  const NAMES = ['uSize', 'uCenter', 'uMotion', 'uSound', 'uShow', 'uRays[0]', 'uStyles[0]', 'uPunch', 'uSnare', 'uEmber', 'uRim', 'uView'];

  // Returns a renderer, or null when this machine cannot do it in hardware.
  function createGlRenderer(canvas) {
    const gl = canvas.getContext('webgl', {
      alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false,
      powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true
    });
    if (!gl || gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS) < BEAMS * 2 + 11) return null;
    const programs = {};
    let isLost = false;

    function compile(type, source) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      return shader;
    }

    function build() {
      const vertex = compile(gl.VERTEX_SHADER, VERTEX);
      for (const [name, scene] of Object.entries(SCENES)) {
        const program = gl.createProgram();
        gl.attachShader(program, vertex);
        gl.attachShader(program, compile(gl.FRAGMENT_SHADER, COMMON + scene + MAIN));
        gl.bindAttribLocation(program, 0, 'position');
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
        const uniforms = NAMES.map((uniform) => gl.getUniformLocation(program, uniform));
        programs[name] = { program, uniforms };
      }
      // One triangle that covers the whole canvas.
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.clearColor(0, 0, 0, 0);
    }

    try {
      build();
    } catch (error) {
      console.warn('No WebGL visuals:', error.message);
      return null;
    }
    let view = { x0: 0, y0: 0, w: 1280, h: 720 };
    // The graphics driver can restart during a long evening.
    canvas.addEventListener('webglcontextlost', (event) => { event.preventDefault(); isLost = true; });
    canvas.addEventListener('webglcontextrestored', () => { build(); isLost = false; });

    return {
      kind: 'webgl',
      // The name of the graphics chip, when the browser tells it.
      get gpu() {
        const info = gl.getExtension('WEBGL_debug_renderer_info');
        return info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
      },
      setView(next) { view = next; },
      resize(width, height) {
        canvas.width = width;
        canvas.height = height;
        gl.viewport(0, 0, width, height);
      },
      begin() {
        if (!isLost) gl.clear(gl.COLOR_BUFFER_BIT);
      },
      draw(name, weight, frame, beams) {
        if (isLost) return;
        const { program, uniforms } = programs[name];
        gl.useProgram(program);
        gl.uniform2f(uniforms[0], canvas.width, canvas.height);
        gl.uniform4f(uniforms[1], frame.x, frame.y, frame.scale, frame.focus);
        gl.uniform4f(uniforms[2], frame.time, frame.travel, frame.spin, frame.warp);
        gl.uniform4f(uniforms[3], frame.bass, frame.mid, frame.high, frame.flash);
        gl.uniform4f(uniforms[4], frame.build, frame.shock, frame.dim, weight);
        gl.uniform4fv(uniforms[5], beams.rays);
        gl.uniform4fv(uniforms[6], beams.styles);
        gl.uniform1f(uniforms[7], frame.punch);
        gl.uniform1f(uniforms[8], frame.snare);
        gl.uniform3fv(uniforms[9], frame.color);
        gl.uniform1f(uniforms[10], frame.rim);
        gl.uniform4f(uniforms[11], view.x0, view.y0, view.w, view.h);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    };
  }

  window.createGlRenderer = createGlRenderer;
})();
