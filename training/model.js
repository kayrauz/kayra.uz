import {createRenderer} from './renderer.js';
import {createDiagram} from './diagram.js';
import {loadHistory, loadSnapshot} from './snapshots.js';

const el = id => document.getElementById(id);
const step = el('step'), byte = el('byte'), play = el('play');
const layerButtons = [el('first'), el('second')];
let layer = 0;
const canvas = el('neurons');
const motion = matchMedia('(prefers-reduced-motion: no-preference)');
let side, count, renderer, diagram, snapshot;
let frames, bytes, activations, request, timer;
let tape = '';
let selected = 119, swarm = true;
let viewTransitionEnd = 0;

const magnet = el('magnet');
const probe = el('probe');
const preview = el('preview');
const byteMs = 125;
const hoverSpeed = 1 / 16;
let hovered = -1;

let tracing = false;
function speed() {
  return tracing || canvas.classList.contains('slow') ? hoverSpeed : 1;
}

function nearestNeuron(x, y, radius) {
  const {xs, ys} = renderer;
  let nearest = radius * radius;
  let index = -1;
  for (let i = 0; i < count; i++) {
    const distance = (x - xs[i]) ** 2 + (y - ys[i]) ** 2;
    if (distance < nearest) {
      nearest = distance;
      index = i;
    }
  }
  return index;
}

function outsideOrb(x, y) {
  const {width, height, radius} = renderer;
  return swarm && Math.hypot(x - width / 2, y - height / 2) > radius;
}

const captureRadius = 26;
const releaseRadius = 34;
const directHitRadius = 18;
const switchMargin = 3;
let pointerX, pointerY, targetLeft, targetTop, dotX, dotY, pullFrame, lastMove;

// The highlight stays on the neuron. Only the cursor and its label have inertia.
function pull(now) {
  pullFrame = null;
  const dx = dotX - targetLeft, dy = dotY - targetTop;
  const easingMs = hovered < 0 ? 18 : 48;
  const decay = Math.exp(-Math.max(0, now - lastMove) / easingMs);
  lastMove = now;
  const moving = motion.matches && (dx * dx + dy * dy) * decay * decay > .01;
  dotX = targetLeft + (moving ? dx * decay : 0);
  dotY = targetTop + (moving ? dy * decay : 0);
  probe.style.transform = `translate(${dotX - targetLeft}px, ${dotY - targetTop}px)`;
  if (moving) pullFrame = requestAnimationFrame(pull);
}

function placeMagnet(x, y) {
  if (magnet.hidden) {
    dotX = pointerX;
    dotY = pointerY;
    magnet.hidden = false;
  } else if (x === targetLeft && y === targetTop) return;
  targetLeft = x;
  targetTop = y;
  magnet.style.transform = `translate(${x}px, ${y}px)`;
  if (!pullFrame) {
    lastMove = performance.now();
    pull(lastMove);
  } else {
    // Keep the cursor in place until the next animation frame.
    probe.style.transform = `translate(${dotX - x}px, ${dotY - y}px)`;
  }
}

function hidePreview() {
  cancelAnimationFrame(pullFrame);
  pullFrame = null;
  hovered = -1;
  preview.hidden = true;
  magnet.hidden = true;
  magnet.classList.remove('locked');
  el('value').value = canvas.getAttribute('aria-valuetext') || '';
}

function clearHover() {
  canvas.classList.remove('slow');
  hidePreview();
}

function updatePreview() {
  const {xs, ys} = renderer;
  const next = nearestNeuron(pointerX, pointerY, captureRadius);
  // A small dead band stops dense clusters switching on every subpixel movement.
  if (hovered < 0) hovered = next;
  else if (next !== hovered) {
    const distance = Math.hypot(pointerX - xs[hovered], pointerY - ys[hovered]);
    const nearer = next >= 0 && Math.hypot(pointerX - xs[next], pointerY - ys[next]) + switchMargin < distance;
    if (distance > releaseRadius || nearer) hovered = next;
  }
  canvas.classList.toggle('slow', swarm || hovered >= 0);
  if (hovered < 0) {
    if (!preview.hidden) {
      preview.hidden = true;
      magnet.classList.remove('locked');
      el('value').value = canvas.getAttribute('aria-valuetext');
    }
    placeMagnet(pointerX, pointerY);
    return;
  }
  magnet.classList.add('locked');
  preview.hidden = false;
  const value = activations[(byte.valueAsNumber - 1) * count + hovered];
  const text = `Neuron ${hovered + 1} · ${value.toFixed(3)}`;
  placeMagnet(xs[hovered], ys[hovered]);
  if (preview.textContent !== text) preview.textContent = text;
  if (el('value').value !== text) el('value').value = text;
}

canvas.onpointerenter = canvas.onpointermove = event => {
  if (event.pointerType === 'touch' || !activations || !inspector.hidden) return;
  const {offsetX: x, offsetY: y} = event;
  if (outsideOrb(x, y)) return clearHover();
  pointerX = x;
  pointerY = y;
  updatePreview();
};
canvas.onpointerleave = canvas.onpointercancel = clearHover;
const inspector = el('inspector');
const trace = el('trace').getContext('2d');
const peakButton = el('peak');
let peakIndex;

function inspect() {
  const index = byte.valueAsNumber - 1;
  const activity = i => activations[i * count + selected];
  peakIndex = 0;
  for (let i = 1; i < bytes.length; i++) {
    if (activity(i) > activity(peakIndex)) peakIndex = i;
  }
  const maximum = activity(peakIndex);
  const current = activity(index);
  el('identity').textContent = `Layer ${layer + 1} · Neuron ${selected + 1}`;
  el('response').textContent = `Byte ${index + 1} · ${current ? `Activation ${current.toFixed(3)}` : 'Inactive'}`;
  peakButton.disabled = !maximum || index === peakIndex;
  peakButton.textContent = !maximum ? 'Inactive across all bytes' : index === peakIndex
    ? 'Strongest response here' : `Jump to peak at byte ${peakIndex + 1} →`;

  const bars = 35;
  const first = Math.max(0, Math.min(index - Math.floor(bars / 2), bytes.length - bars));
  el('range').textContent = `Bytes ${first + 1}–${first + bars} · current in white`;
  const {width: w, height: h} = trace.canvas;
  trace.clearRect(0, 0, w, h);
  for (let i = 0; i < bars; i++) {
    const active = first + i === index;
    const bar = Math.max(2, h * activity(first + i) / (maximum || 1));
    trace.fillStyle = active ? '#fff' : '#8c83e7';
    trace.fillRect(i * w / bars, h - bar, w / bars - 3, bar);
    if (active) trace.fillRect(i * w / bars, 0, w / bars - 3, 3);
  }

  // Keep the selected dot clear. On short screens the popup can overlap the caption.
  const {xs, ys, width, height} = renderer;
  const x = xs[selected], y = ys[selected];
  const gap = 18, wBox = inspector.offsetWidth, hBox = inspector.offsetHeight;
  const left = Math.max(0, Math.min(x - wBox / 2, width - wBox));
  const bounds = canvas.getBoundingClientRect();
  const above = y + gap + hBox > height && bounds.top + y > hBox + gap;
  const top = above ? y - gap - hBox : y + gap;
  inspector.style.left = `${left}px`;
  inspector.style.top = `${Math.max(4 - bounds.top, Math.min(top, innerHeight - bounds.top - hBox - 4))}px`;
}

peakButton.onclick = () => {
  byte.value = peakIndex + 1;
  playback(false);
  canvas.focus({preventScroll: true});
  render();
};
let resumeOnDismiss = false;

function pinNeuron(index, freezePose = false) {
  if (inspector.hidden) {
    const wasPlaying = Boolean(timer);
    stop();
    resumeOnDismiss = wasPlaying;
  }
  clearHover();
  selected = index;
  inspector.hidden = false;
  draw(0, freezePose);
}

function closeInspector() {
  inspector.hidden = true;
  if (resumeOnDismiss && byte.value !== byte.max) animate();
  else draw();
}

function dismiss() {
  canvas.focus({preventScroll: true});
  closeInspector();
}
el('dismiss').onclick = dismiss;
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    hidePreview();
    if (!inspector.hidden) dismiss();
  }
});

function onPaint(settled) {
  if (settled && !inspector.hidden) inspect();
  if (!magnet.hidden) updatePreview();
}

function draw(duration = 0, freezePose = false) {
  if (!activations) return;
  const position = byte.valueAsNumber;
  const values = activations.subarray((position - 1) * count, position * count);
  renderer.draw({
    values, position, swarm, freezePose,
    bits: el('bits').textContent,
    symbol: el('symbol').textContent,
    pinned: inspector.hidden ? null : selected,
    spread: 1 - frames[step.value].correct / bytes.length,
    duration: motion.matches ? duration : 0,
  });
  const reading = `Neuron ${selected + 1} · ${values[selected].toFixed(3)}`;
  if (hovered < 0) el('value').value = reading;
  canvas.setAttribute('aria-valuenow', selected + 1);
  canvas.setAttribute('aria-valuetext', reading);
}

function view(isSwarm) {
  if (swarm === isSwarm) return;
  clearHover();
  swarm = isSwarm;
  el('hint').firstElementChild.textContent = swarm ? 'Hover inside the orb to slow down. ' : 'Hover over a dot to slow down. ';
  el('swarm').setAttribute('aria-pressed', swarm);
  el('grid').setAttribute('aria-pressed', !swarm);
  const duration = inspector.hidden && motion.matches ? 550 : 0;
  viewTransitionEnd = performance.now() + duration;
  draw(duration);
}
el('swarm').onclick = () => view(true);
el('grid').onclick = () => view(false);
canvas.onpointerdown = event => {
  if (!activations) return;
  const {offsetX: x, offsetY: y} = event;
  const {xs, ys} = renderer;
  const locked = event.pointerType !== 'touch' && hovered >= 0 &&
    Math.hypot(x - xs[hovered], y - ys[hovered]) <= releaseRadius;
  const index = locked ? hovered : nearestNeuron(x, y, directHitRadius);
  if (outsideOrb(x, y) || index < 0) {
    if (!inspector.hidden) dismiss();
    return;
  }
  pinNeuron(index, true);
};
canvas.onkeydown = event => {
  if (!activations) return;
  const delta = {ArrowLeft: -1, ArrowRight: 1, ArrowUp: -side, ArrowDown: side, Home: -count, End: count}[event.key];
  if (!delta && event.key !== 'Enter' && event.key !== ' ') return;
  event.preventDefault();
  pinNeuron(Math.max(0, Math.min(count - 1, selected + (delta || 0))));
};

el('network').onpointerenter = event => { tracing = event.pointerType !== 'touch'; };
el('network').onpointerleave = () => { tracing = false; };

function updateDiagram() {
  diagram.update(snapshot, byte.valueAsNumber - 1, el('bits').textContent, layer);
}

layerButtons.forEach((button, index) => {
  button.onclick = () => {
    if (index === layer) return;
    clearHover();
    if (!inspector.hidden) closeInspector();
    layerButtons[layer].setAttribute('aria-pressed', false);
    layer = index;
    button.setAttribute('aria-pressed', true);
    if (!snapshot) return;
    activations = snapshot.layers[layer];
    updateDiagram();
    draw(byteMs * speed());
  };
});

function progress(input) {
  const fraction = (input.value - input.min) / (input.max - input.min);
  input.style.setProperty('--progress', `${100 * fraction}%`);
}

function render() {
  const end = byte.valueAsNumber;
  progress(byte);
  el('position').textContent = `${end} / ${bytes.length}`;
  el('bits').textContent = bytes[end - 1].toString(2).padStart(8, '0');
  el('prefix').textContent = tape.slice(Math.max(0, end - 65), end - 1);
  el('symbol').textContent = tape[end - 1] === ' ' ? '␣' : tape[end - 1];
  el('suffix').textContent = tape.slice(end, end + 64);
  updateDiagram();
  // A new byte can arrive before the dots finish changing layouts.
  const duration = swarm ? (timer ? 95 : 0) : byteMs;
  draw(Math.max(duration, viewTransitionEnd - performance.now()));
}

function playback(running) {
  const action = running ? 'Pause' : byte.value === byte.max ? 'Replay' : 'Play';
  play.setAttribute('aria-label', action);
  play.title = action;
  play.querySelector('path').setAttribute('d', running ? 'M4 3h4v14H4zM12 3h4v14h-4z' : 'M5 3l12 7-12 7z');
}
function stop() {
  resumeOnDismiss = false;
  cancelAnimationFrame(timer);
  timer = null;
  playback(false);
  diagram.draw();
}
function animate() {
  resumeOnDismiss = false;
  inspector.hidden = true;
  if (byte.value === byte.max) byte.value = 1;
  let position = byte.valueAsNumber;
  let previous = performance.now();
  playback(true);
  function tick(now) {
    // Integrate each frame so changing speed never jumps or rewinds the tape.
    position += Math.max(0, now - previous) * speed() / byteMs;
    previous = now;
    const next = Math.min(bytes.length, Math.floor(position));
    if (next !== byte.valueAsNumber) {
      byte.value = next;
      render();
    }
    if (next === bytes.length) stop();
    else {
      if (motion.matches) diagram.draw(position - next);
      timer = requestAnimationFrame(tick);
    }
  }
  render();
  timer = requestAnimationFrame(tick);
}
play.onclick = () => {
  if (!timer) return animate();
  stop();
  draw();
};
byte.oninput = () => { stop(); render(); };

async function showFrame() {
  progress(step);
  const frame = frames[step.value];
  bytes = Uint8Array.from(atob(frame.data), c => c.charCodeAt(0));
  // Keep the cursor aligned to raw bytes even inside multibyte UTF-8 characters.
  tape = Array.from(bytes, b => b === 10 ? '↵' : b >= 32 && b <= 126 ? String.fromCharCode(b) : '·').join('');
  el('iteration').textContent = frame.step;
  el('score').textContent = `${frame.correct}/${bytes.length} correct`;
  clearHover();
  activations = snapshot = null;
  renderer.clear();
  inspector.hidden = true;
  el('value').value = 'Loading…';
  render();
  request?.abort();
  request = new AbortController();
  const {signal} = request;
  try {
    const data = await loadSnapshot(frame.step, signal);
    if (signal.aborted) return;
    snapshot = data;
    activations = data.layers[layer];
    updateDiagram();
    draw(swarm ? 0 : byteMs);
  } catch (error) {
    if (signal.aborted) return;
    el('value').value = 'Activations unavailable';
  }
}

async function start() {
  const history = await loadHistory();
  count = history.width;
  side = Math.sqrt(count);
  canvas.setAttribute('aria-valuemax', count);
  el('legend').textContent = `${count / history.groups} neurons per dot · strongest incoming paths`;
  renderer = createRenderer(canvas, side, speed, onPaint, draw);
  diagram = createDiagram(el('paths'), count, history.groups);
  frames = history.frames;
  step.value = step.max = frames.length - 1;
  byte.value = byte.max = history.length;
  step.oninput = () => { stop(); showFrame(); };
  playback(false);
  el('status').hidden = true;
  el('demo').hidden = false;
  motion.onchange = () => { stop(); draw(); };
  await showFrame();
  if (activations && !timer && motion.matches) animate();
}
start().catch(() => { el('status').textContent = 'Could not load the training history. Reload to try again.'; });
