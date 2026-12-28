// Song roulette: a reel of names picks the singer, then an album-art cover flow picks the song.
// Options: choose the singer yourself, and draw from all songs or just that singer's.
// For Next up: onPick(song, person) adds a button (pickLabel) to the result, and singer fixes who sings.

const ROW = 64; // reel row height in px
const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// A slot-machine reel: rows scroll past a highlighted window and stop on the pick.
function makeReel(h, rowOf, cls = "") {
  const track = h("div", { class: "reel-track" });
  const el = h("div", { class: `reel ${cls}`, "aria-hidden": "true" }, track, h("div", { class: "reel-window" }));
  let last = null; // item showing in the window
  function fill(list) {
    track.style.transition = "none";
    track.style.transform = "translateY(0)";
    track.replaceChildren(...list.map((x) => h("div", { class: "reel-row" }, ...rowOf(x))));
  }
  // Idle: the window shows the first item, with its neighbours above and below.
  function show(pool) {
    last = pool[0];
    fill([pool[pool.length - 1], ...pool, pool[1 % pool.length]]);
  }
  // Items roll past in list order, like a real reel: a fast start, then a long slow crawl onto a random pick.
  async function spin(pool, ms) {
    const n = pool.length;
    const start = Math.max(0, pool.indexOf(last));
    const target = Math.floor(Math.random() * n);
    let steps = (target - start + n) % n;
    while (steps < 40) steps += n; // plenty of rows, so it starts fast
    const at = (k) => pool[(((start + k) % n) + n) % n];
    fill(Array.from({ length: steps + 3 }, (_, i) => at(i - 1)));
    void track.offsetHeight; // apply the reset before animating
    const t = reduceMotion() ? 300 : ms;
    track.style.transition = `transform ${t}ms cubic-bezier(0.05, 0.9, 0.08, 1)`;
    track.style.transform = `translateY(${-steps * ROW}px)`;
    await wait(t + 100);
    last = pool[target];
    return last;
  }
  return { el, show, spin };
}

// cubic-bezier(0.25, 0.55, 0.1, 1) for the cover flow: a gentler start than the
// name reel, so the album art can be seen, then a long slow crawl.
function ease(x) {
  const bx = (t) => 3 * (1 - t) ** 2 * t * 0.25 + 3 * (1 - t) * t * t * 0.1 + t ** 3;
  const by = (t) => 3 * (1 - t) ** 2 * t * 0.55 + 3 * (1 - t) * t * t + t ** 3;
  let lo = 0, hi = 1, t = x;
  for (let i = 0; i < 25; i++) { t = (lo + hi) / 2; if (bx(t) < x) lo = t; else hi = t; }
  return by(t);
}

// iPod-style cover flow: the middle cover faces you, the rest tilt away on each side.
// Covers roll past in list order and stop on a random pick.
function makeCoverFlow(h, cover) {
  const SLOTS = 4; // covers drawn each side of the middle
  const slots = Array.from({ length: SLOTS * 2 + 1 }, () => {
    const el = h("div", { class: "cf-item" });
    return { el, idx: null };
  });
  const $title = h("div", { class: "cf-title" });
  const $artist = h("div", { class: "cf-artist muted" });
  const stage = h("div", { class: "cf-stage", "aria-hidden": "true" }, ...slots.map((x) => x.el));
  const el = h("div", { class: "coverflow" }, stage, h("div", { class: "cf-caption" }, $title, $artist));
  let pool = [], p = 0, shownIdx = null;
  const at = (i) => pool[((i % pool.length) + pool.length) % pool.length];

  function draw() {
    const base = Math.round(p);
    slots.forEach((slot, j) => {
      const i = base + j - SLOTS;
      if (slot.idx !== i) {
        slot.idx = i;
        const art = cover(at(i).image);
        art.removeAttribute("loading");
        slot.el.replaceChildren(art);
      }
      const d = i - p, ad = Math.abs(d), side = Math.max(-1, Math.min(1, d));
      // perspective() inside the transform, so every browser draws real 3D tilt
      // (side covers lean back like an iPod, not squashed flat).
      slot.el.style.transform = `perspective(420px) translateX(${d * 34 + side * 48}%) translateZ(${-Math.min(ad, 1) * 110 - ad * 6}px) rotateY(${-side * 55}deg)`;
      slot.el.style.zIndex = String(100 - Math.round(ad * 10));
      slot.el.style.filter = `brightness(${1 - Math.min(ad, 2) * 0.22})`;
      slot.el.style.opacity = ad > SLOTS - 0.5 ? "0" : "1";
    });
    if (shownIdx !== base) {
      shownIdx = base;
      $title.textContent = at(base).title;
      $artist.textContent = at(base).artist;
    }
  }
  function show(list) {
    const keep = pool.length ? at(Math.round(p)) : null;
    pool = list;
    p = Math.max(0, list.indexOf(keep));
    slots.forEach((x) => (x.idx = null));
    shownIdx = null;
    draw();
  }
  function spin(list, ms) {
    if (list !== pool) show(list);
    const n = pool.length;
    const start = Math.round(p);
    let steps = Math.floor(Math.random() * n);
    while (steps < 22) steps += n;
    const end = start + steps;
    if (reduceMotion()) { p = end; draw(); return Promise.resolve(at(end)); }
    return new Promise((resolve) => {
      const t0 = performance.now();
      const tick = (now) => {
        const x = Math.min(1, (now - t0) / ms);
        p = start + steps * ease(x);
        draw();
        if (x < 1) requestAnimationFrame(tick);
        else { p = end; draw(); resolve(at(end)); }
      };
      requestAnimationFrame(tick);
    });
  }
  return { el, show, spin };
}

export function openRoulette({ songs, people, singersOf, h, cover, toast, colorOf, avatarOf, onPick = null, pickLabel = "Sing this next", singer = null }) {
  if (!songs.length) return toast("Add some songs first");
  if (!people.length) return toast("Add some singers first");
  const isTheirs = (song, person) => {
    const p = person.toLowerCase();
    return song.requested_by.trim().toLowerCase() === p
      || singersOf(song).some((n) => { const k = n.trim().toLowerCase(); return k === p || k === "anyone"; });
  };

  let chosenSinger = singer; // null = random
  let fromTheirs = !!onPick; // for real, so start with their own songs
  let spinning = false;

  // --- controls ---
  const $singerChips = h("div", { class: "r-chips", role: "radiogroup", "aria-label": "Who sings?" });
  function renderSingerChips() {
    const opts = [[null, "🎲 Surprise me"], ...people.map((p) => [p, p])];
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
  const nameReel = makeReel(h, (name) => [
    h("span", { class: "reel-avatar", text: avatarOf?.(name) ?? name.slice(0, 1).toUpperCase() }),
    h("span", { class: "reel-name", style: colorOf ? `color:${colorOf(name)}` : null, text: name }),
  ], "reel-names");
  const songReel = makeCoverFlow(h, cover);
  const $picked = h("div", { class: "r-picked" });
  const $result = h("div", { class: "r-result", "aria-live": "polite" });

  function renderStage() {
    nameReel.el.hidden = chosenSinger !== null;
    $picked.hidden = chosenSinger === null;
    $picked.textContent = chosenSinger ?? "";
  }
  // Idle reels: show the lists.
  nameReel.show(people);
  songReel.show(songs);

  const $spin = h("button", { class: "btn btn-accent r-spin", type: "button", onclick: spin }, "Spin");

  async function spin() {
    if (spinning) return;
    spinning = true;
    $spin.disabled = true;
    $box.classList.add("spinning");
    $result.replaceChildren();
    nameReel.el.classList.remove("landed");
    songReel.el.classList.remove("landed");
    try {
      let person = chosenSinger;
      if (person === null) {
        person = await nameReel.spin(people, 4200);
        nameReel.el.classList.add("landed");
      }
      let pool = fromTheirs ? songs.filter((s) => isTheirs(s, person)) : songs;
      let note = "";
      if (!pool.length) { pool = songs; note = `${person} has no songs yet, so this is from all songs.`; }
      const song = await songReel.spin(pool, 5200);
      songReel.el.classList.add("landed");
      $result.replaceChildren(
        h("div", { class: "r-who", style: colorOf ? `color:${colorOf(person)}` : null, text: person }),
        h("div", { class: "r-label muted", text: "sings" }),
        h("div", { class: "r-song", text: song.title }),
        h("div", { class: "muted", text: song.artist }),
        ...(note ? [h("p", { class: "small muted", text: note })] : []),
        ...(onPick ? [h("button", { class: "btn btn-accent r-spin", type: "button", onclick: () => { close(); onPick(song, person); } }, pickLabel)] : []));
      $spin.classList.toggle("btn-ghost", !!onPick);
      $spin.classList.toggle("btn-accent", !onPick);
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
    ...(singer ? [] : [h("p", { class: "r-label muted", text: "Who sings?" }), $singerChips]),
    h("p", { class: "r-label muted", text: "Songs from" }),
    h("div", { class: "seg", role: "group", "aria-label": "Songs from" }, $fromBtns),
    h("div", { class: "r-stage" }, nameReel.el, $picked, songReel.el),
    $result,
    $spin);
  const $overlay = h("div", { class: "overlay", onclick: (e) => { if (e.target === e.currentTarget) close(); } }, $box);

  renderSingerChips();
  renderFrom();
  renderStage();
  document.body.append($overlay);
  $spin.focus();
}
