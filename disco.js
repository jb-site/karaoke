// Disco-ball reflections on the homepage wall: soft light spots that sweep
// the same way, each at its own speed, with a gentle wobble and twinkle.
const COLORS = ["255,255,255", "255,255,255", "255,255,255", "0,229,255", "255,176,32", "167,139,250", "255,255,255"];
let canvas, ctx, spots = [], sprites = {}, running = false, last = 0, W = 0, H = 0;
const still = matchMedia("(prefers-reduced-motion: reduce)");

function sprite(rgb) {
  // One soft dot per colour, drawn once and scaled for every spot.
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, `rgba(${rgb},1)`);
  grad.addColorStop(0.45, `rgba(${rgb},0.9)`);
  grad.addColorStop(0.7, `rgba(${rgb},0.25)`);
  grad.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return c;
}

const rand = (a, b) => a + Math.random() * (b - a);

function makeSpot(x) {
  const size = rand(4, 15);
  return {
    x: x ?? rand(-40, W + 40),
    y: rand(-20, H + 20),
    size,
    // Bigger (nearer) spots move faster, plus a random kick, so no two keep pace.
    speed: rand(30, 70) + size * rand(3, 7),
    rise: rand(-6, 6),
    wob: rand(4, 18), wobF: rand(0.2, 0.9), ph: rand(0, 6.3),
    a: rand(0.35, 0.85), tw: rand(0.6, 2.4), stretch: rand(1, 1.7),
    color: COLORS[Math.floor(Math.random() * COLORS.length)],
  };
}

function resize() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  W = innerWidth; H = innerHeight;
  canvas.width = W * dpr; canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const n = Math.round(Math.min(160, Math.max(40, (W * H) / 10000)));
  while (spots.length < n) spots.push(makeSpot());
  spots.length = n;
}

function draw(t) {
  const dt = Math.min(0.05, (t - last) / 1000 || 0);
  last = t;
  const s = t / 1000;
  // The ball's spin surges and eases a little, like a real motor.
  const surge = 1 + 0.25 * Math.sin(s * 0.23) + 0.1 * Math.sin(s * 0.71);
  ctx.clearRect(0, 0, W, H);
  ctx.globalCompositeOperation = "lighter";
  for (const p of spots) {
    if (!still.matches) {
      p.x += p.speed * surge * dt;
      p.y += p.rise * dt;
    }
    if (p.x - p.size * 2 > W) Object.assign(p, makeSpot(-p.size * 2 - rand(0, 80)));
    const y = p.y + Math.sin(s * p.wobF + p.ph) * p.wob;
    const flick = 0.65 + 0.35 * Math.sin(s * p.tw * 2 + p.ph);
    ctx.globalAlpha = p.a * flick;
    const w = p.size * p.stretch, h = p.size;
    ctx.drawImage(sprites[p.color], p.x - w, y - h, w * 2, h * 2);
  }
  ctx.globalAlpha = 1;
  if (running && !still.matches) requestAnimationFrame(draw);
}

export function discoOn() {
  if (!canvas) {
    canvas = document.querySelector("canvas.disco");
    if (!canvas) return;
    ctx = canvas.getContext("2d");
    for (const c of new Set(COLORS)) sprites[c] = sprite(c);
    addEventListener("resize", () => { resize(); if (still.matches) draw(performance.now()); });
    still.addEventListener("change", () => { if (running) requestAnimationFrame(draw); });
  }
  resize();
  if (running) return;
  running = true;
  last = performance.now();
  requestAnimationFrame(draw);
}

export function discoOff() {
  running = false;
  if (ctx) ctx.clearRect(0, 0, W, H);
}
