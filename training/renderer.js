// Only positions and bounds are shared with the pointer and inspector.
export function createRenderer(canvas, side, speed, onPaint, onResize) {
  const ctx = canvas.getContext('2d');
  const count = side * side;
  const xs = new Float32Array(count), ys = new Float32Array(count);
  const glyphs = new Map();
  const raster = document.createElement('canvas');
  raster.width = raster.height = 160;
  const pen = raster.getContext('2d', {willReadFrequently: true});
  const targetX = new Float32Array(count), targetY = new Float32Array(count);
  const power = new Float32Array(count);
  const previousPower = new Float32Array(count);
  const targetPower = new Float32Array(count);
  let morph;
  let width, height, orbRadius;
  const phosphor = '#bebaff';
  const dither = document.createElement('canvas');
  const pixels = dither.getContext('2d');
  const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  let field, image, falloff, brush, brushRadius;

  // A low-resolution phosphor layer keeps the halftone pitch independent of screen DPI.
  function prepareDither() {
    const pitch = Math.max(1.5, Math.min(width, height) / 180);
    dither.width = Math.ceil(width / pitch);
    dither.height = Math.ceil(height / pitch);
    const w = dither.width, h = dither.height;
    image = pixels.createImageData(w, h);
    field = new Float32Array(w * h);
    falloff = new Float32Array(w * h);
    const radius = orbRadius / pitch;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const r = Math.hypot(x - w / 2, y - h / 2) / radius;
        falloff[y * w + x] = Math.max(0, 1 - r * r) ** 2;
      }
    }
    brushRadius = Math.max(2, Math.round(radius / 6));
    brush = new Float32Array(2 * brushRadius + 1);
    for (let i = -brushRadius; i <= brushRadius; i++) {
      brush[i + brushRadius] = (1 - (i / brushRadius) ** 2) ** 3;
    }
  }

  function glow(phase, swarm) {
    const w = dither.width, h = dither.height;
    field.fill(0);
    // Splat a soft kernel at each neuron's current position before quantizing the sum.
    for (let i = 0; i < count; i++) {
      const cx = Math.round(xs[i] * w / width), cy = Math.round(ys[i] * h / height);
      const intensity = (.12 + power[i]) * (swarm ? .14 : .8);
      for (let y = Math.max(0, cy - brushRadius); y <= Math.min(h - 1, cy + brushRadius); y++) {
        const row = intensity * brush[y - cy + brushRadius];
        for (let x = Math.max(0, cx - brushRadius); x <= Math.min(w - 1, cx + brushRadius); x++) {
          field[y * w + x] += row * brush[x - cx + brushRadius];
        }
      }
    }
    const data = image.data;
    for (let y = 0; y < h; y++) {
      const scan = swarm ? .27 + .11 * Math.sin(y * .14 - phase) : 0;
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const light = field[i] + scan * falloff[i];
        const threshold = (bayer[(y & 3) * 4 + (x & 3)] + .5) / 16;
        const on = light > threshold;
        const j = 4 * i;
        data[j] = on ? 83 : 22;
        data[j + 1] = on ? 65 : 14;
        data[j + 2] = on ? 255 : 92;
        data[j + 3] = on ? 95 + light * 95 : light * 350;
      }
    }
    pixels.putImageData(image, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(dither, 0, 0, width, height);
  }

  function resize() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    orbRadius = Math.max(12, Math.min(width, height) / 2 - 24);
    const scale = window.devicePixelRatio;
    canvas.width = width * scale;
    canvas.height = height * scale;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    prepareDither();
    onResize();
  }

  function dot(x, y, radius) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, 2 * Math.PI);
    ctx.fill();
  }

  // Sample equal areas of each glyph in scanline order, preserving neuron identities.
  function glyph(character) {
    if (glyphs.has(character)) return glyphs.get(character);
    pen.clearRect(0, 0, 160, 160);
    pen.font = '132px Georgia, serif';
    pen.fillText(character, 8, 122);
    const pixels = pen.getImageData(0, 0, 160, 160).data;
    const points = [];
    let left = 160, right = 0, top = 160, bottom = 0;
    for (let i = 0; i < pixels.length / 4; i++) {
      if (pixels[4 * i + 3] < 128) continue;
      const x = i % 160, y = Math.floor(i / 160);
      points.push(i);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    const span = Math.max(right - left, bottom - top, 1);
    const coords = new Float32Array(2 * count);
    for (let i = 0; i < count; i++) {
      const pixel = points[Math.floor((i + .5) * points.length / count)];
      coords[2 * i] = (pixel % 160 - (left + right) / 2) / span;
      coords[2 * i + 1] = (Math.floor(pixel / 160) - (top + bottom) / 2) / span;
    }
    glyphs.set(character, coords);
    return coords;
  }

  function iris(radius, bits) {
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '12px monospace';
    ctx.strokeStyle = ctx.fillStyle = phosphor;
    ctx.shadowColor = '#6350ff';
    for (let i = 0; i < 8; i++) {
      const on = bits[i] === '1';
      const angle = (i - 2) * Math.PI / 4;
      ctx.globalAlpha = on ? 1 : .43;
      ctx.shadowBlur = on ? 8 * devicePixelRatio : 0;
      ctx.lineWidth = on ? 3 : 1;
      ctx.beginPath();
      ctx.arc(0, 0, radius, angle - .35, angle + .35);
      ctx.stroke();
      ctx.fillText(on ? '1' : '0', Math.cos(angle) * (radius + 14), Math.sin(angle) * (radius + 14));
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let tick = -6; tick <= 6; tick++) {
        const a = angle + tick * .055;
        const x = Math.cos(a), y = Math.sin(a);
        ctx.moveTo(x * (radius - 6), y * (radius - 6));
        ctx.lineTo(x * (radius - (tick ? 9 : 13)), y * (radius - (tick ? 9 : 13)));
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function draw({values, symbol, bits, position, spread, swarm, pinned, duration, freezePose}) {
    cancelAnimationFrame(morph);
    if (!width) return;
    const peak = Math.max(...values) || 1;
    const size = Math.min(width, height);
    const radius = orbRadius;
    const points = swarm && glyph(symbol);
    // Retarget from the last painted frame, even when a scrub interrupts a transition.
    previousPower.set(power);
    for (let i = 0; i < count; i++) {
      targetPower[i] = values[i] / peak;
      const scatter = spread * radius * .5;
      targetX[i] = swarm ? width / 2 + points[i * 2] * radius + Math.sin(i * 83) * scatter : (i % side + .5) * width / side;
      targetY[i] = swarm ? height / 2 + points[i * 2 + 1] * radius + Math.cos(i * 57) * scatter : (Math.floor(i / side) + .5) * height / side;
    }
    let previous = performance.now();
    let fraction = !duration ? 1 : 0;
    const dotSize = swarm ? radius / 98 : size / 120;
    function paint(now) {
      let blend = 1;
      if (fraction < 1) {
        const remaining = 1 - fraction;
        blend = Math.min(1, Math.max(0, now - previous) * speed() / (duration * remaining));
        fraction += remaining * blend;
        previous = now;
      }
      ctx.clearRect(0, 0, width, height);
      const ease = fraction * fraction * (3 - 2 * fraction);
      for (let i = 0; i < count; i++) {
        power[i] = previousPower[i] + (targetPower[i] - previousPower[i]) * ease;
        if (!freezePose) {
          xs[i] += (targetX[i] - xs[i]) * blend;
          ys[i] += (targetY[i] - ys[i]) * blend;
        }
      }
      glow((position + fraction) * .55, swarm);
      if (swarm) iris(radius, bits);
      ctx.fillStyle = '#ecebff';
      for (let i = 0; i < count; i++) {
        ctx.globalAlpha = (swarm ? .45 : .16) + (swarm ? .55 : .84) * Math.sqrt(power[i]);
        dot(xs[i], ys[i], dotSize * (.8 + 1.15 * power[i]));
      }
      ctx.globalAlpha = 1;
      if (pinned !== null) {
        ctx.fillStyle = 'rgba(0,0,0,.4)';
        ctx.fillRect(0, 0, width, height);
        ctx.fillStyle = '#fff';
        dot(xs[pinned], ys[pinned], 4);
        ctx.strokeStyle = '#fff';
        ctx.beginPath();
        ctx.arc(xs[pinned], ys[pinned], 11, 0, 2 * Math.PI);
        ctx.stroke();
      }
      onPaint(fraction === 1);
      if (fraction < 1) morph = requestAnimationFrame(paint);
    }
    paint(previous);
  }

  function clear() {
    cancelAnimationFrame(morph);
    ctx.clearRect(0, 0, width, height);
  }

  new ResizeObserver(resize).observe(canvas);
  return {
    draw, clear, xs, ys,
    get width() { return width; },
    get height() { return height; },
    get radius() { return orbRadius; },
  };
}
