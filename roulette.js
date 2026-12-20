// Song roulette: a reel of names picks the singer, then a reel of songs picks the song.
// Options: choose the singer yourself, and draw from all songs or just that singer's.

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

export function openRoulette({ songs, people, singersOf, h, cover, toast, colorOf, avatarOf }) {
  if (!songs.length) return toast("Add some songs first");
  const isTheirs = (song, person) => {
    const p = person.toLowerCase();
    return song.requested_by.trim().toLowerCase() === p
      || singersOf(song).some((n) => { const k = n.trim().toLowerCase(); return k === p || k === "anyone"; });
  };

  let chosenSinger = null; // null = random
  let fromTheirs = false;
  let spinning = false;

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
  const nameReel = makeReel(h, (name) => [
    h("span", { class: "reel-avatar", text: avatarOf?.(name) ?? name.slice(0, 1).toUpperCase() }),
    h("span", { class: "reel-name", style: colorOf ? `color:${colorOf(name)}` : null, text: name }),
  ], "reel-names");
  const songReel = makeReel(h, (s) => [
    cover(s.image),
    h("div", { class: "track-text" },
      h("div", { class: "t-title", text: s.title }),
      h("div", { class: "t-artist", text: s.artist })),
  ]);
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
      const song = await songReel.spin(pool, 4600);
      songReel.el.classList.add("landed");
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
