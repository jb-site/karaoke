// Song roulette: a spinning wheel picks the singer, then a reel of songs picks the song.
// Options: choose the singer yourself, and draw from all songs or just that singer's.

const COLORS = ["#ffcc33", "#7c3aed", "#06b6d4", "#f43f5e", "#22c55e", "#f97316", "#3b82f6", "#e879f9"];
const ROW = 64; // reel row height in px
const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const SVGNS = "http://www.w3.org/2000/svg";

function svg(tag, attrs = {}) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

function buildWheel(people, colorOf) {
  const n = people.length;
  const seg = 360 / n;
  const g = svg("g", { class: "wheel-rot" });
  const pt = (deg, r) => {
    const a = ((deg - 90) * Math.PI) / 180;
    return [100 + r * Math.cos(a), 100 + r * Math.sin(a)];
  };
  people.forEach((name, i) => {
    // Avoid the last slice matching the first one next to it.
    const ci = n > 1 && i === n - 1 && i % COLORS.length === 0 ? 1 : i % COLORS.length;
    const color = colorOf ? colorOf(name) : COLORS[ci];
    if (n === 1) g.append(svg("circle", { cx: 100, cy: 100, r: 96, fill: color }));
    else {
      const [x1, y1] = pt(i * seg, 96);
      const [x2, y2] = pt((i + 1) * seg, 96);
      g.append(svg("path", {
        d: `M100 100 L${x1} ${y1} A96 96 0 ${seg > 180 ? 1 : 0} 1 ${x2} ${y2} Z`,
        fill: color, stroke: "#0a0a12", "stroke-width": 1.5,
      }));
    }
    const mid = i * seg + seg / 2;
    const [tx, ty] = pt(mid, 58);
    const label = name.length > 11 ? name.slice(0, 10) + "…" : name;
    const t = svg("text", {
      x: tx, y: ty, "text-anchor": "middle", "dominant-baseline": "middle",
      transform: `rotate(${mid - 90} ${tx} ${ty})`,
      fill: "#14141f",
      "font-size": n > 12 ? 8 : n > 7 ? 10 : 12, "font-weight": 700,
    });
    t.textContent = label;
    g.append(t);
  });
  const s = svg("svg", { viewBox: "0 0 200 200", class: "wheel", "aria-hidden": "true" });
  s.append(g, svg("circle", { cx: 100, cy: 100, r: 14, fill: "#0a0a12", stroke: "#ffcc33", "stroke-width": 3 }));
  return { el: s, rot: g, seg };
}

export function openRoulette({ songs, people, singersOf, h, cover, toast, colorOf }) {
  if (!songs.length) return toast("Add some songs first");
  const isTheirs = (song, person) => {
    const p = person.toLowerCase();
    return song.requested_by.trim().toLowerCase() === p
      || singersOf(song).some((n) => { const k = n.trim().toLowerCase(); return k === p || k === "anyone"; });
  };

  let chosenSinger = null; // null = random
  let fromTheirs = false;
  let spinning = false;
  let wheelAngle = 0;

  // --- controls ---
  const $singerChips = h("div", { class: "r-chips", role: "radiogroup", "aria-label": "Who sings?" });
  function renderSingerChips() {
    const opts = [[null, "🎲 Random"], ...people.map((p) => [p, p])];
    $singerChips.replaceChildren(...opts.map(([val, label]) => h("button", {
      class: `r-chip ${chosenSinger === val ? "on" : ""}`, type: "button", role: "radio",
      "aria-checked": String(chosenSinger === val),
      onclick: () => { if (spinning) return; chosenSinger = val; renderSingerChips(); renderStage(); },
    }, label)));
  }
  const $fromBtns = [[false, "All songs"], [true, "Their songs"]].map(([val, label]) => h("button", {
    class: "seg-btn", type: "button",
    onclick: () => { if (spinning) return; fromTheirs = val; renderFrom(); },
  }, label));
  function renderFrom() { $fromBtns.forEach((b, i) => b.classList.toggle("on", (i === 1) === fromTheirs)); }

  // --- stage ---
  const wheel = buildWheel(people, colorOf);
  const $wheelWrap = h("div", { class: "wheel-wrap" }, h("div", { class: "wheel-pointer", "aria-hidden": "true" }), wheel.el);
  const $picked = h("div", { class: "r-picked" });
  const $reelTrack = h("div", { class: "reel-track" });
  const $reel = h("div", { class: "reel", "aria-hidden": "true" }, $reelTrack, h("div", { class: "reel-window" }));
  const $result = h("div", { class: "r-result", "aria-live": "polite" });

  function renderStage() {
    $wheelWrap.hidden = chosenSinger !== null;
    $picked.hidden = chosenSinger === null;
    $picked.textContent = chosenSinger ?? "";
  }
  function fillReel(list) {
    $reelTrack.style.transition = "none";
    $reelTrack.style.transform = "translateY(0)";
    $reelTrack.replaceChildren(...list.map((s) => h("div", { class: "reel-row" },
      cover(s.image),
      h("div", { class: "track-text" },
        h("div", { class: "t-title", text: s.title }),
        h("div", { class: "t-artist", text: s.artist })))));
  }
  // Idle reel: show the whole list.
  fillReel([songs[songs.length - 1], ...songs]);

  const $spin = h("button", { class: "btn btn-accent r-spin", type: "button", onclick: spin }, "Spin");

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  async function spinWheel() {
    const i = Math.floor(Math.random() * people.length);
    const center = i * wheel.seg + wheel.seg / 2;
    const jitter = (Math.random() - 0.5) * wheel.seg * 0.6;
    const current = ((wheelAngle % 360) + 360) % 360;
    const delta = (((360 - center - jitter - current) % 360) + 360) % 360;
    wheelAngle += 360 * 5 + delta;
    const ms = reduceMotion() ? 300 : 3600;
    wheel.rot.style.transition = `transform ${ms}ms cubic-bezier(0.15, 0.85, 0.2, 1)`;
    wheel.rot.style.transform = `rotate(${wheelAngle}deg)`;
    await wait(ms + 150);
    return people[i];
  }

  async function spinReel(pool) {
    const song = pick(pool);
    const before = Array.from({ length: Math.max(24, pool.length * 2) }, () => pick(pool));
    const list = [...before, song, pick(pool)];
    fillReel(list);
    void $reelTrack.offsetHeight; // apply the reset before animating
    const ms = reduceMotion() ? 300 : 3000;
    $reelTrack.style.transition = `transform ${ms}ms cubic-bezier(0.12, 0.8, 0.18, 1)`;
    $reelTrack.style.transform = `translateY(${-(before.length - 1) * ROW}px)`;
    await wait(ms + 100);
    return song;
  }

  async function spin() {
    if (spinning) return;
    spinning = true;
    $spin.disabled = true;
    $box.classList.add("spinning");
    $result.replaceChildren();
    $reel.classList.remove("landed");
    try {
      const person = chosenSinger ?? await spinWheel();
      if (chosenSinger === null) { $picked.textContent = person; }
      let pool = fromTheirs ? songs.filter((s) => isTheirs(s, person)) : songs;
      let note = "";
      if (!pool.length) { pool = songs; note = `${person} has no songs yet, so this is from all songs.`; }
      const song = await spinReel(pool);
      $reel.classList.add("landed");
      $result.replaceChildren(
        h("div", { class: "r-who", style: colorOf ? `color:${colorOf(person)}` : null, text: person }),
        h("div", { class: "r-label muted", text: "sings" }),
        h("div", { class: "r-song", text: song.title }),
        h("div", { class: "muted", text: song.artist }),
        ...(note ? [h("p", { class: "small muted", text: note })] : []));
      $result.scrollIntoView({ block: "nearest", behavior: reduceMotion() ? "auto" : "smooth" });
    } finally {
      spinning = false;
      $spin.disabled = false;
      $spin.textContent = "Spin again";
      $box.classList.remove("spinning");
    }
  }

  const close = () => { if (spinning) return; $overlay.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);

  const $box = h("div", { class: "card roulette", role: "dialog", "aria-label": "Song roulette" },
    h("div", { class: "row r-top" },
      h("p", { class: "eyebrow", text: "🎲 Song roulette" }),
      h("button", { class: "r-close", type: "button", "aria-label": "Close", onclick: close }, "✕")),
    h("p", { class: "r-label muted", text: "Who sings?" }), $singerChips,
    h("p", { class: "r-label muted", text: "Songs from" }),
    h("div", { class: "seg", role: "group", "aria-label": "Songs from" }, $fromBtns),
    h("div", { class: "r-stage" }, $wheelWrap, $picked, $reel),
    $result,
    $spin);
  const $overlay = h("div", { class: "overlay", onclick: (e) => { if (e.target === e.currentTarget) close(); } }, $box);

  renderSingerChips();
  renderFrom();
  renderStage();
  document.body.append($overlay);
  $spin.focus();
}
