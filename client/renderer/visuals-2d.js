// Plain canvas drawing for machines without WebGL: the same tunnel and lasers, with fewer effects.
(function () {
  const INK = '#eeeaf0';
  let EMBER = '#ea4c36'; // or the colour of the clip
  const TAU = Math.PI * 2;
  const STAR_COUNT = 60;
  // Per mood: corners of the tunnel, ring spacing, line width, twist per ring, every how many rings ember.
  const LOOKS = {
    wave: { sides: 48, spacing: 900, width: 2, twist: 0, accent: 4 },
    pulse: { sides: 8, spacing: 760, width: 5, twist: 0, accent: 2 },
    spark: { sides: 6, spacing: 1100, width: 1.5, twist: 0.12, accent: 1 },
    mist: { sides: 36, spacing: 560, width: 1, twist: 0, accent: 5 },
    block: { sides: 4, spacing: 620, width: 6, twist: 0, accent: 3 }
  };

  function create2dRenderer(canvas) {
    const draw = canvas.getContext('2d');
    let shade = 1;

    function ring(look, frame, radius, turn) {
      draw.beginPath();
      for (let i = 0; i < look.sides; i++) {
        const angle = ((i + 0.5) / look.sides) * TAU + turn;
        const reach = radius * frame.scale / Math.cos(Math.PI / look.sides);
        draw.lineTo(frame.x + Math.cos(angle) * reach, frame.y + Math.sin(angle) * reach);
      }
      draw.closePath();
      draw.stroke();
    }

    function tunnel(look, weight, frame) {
      const travel = frame.travel;
      const first = Math.ceil(travel + look.spacing / 900);
      for (let number = first; number < first + 8; number++) {
        const radius = look.spacing / (number - travel);
        if (radius < 40) break;
        const isAccent = number % look.accent === 0;
        const fade = Math.min(1, (radius - 40) / 150);
        draw.strokeStyle = isAccent ? EMBER : INK;
        draw.lineWidth = look.width * (0.4 + radius / 500);
        draw.globalAlpha = weight * shade * fade * (isAccent ? 0.7 + 0.2 * frame.flash : 0.22);
        ring(look, frame, radius, -frame.spin - number * look.twist);
      }
    }

    function lasers(weight, beams) {
      for (let i = 0; i < beams.rays.length; i += 4) {
        const intensity = beams.styles[i];
        if (intensity <= 0.003) continue;
        const x = beams.rays[i], y = beams.rays[i + 1];
        const endX = x + beams.rays[i + 2] * 1500, endY = y + beams.rays[i + 3] * 1500;
        draw.strokeStyle = beams.styles[i + 1] > 0.5 ? INK : EMBER;
        draw.beginPath();
        draw.moveTo(x, y);
        draw.lineTo(endX, endY);
        draw.globalAlpha = weight * shade * intensity * 0.16;
        draw.lineWidth = beams.styles[i + 2] * 9;
        draw.stroke();
        draw.globalAlpha = weight * shade * intensity * 0.8;
        draw.lineWidth = beams.styles[i + 2] * 1.4;
        draw.stroke();
      }
    }

    function stars(weight, frame) {
      draw.fillStyle = INK;
      for (let i = 0; i < STAR_COUNT; i++) {
        const travel = (i * 0.618034 + frame.travel * 0.125) % 1;
        const radius = 40 + 900 * travel * travel;
        const angle = i * 2.39996;
        draw.globalAlpha = weight * shade * travel * 0.7;
        draw.fillRect(frame.x + Math.cos(angle) * radius, frame.y + Math.sin(angle) * radius, 2, 2);
      }
    }

    let view = { x0: 0, y0: 0, w: 1280, h: 720 };

    return {
      kind: '2d',
      setView(next) { view = next; },
      resize(width, height) {
        canvas.width = width;
        canvas.height = height;
        const k = width / view.w;
        draw.setTransform(k, 0, 0, height / view.h, -view.x0 * k, -view.y0 * height / view.h);
      },
      begin() {
        draw.globalAlpha = 1;
        draw.clearRect(view.x0, view.y0, view.w, view.h);
      },
      draw(name, weight, frame, beams) {
        // No per-pixel masks here: the whole picture is calmer on the QR screen instead.
        shade = frame.dim * (1 - 0.5 * frame.focus);
        EMBER = `rgb(${frame.color.map((value) => Math.round(value * 255)).join(',')})`;
        tunnel(LOOKS[name], weight, frame);
        stars(weight, frame);
        lasers(weight, beams);
        if (frame.shock < 1.6) {
          const fade = 1 - frame.shock / 1.6;
          draw.strokeStyle = EMBER;
          draw.lineWidth = 3 + 7 * fade;
          draw.globalAlpha = weight * shade * fade * fade;
          draw.beginPath();
          draw.arc(frame.x, frame.y, (60 + frame.shock * 700) * frame.scale, 0, TAU);
          draw.stroke();
        }
        if (frame.snare >= 0.04) {
          draw.fillStyle = '#eeeaf0';
          draw.globalAlpha = Math.min(1, weight * shade * frame.snare);
          draw.fillRect(view.x0, frame.y - 1 - 3 * frame.snare, view.w, 2 + 6 * frame.snare);
        }
        draw.fillStyle = EMBER;
        for (let i = 3; i > 0; i--) {
          draw.globalAlpha = weight * shade * (0.08 + 0.06 * frame.flash);
          draw.beginPath();
          draw.arc(frame.x, frame.y, i * (24 + 10 * frame.bass) * frame.scale, 0, TAU);
          draw.fill();
        }
        draw.globalAlpha = 1;
      }
    };
  }

  window.create2dRenderer = create2dRenderer;
})();
