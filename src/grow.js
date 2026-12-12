import './style.css';
import './grow.css';
import NCA from './nca.js';
import weights from './nca-hippo.json';

const BG = [0x1a / 255, 0x1a / 255, 0x1a / 255]; // matches --bg-color

// Trained on 72x72, run on 144x144 so there's room to plant more hippos.
const GRID = 144;
// A grown hippo reaches 19 cells left/right of its seed and 13 up/down. These keep a
// new one clear of the others and the edges, which it never learned to handle.
const SEED_CLEARANCE = 25;
const SEED_EDGE_MARGIN = 24;

const nca = new NCA(weights, GRID);
nca.reset();

const canvas = document.getElementById('grow-canvas');
canvas.width = canvas.height = nca.size;
const ctx = canvas.getContext('2d');
const image = ctx.createImageData(nca.size, nca.size);

let running = true;
let stepsPerFrame = 1;
let radius = 8;
let brush = 'erase';
let view = 'colour';

const stepsEl = document.getElementById('grow-steps');
const fpsEl = document.getElementById('grow-fps');

function draw() {
  nca.draw(image, view, BG);
  ctx.putImageData(image, 0, 0);
  stepsEl.textContent = nca.steps;
}

let frames = 0, lastFps = performance.now();
function loop(now) {
  if (running) {
    for (let i = 0; i < stepsPerFrame; i++) nca.step();
    frames++;
  }
  draw();
  if (now - lastFps > 1000) {
    fpsEl.textContent = running ? `${Math.round(frames * stepsPerFrame * 1000 / (now - lastFps))} steps/s` : 'paused';
    frames = 0; lastFps = now;
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// --- Controls ---
const toggle = document.getElementById('grow-toggle');
toggle.addEventListener('click', () => {
  running = !running;
  toggle.textContent = running ? 'Pause' : 'Play';
});
document.getElementById('grow-reset').addEventListener('click', () => nca.reset());

const bindRange = (id, set) => {
  const input = document.getElementById(id);
  const label = document.getElementById(`${id}-value`);
  input.addEventListener('input', () => { set(+input.value); label.textContent = input.value; });
};
bindRange('grow-radius', v => { radius = v; });
bindRange('grow-speed', v => { stepsPerFrame = v; });

document.querySelectorAll('input[name="brush"]').forEach(el => el.addEventListener('change', () => { brush = el.value; }));
document.querySelectorAll('input[name="view"]').forEach(el => el.addEventListener('change', () => { view = el.value; }));

// --- Painting on the grid ---
function cellAt(event) {
  const rect = canvas.getBoundingClientRect();
  return [
    (event.clientX - rect.left) / rect.width * nca.size,
    (event.clientY - rect.top) / rect.height * nca.size,
  ];
}

let painting = false;
const message = document.getElementById('grow-message');
let messageTimer;
function say(text) {
  message.textContent = text;
  message.hidden = false;
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => { message.hidden = true; }, 3000);
}

function paint(event) {
  const [x, y] = cellAt(event);
  if (brush !== 'seed') { nca.erase(x, y, radius); return; }
  const blocker = nca.seedBlocker(Math.floor(x), Math.floor(y), SEED_CLEARANCE, SEED_EDGE_MARGIN);
  if (blocker) say(`Can't plant there: ${blocker}. Hippos that grow into each other merge into a blob.`);
  else nca.plantSeed(Math.floor(x), Math.floor(y));
}
canvas.addEventListener('pointerdown', event => {
  painting = brush === 'erase'; // a seed is one click, not a stroke
  canvas.setPointerCapture(event.pointerId);
  paint(event);
});
canvas.addEventListener('pointermove', event => { if (painting) paint(event); });
canvas.addEventListener('pointerup', () => { painting = false; });
canvas.addEventListener('pointercancel', () => { painting = false; });
