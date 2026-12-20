const heading = document.querySelector('h1');
const canvas = heading.querySelector('canvas');
const ctx = canvas.getContext('2d');
const motion = matchMedia('(prefers-reduced-motion: no-preference) and (forced-colors: none)');
const theme = matchMedia('(prefers-color-scheme: dark)');
const particles = [];
const cell = 2;
const settleMs = 540;
let radius, paper, indigo, pointer, frame, lastTime, release;

// Sample the browser font only on first interaction. The heading itself stays
// selectable, and the canvas is completely transparent once the dust settles.
function sample() {
  const style = getComputedStyle(heading);
  const width = canvas.clientWidth, height = canvas.clientHeight;
  radius = parseFloat(style.fontSize) * .8;
  paper = style.getPropertyValue('--paper');
  indigo = theme.matches ? '#a59aff' : '#5041d6';
  canvas.width = width;
  canvas.height = height;
  ctx.font = `${style.fontSize} ${style.fontFamily}`;
  ctx.letterSpacing = style.letterSpacing;
  const metrics = ctx.measureText(heading.textContent);
  const baseline = (height + metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent) / 2;
  ctx.fillText(heading.textContent, -canvas.offsetLeft, baseline);
  const pixels = ctx.getImageData(0, 0, width, height).data;
  for (let y = cell / 2; y < height; y += cell) {
    for (let x = cell / 2; x < width; x += cell) {
      const alpha = pixels[(y * width + x) * 4 + 3] / 255;
      if (!alpha) continue;
      const angle = Math.random() * Math.PI * 2;
      const reach = 8 + Math.random() * radius * .7;
      particles.push({x, y, dx: Math.cos(angle) * reach, dy: Math.sin(angle) * reach - 6,
        size: .5 + alpha * Math.random() * .8, amount: 0});
    }
  }
  canvas.width = width * devicePixelRatio;
  canvas.height = height * devicePixelRatio;
  ctx.scale(devicePixelRatio, devicePixelRatio);
}

function paint(now) {
  const elapsed = Math.max(0, now - lastTime);
  lastTime = now;
  frame = null;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = paper;
  let moving = false;
  for (const p of particles) {
    const distance = pointer ? Math.hypot(p.x - pointer.x, p.y - pointer.y) : radius;
    const target = Math.max(0, Math.min(1, (1 - distance / radius) * 2));
    const speed = target > p.amount ? 42 : settleMs / 5;
    p.amount += (target - p.amount) * (1 - Math.exp(-elapsed / speed));
    if (Math.abs(p.amount - target) < .006) p.amount = target;
    else moving = true;
    if (!p.amount) continue;
    // Mask the stroke under each displaced fleck, never the rest of the name.
    ctx.globalAlpha = Math.min(1, p.amount * 1.6);
    ctx.fillRect(p.x - cell, p.y - cell, cell * 2, cell * 2);
  }
  ctx.fillStyle = indigo;
  for (const p of particles) {
    if (!p.amount) continue;
    ctx.globalAlpha = p.amount;
    ctx.beginPath();
    ctx.arc(p.x + p.dx * p.amount, p.y + p.dy * p.amount, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  if (moving) frame = requestAnimationFrame(paint);
}

function animate() {
  if (frame) return;
  lastTime = performance.now();
  frame = requestAnimationFrame(paint);
}

function dissolve(event) {
  if (!motion.matches) return;
  clearTimeout(release);
  if (!particles.length) sample();
  const bounds = canvas.getBoundingClientRect();
  pointer = {x: event.clientX - bounds.left, y: event.clientY - bounds.top};
  animate();
}

function restore(event) {
  if (!pointer) return;
  clearTimeout(release);
  // A tap can finish before the first animation frame.
  if (event?.pointerType === 'touch') {
    release = setTimeout(restore, 120);
    return;
  }
  pointer = null;
  animate();
}

function reset() {
  clearTimeout(release);
  cancelAnimationFrame(frame);
  frame = pointer = null;
  particles.length = 0;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}

heading.onpointerenter = heading.onpointermove = heading.onpointerdown = dissolve;
heading.onpointerleave = heading.onpointercancel = restore;
heading.onpointerup = event => { if (event.pointerType !== 'mouse') restore(event); };
window.addEventListener('blur', restore);
motion.onchange = theme.onchange = reset;
new ResizeObserver(reset).observe(heading);
