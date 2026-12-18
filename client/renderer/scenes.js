// The scenes next to the orbit tunnel: six pictures drawn in 2D that move to the same sound.
// Each scene gets the same input and draws on a transparent canvas of stage pixels: 1280 x 720, or more when the picture fills the screen.
(function (root) {
  let W = 1280, H = 720; // of the part of the stage that is drawn; set for every picture
  const TAU = Math.PI * 2;
  const NAMES = ['equalizer', 'speaker', 'scope', 'lava', 'glitch', 'grid'];
  const EMBER = [234, 76, 54];
  const INK = [238, 234, 240];

  const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
  const rgba = (color, alpha) => `rgba(${color[0] | 0},${color[1] | 0},${color[2] | 0},${clamp(alpha).toFixed(3)})`;
  const tint = (input) => (input.color ? input.color.map((value) => value * 255) : EMBER);

  // input: { time (s), dt (s), levels (Float32Array 0..1, low to high), wave (Uint8Array), bass, punch, flash, snare,
  //          high, energy (0..1), x, y, scale (where the middle is, in stage pixels), color ([r, g, b] 0..1),
  //          view ({ x0, y0, w, h }: the part of the stage on the canvas) }
  function createScenes() {
    const peaks = new Float32Array(32);
    const blobs = Array.from({ length: 5 }, (_, i) => ({ phase: i * 1.7, speed: 0.17 + i * 0.05, size: 70 + i * 14 }));
    const waves = Array.from({ length: 4 }, () => ({ age: 9 }));
    let gridSpeed = 0, lastPush = 0, lastWave = 0, tear = 0, gridTravel = 0, shift = 0, shiftTarget = 0, lastSnare = 0;

    function equalizer(ctx, input) {
      const count = peaks.length, gap = 6, width = (W - 80) / count - gap, ember = tint(input);
      const floor = H - 70, reach = H * 0.5;
      for (let i = 0; i < count; i++) {
        const level = clamp(input.levels[Math.min(input.levels.length - 1, Math.floor(i * input.levels.length / count))] * (1 + 0.25 * input.punch));
        const height = 6 + level * reach, x = 40 + i * (width + gap);
        peaks[i] = Math.max(level, peaks[i] - input.dt * 0.45);
        ctx.fillStyle = rgba(i % 5 === 2 ? ember : INK, 0.5);
        ctx.fillRect(x, floor - height, width, height);
        ctx.fillStyle = rgba(ember, 1);
        ctx.fillRect(x, floor - 6 - peaks[i] * reach - 8, width, 4); // the peak that falls back slowly
      }
      ctx.fillStyle = rgba(INK, 0.25);
      ctx.fillRect(40, floor + 6, W - 80, 2);
    }

    // A fat woofer: the cone pumps out on the bass and the kick sends a ring of air over it.
    function speaker(ctx, input) {
      const x = input.x, y = input.y, ember = tint(input), base = 215 * input.scale;
      for (const wave of waves) wave.age += input.dt;
      if (input.punch > 0.8 && input.time - lastWave > 0.16) {
        lastWave = input.time;
        const free = waves.find((wave) => wave.age > 0.9) || waves[0];
        free.age = 0;
      }
      const push = clamp(0.6 * input.bass + 0.5 * input.punch, 0, 1.2); // how far the cone is out
      // The box and its four screws.
      ctx.fillStyle = rgba([34, 34, 34], 0.96);
      ctx.beginPath(); ctx.arc(x, y, base * 1.16, 0, TAU); ctx.fill();
      ctx.fillStyle = rgba([60, 58, 62], 0.95);
      for (let i = 0; i < 4; i++) {
        const angle = Math.PI / 4 + i * Math.PI / 2;
        ctx.beginPath(); ctx.arc(x + Math.cos(angle) * base * 1.05, y + Math.sin(angle) * base * 1.05, base * 0.035, 0, TAU); ctx.fill();
      }
      // The rubber edge that moves along, lighter when the high end is there.
      ctx.strokeStyle = rgba(INK, 0.22 + 0.25 * input.high + 0.2 * push);
      ctx.lineWidth = base * 0.09;
      ctx.beginPath(); ctx.arc(x, y, base * (1 + 0.025 * push), 0, TAU); ctx.stroke();
      // The cone: dark at the edge, lighter in the middle, with ribs that spread out when it is pushed.
      const cone = base * (0.93 + 0.035 * push);
      const shade = ctx.createRadialGradient(x - cone * 0.15, y - cone * 0.2, cone * 0.1, x, y, cone);
      shade.addColorStop(0, rgba([86, 82, 90], 1)); shade.addColorStop(0.6, rgba([52, 50, 54], 1)); shade.addColorStop(1, rgba([30, 29, 32], 1));
      ctx.fillStyle = shade;
      ctx.beginPath(); ctx.arc(x, y, cone, 0, TAU); ctx.fill();
      ctx.lineWidth = 2;
      for (let ring = 1; ring <= 5; ring++) {
        const r = cone * (0.34 + ring * 0.115) * (1 + 0.012 * push * ring);
        ctx.strokeStyle = rgba(INK, 0.08 + 0.07 * (ring % 2) + 0.1 * push);
        ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
      }
      // The ring of air of a kick.
      for (const wave of waves) {
        if (wave.age > 0.8) continue;
        const t = wave.age / 0.8;
        ctx.strokeStyle = rgba(ember, 0.7 * (1 - t));
        ctx.lineWidth = base * 0.06 * (1 - t) + 1;
        ctx.beginPath(); ctx.arc(x, y, base * (0.3 + 0.95 * t), 0, TAU); ctx.stroke();
      }
      // The dust cap in the middle comes forward with the cone.
      const cap = base * (0.3 + 0.07 * push);
      const dome = ctx.createRadialGradient(x - cap * 0.3, y - cap * 0.35, cap * 0.05, x, y, cap);
      dome.addColorStop(0, rgba([255, 150, 120], 1)); dome.addColorStop(0.45, rgba(ember, 1)); dome.addColorStop(1, rgba([ember[0] * 0.55, ember[1] * 0.55, ember[2] * 0.55], 1));
      ctx.fillStyle = dome;
      ctx.beginPath(); ctx.arc(x, y, cap, 0, TAU); ctx.fill();
      ctx.fillStyle = rgba(INK, 0.28 + 0.2 * input.flash);
      ctx.beginPath(); ctx.ellipse(x - cap * 0.28, y - cap * 0.4, cap * 0.28, cap * 0.14, -0.6, 0, TAU); ctx.fill();
    }

    function scope(ctx, input) {
      const ember = tint(input), points = 256, step = W / (points - 1);
      tear = Math.max(0, tear - input.dt * 7);
      if (input.punch > 0.8) tear = 1;
      ctx.strokeStyle = rgba(INK, 0.06); ctx.lineWidth = 1;
      for (let i = 1; i < 8; i++) { ctx.beginPath(); ctx.moveTo(0, i * H / 8); ctx.lineTo(W, i * H / 8); ctx.stroke(); }
      for (const [color, width, gain, alpha, dy] of [[INK, 1.5, 0.8, 0.45, 0], [ember, 4, 1.1, 0.9, 0]]) {
        ctx.strokeStyle = rgba(color, alpha); ctx.lineWidth = width; ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let i = 0; i < points; i++) {
          const sample = input.wave ? (input.wave[Math.floor(i * (input.wave.length - 1) / (points - 1))] - 128) / 128 : Math.sin(i * 0.2 + input.time * 3) * 0.3;
          // On a kick, slices of the line jump sideways.
          const slice = Math.floor(i / 12), jump = tear > 0 ? Math.sin(slice * 12.9898 + input.time * 40) * 70 * tear : 0;
          const px = i * step + jump, py = H / 2 + dy + sample * H * 0.38 * gain * (0.6 + 0.8 * input.energy);
          if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
        }
        ctx.stroke();
      }
    }

    function lava(ctx, input) {
      const ember = tint(input);
      ctx.globalCompositeOperation = 'lighter';
      for (const blob of blobs) {
        blob.phase += input.dt * blob.speed * (1 + input.energy);
        const wobble = 1 + 0.45 * input.bass + 0.35 * input.punch;
        const bx = input.x + Math.sin(blob.phase * 1.3) * 230 * input.scale, by = input.y + Math.cos(blob.phase) * 170 * input.scale;
        const rx = blob.size * wobble * input.scale * 1.6, ry = blob.size * (1 + 0.15 * input.bass) * input.scale * (1.6 - 0.5 * input.punch);
        ctx.save();
        ctx.translate(bx, by); ctx.scale(1, ry / rx);
        const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
        gradient.addColorStop(0, rgba(ember, 0.85)); gradient.addColorStop(0.55, rgba(ember, 0.35)); gradient.addColorStop(1, rgba(ember, 0));
        ctx.fillStyle = gradient;
        ctx.beginPath(); ctx.arc(0, 0, rx, 0, TAU); ctx.fill();
        ctx.restore();
      }
      ctx.globalCompositeOperation = 'source-over';
    }

    function glitch(ctx, input) {
      const ember = tint(input);
      if (input.snare > 0.6 && input.time - lastSnare > 0.18) { lastSnare = input.time; shiftTarget = (Math.random() - 0.5) * 120; }
      shift += (shiftTarget - shift) * Math.min(1, input.dt * 30);
      shiftTarget *= Math.exp(-input.dt * 6);
      const bands = 9;
      for (let i = 0; i < bands; i++) {
        const level = clamp(input.levels[Math.min(input.levels.length - 1, Math.floor(i * input.levels.length / bands / 1.6))]);
        const y = 60 + i * (H - 120) / bands, height = (H - 120) / bands - 10, width = 280 + level * 760 + input.bass * 120;
        const x = (W - width) / 2 + Math.sin(i * 2.1 + input.time * 0.6) * 40, jump = shift * (i % 2 ? 1 : -1);
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = rgba(ember, 0.55); ctx.fillRect(x + jump, y, width, height);
        ctx.fillStyle = rgba([60, 200, 230], 0.22 + 0.2 * Math.abs(shift) / 60); ctx.fillRect(x - jump * 0.6, y + 3, width, height); // the split colour layer
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = rgba(INK, 0.5 + 0.3 * level); ctx.fillRect(x, y + height * 0.4, width * 0.9, height * 0.2);
      }
      ctx.fillStyle = rgba([21, 21, 21], 0.35);
      for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 1); // scan lines
    }

    function grid(ctx, input) {
      const ember = tint(input), horizon = input.y + 40 * input.scale, cx = input.x, radius = 120 * input.scale * (1 + 0.04 * input.punch);
      // The grid rolls on with the beat: every kick gives it a push that dies away before the next one.
      if (input.punch > 0.8 && input.time - lastPush > 0.15) { lastPush = input.time; gridSpeed = Math.min(5, gridSpeed + 2.2); }
      gridSpeed *= Math.exp(-input.dt * 4.5);
      gridTravel = (gridTravel + input.dt * (0.08 + 0.25 * input.energy + gridSpeed)) % 1;
      // The sun, with gaps that grow towards the bottom.
      for (let i = 0; i < 22; i++) {
        const top = horizon - radius * 2 + i * (radius * 2 / 22), thick = radius * 2 / 22, gap = Math.max(0, (i - 8) * 0.18);
        if (thick - gap <= 0.5) continue;
        const dy = Math.abs(top + thick / 2 - (horizon - radius)), half = Math.sqrt(Math.max(0, radius * radius - dy * dy));
        ctx.fillStyle = rgba(ember, 0.9); ctx.fillRect(cx - half, top, half * 2, thick - gap);
      }
      ctx.strokeStyle = rgba(ember, 0.55 + 0.3 * input.bass); ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(0, horizon); ctx.lineTo(W, horizon); ctx.stroke();
      ctx.strokeStyle = rgba(INK, 0.28);
      for (let i = -14; i <= 14; i++) { ctx.beginPath(); ctx.moveTo(cx + i * 14, horizon); ctx.lineTo(cx + i * 150, H); ctx.stroke(); }
      for (let i = 0; i < 12; i++) {
        const t = (i + gridTravel) / 12, y = horizon + (H - horizon) * t * t;
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
      }
    }

    const draw = { equalizer, speaker, scope, lava, glitch, grid };
    const local = {};
    return {
      draw(ctx, name, input, alpha) {
        if (!draw[name] || alpha <= 0.003) return;
        const view = input.view || { x0: 0, y0: 0, w: 1280, h: 720 };
        W = view.w;
        H = view.h;
        // Every scene thinks in its own picture, from (0, 0) at the top left.
        Object.assign(local, input, { x: input.x - view.x0, y: input.y - view.y0 });
        ctx.save();
        ctx.translate(view.x0, view.y0);
        ctx.globalAlpha = clamp(alpha);
        draw[name](ctx, local);
        ctx.restore();
      }
    };
  }

  const api = { createScenes, SCENE_NAMES: NAMES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.scenes = api;
})(typeof window !== 'undefined' ? window : globalThis);
