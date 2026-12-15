// The spectrum ring: a ring of bars, a line or a filled shape that follows the sound one to one.
// The levels and the layout are separate from the drawing, so they can be tested without a screen.
(function (root) {
  const TAU = Math.PI * 2;
  const LOW_HZ = 40;
  const HIGH_HZ = 14000;
  const FLOOR = 0.25; // byte values under this are the noise floor of the analyser
  const CONTRAST = 1.3;
  const TILT = 0.9; // the high end is weaker in nearly all music, so it gets a lift
  const RISE_PER_SECOND = 60;
  const BASE_RADIUS = 112; // stage pixels at size 100 %
  const REACH = 1.1; // a full level reaches this many base radii outwards

  // One level (0..1) per band, spaced like hearing: many bands for the low end, fewer for the high end.
  function createLevels(count) {
    const levels = new Float32Array(count);
    const edges = new Float32Array(count + 1);
    let edgeKey = '';

    function setEdges(binHz) {
      const key = `${binHz.toFixed(3)}`;
      if (key === edgeKey) return;
      edgeKey = key;
      for (let i = 0; i <= count; i++) edges[i] = (LOW_HZ * Math.pow(HIGH_HZ / LOW_HZ, i / count)) / binHz; // in bins
    }

    // spectrum: byte values as from AnalyserNode.getByteFrequencyData. gain: 1 is normal. smoothing: 0..1.
    function update(spectrum, binHz, dt, gain = 1, smoothing = 0.45) {
      setEdges(binHz);
      const top = spectrum.length - 1;
      const rise = 1 - Math.exp(-dt * RISE_PER_SECOND);
      const fall = 1 - Math.exp(-dt * (4 + (1 - smoothing) * 28));
      for (let i = 0; i < count; i++) {
        const from = edges[i], to = edges[i + 1];
        let value;
        if (to - from < 1) {
          // narrower than one bin: read between the two nearest bins
          const at = Math.min(top, (from + to) / 2), low = Math.floor(at);
          value = spectrum[low] + (spectrum[Math.min(top, low + 1)] - spectrum[low]) * (at - low);
        } else {
          let peak = 0, sum = 0, n = 0;
          for (let b = Math.max(1, Math.round(from)); b <= Math.min(top, Math.round(to)); b++, n++) {
            peak = Math.max(peak, spectrum[b]);
            sum += spectrum[b];
          }
          value = n ? 0.6 * peak + 0.4 * (sum / n) : 0;
        }
        const lifted = Math.max(0, (value / 255 - FLOOR) / (1 - FLOOR));
        const goal = Math.min(1, Math.pow(lifted, CONTRAST) * (1 + TILT * i / (count - 1)) * gain);
        levels[i] += (goal - levels[i]) * (goal > levels[i] ? rise : fall);
      }
      return levels;
    }

    return { levels, update, count };
  }

  // Where the points of the ring lie. points = how many around; bass sits at the bottom. With mirror, left and
  // right are the same, so the low end is at the bottom and the high end at the top.
  function layout(levels, { points, mirror, radius, spin, strength = 1 }, out) {
    const count = levels.length;
    for (let p = 0; p < points; p++) {
      const t = p / points;
      const position = mirror ? (t < 0.5 ? t * 2 : (1 - t) * 2) : t;
      const at = position * (count - 1);
      const low = Math.floor(at), high = Math.min(count - 1, low + 1);
      const level = levels[low] + (levels[high] - levels[low]) * (at - low);
      const angle = Math.PI / 2 + t * TAU + spin;
      const cos = Math.cos(angle), sin = Math.sin(angle);
      const reach = radius + level * radius * REACH * strength;
      out.inner[p * 2] = cos * radius;
      out.inner[p * 2 + 1] = sin * radius;
      out.outer[p * 2] = cos * reach;
      out.outer[p * 2 + 1] = sin * reach;
    }
    return out;
  }

  const createLayout = (points) => ({ inner: new Float32Array(points * 2), outer: new Float32Array(points * 2) });

  // Colours of the glow and of the core, as 'r, g, b'.
  function paint(color, ember) {
    const ink = '238, 234, 240';
    const glow = `${Math.round(ember[0] * 255)}, ${Math.round(ember[1] * 255)}, ${Math.round(ember[2] * 255)}`;
    if (color === 'ember') return { glow, core: glow };
    if (color === 'ink') return { glow: ink, core: ink };
    return { glow, core: ink };
  }

  // Draws one frame on a 2D context of 1280 x 720 stage pixels, around (x, y).
  function draw(ctx, shape, options, view) {
    const { style, thickness, glow } = options;
    const width = 1.6 * thickness / 100;
    const colors = paint(options.color, view.ember);
    const alpha = view.alpha;
    const { inner, outer } = shape;
    const points = inner.length / 2;
    ctx.save();
    ctx.translate(view.x, view.y);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // a faint ring that is always there, so the shape has something to rise from
    ctx.beginPath();
    ctx.arc(0, 0, view.radius, 0, TAU);
    ctx.strokeStyle = `rgba(${colors.core}, ${0.22 * alpha})`;
    ctx.lineWidth = Math.max(1, width * 0.6);
    ctx.stroke();

    const path = (source) => {
      ctx.beginPath();
      if (style === 'bars') {
        for (let p = 0; p < points; p++) {
          ctx.moveTo(inner[p * 2], inner[p * 2 + 1]);
          ctx.lineTo(outer[p * 2], outer[p * 2 + 1]);
        }
        return;
      }
      // a closed smooth line through the middle of each pair of neighbours
      const at = (p, k) => source[((p + points) % points) * 2 + k];
      ctx.moveTo((at(0, 0) + at(points - 1, 0)) / 2, (at(0, 1) + at(points - 1, 1)) / 2);
      for (let p = 0; p < points; p++) ctx.quadraticCurveTo(at(p, 0), at(p, 1), (at(p, 0) + at(p + 1, 0)) / 2, (at(p, 1) + at(p + 1, 1)) / 2);
      ctx.closePath();
    };

    if (style === 'fill') {
      path(outer);
      const fill = ctx.createRadialGradient(0, 0, view.radius * 0.8, 0, 0, view.radius * 2.2);
      fill.addColorStop(0, `rgba(${colors.glow}, ${0.5 * alpha})`);
      fill.addColorStop(1, `rgba(${colors.glow}, 0)`);
      ctx.fillStyle = fill;
      ctx.fill();
    }
    // glow: wide and faint, twice, then the thin bright core
    const passes = [[width * 7, 0.07 * glow / 100], [width * 3.5, 0.16 * glow / 100], [width, 0.95]];
    for (const [line, level] of passes) {
      if (level <= 0) continue;
      path(outer);
      ctx.lineWidth = line;
      ctx.strokeStyle = `rgba(${line === width ? colors.core : colors.glow}, ${Math.min(1, level) * alpha})`;
      ctx.stroke();
    }
    ctx.restore();
  }

  const api = { createLevels, createLayout, layout, draw, paint, BASE_RADIUS, REACH };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.spectrumRing = api;
})(typeof window === 'object' ? window : this);
