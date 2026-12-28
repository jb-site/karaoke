import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { CONFIG } from "./config.js";
import { openRoulette as showRoulette } from "./roulette.js";
import { LEVELS, byVibe, likeTheList, sameSong, shuffle } from "./ideas.js";
import { KIDS_VIBES, KIDS_IDEAS, kidsViews } from "./kids.js";
import { lastSang, planOf, turnsFor } from "./nextup.js";
import { RATINGS, ratingOf, showScore, plural, scoring } from "./scores.js";

// ---------- helpers ----------

const $app = document.getElementById("app");
const $toast = document.getElementById("toast");

// Build DOM safely: text always goes through textContent, never innerHTML.
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "text") el.textContent = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

let toastTimer;
function toast(msg) {
  $toast.textContent = msg;
  $toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($toast.hidden = true), 2600);
}

function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

const store = {
  get: (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
  del: (k) => localStorage.removeItem(k),
};

function cover(url, size = "") {
  return url
    ? h("img", { class: `art ${size}`, src: url, alt: "", loading: "lazy" })
    : h("div", { class: `art ${size} art-blank`, "aria-hidden": "true" }, "♪");
}

// ---------- Song previews (Apple's free 30-second clips) ----------
// Tap a song's picture to hear a clip; tap again to stop. One plays at a time.
const player = new Audio();
player.preload = "none";
let playingKey = null; // the song playing (or loading)
let loadingKey = null;
const previewCache = new Map(); // song key -> clip URL, or "" when Apple has none
const previewKey = (t) => t.track_id ?? t.id;

// A tiny silent clip. iPhones only let a page play sound straight from a tap,
// so we start this at once, then swap in the real clip once we have its URL.
const SILENCE = (() => {
  const n = 800, buf = new ArrayBuffer(44 + n), v = new DataView(buf);
  const w = (o, str) => [...str].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); v.setUint32(4, 36 + n, true); w(8, "WAVEfmt "); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true);
  v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
  w(36, "data"); v.setUint32(40, n, true); new Uint8Array(buf, 44).fill(128);
  return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
})();

function knownPreview(t) {
  if (t.preview) return t.preview;
  if ("preview" in t) return ""; // search said Apple has no clip
  return previewCache.get(previewKey(t));
}

async function fetchPreview(t) {
  const key = previewKey(t);
  try {
    let url = "";
    if (key?.startsWith("am:")) {
      const { data, error } = await db.functions.invoke("apple-search", { body: { id: key.slice(3) } });
      if (error) throw error;
      url = data?.tracks?.[0]?.preview ?? "";
    } else {
      const r = await searchApple(`${cleanTitle(t.title)} ${t.artist}`);
      url = r.find((x) => x.preview)?.preview ?? "";
    }
    previewCache.set(key, url);
    return url;
  } catch {
    return null; // try again next tap
  }
}

function paintPlay(btn) {
  const on = btn.dataset.key === playingKey;
  btn.classList.toggle("loading", on && loadingKey === playingKey);
  btn.classList.toggle("playing", on && loadingKey !== playingKey && !player.paused);
}
const paintAllPlay = () => document.querySelectorAll(".art-play").forEach(paintPlay);

function stopPreview() {
  player.pause();
  playingKey = loadingKey = null;
  paintAllPlay();
}
player.addEventListener("playing", paintAllPlay);
player.addEventListener("pause", paintAllPlay);
player.addEventListener("ended", () => { if (player.src !== SILENCE) stopPreview(); });

async function togglePreview(t) {
  const key = previewKey(t);
  if (playingKey === key) return stopPreview();
  player.pause();
  playingKey = key;
  let url = knownPreview(t);
  if (url === "") { stopPreview(); return toast("No preview for this song."); }
  if (url == null) {
    loadingKey = key;
    paintAllPlay();
    player.src = SILENCE;
    player.play().catch(() => {});
    url = await fetchPreview(t);
    if (playingKey !== key) return; // they tapped something else meanwhile
    loadingKey = null;
    if (!url) { stopPreview(); return toast(url === "" ? "No preview for this song." : "Couldn't load the preview."); }
  }
  player.src = url;
  player.play().catch(() => { if (playingKey === key) { stopPreview(); toast("Couldn't play the preview."); } });
  paintAllPlay();
}

// A song's picture that plays its preview when tapped.
function playCover(t, size = "") {
  const btn = h("button", {
    type: "button", class: "art-play", "data-key": previewKey(t),
    "aria-label": `Preview ${t.title}`, title: "Play a preview",
    onclick: (e) => { e.stopPropagation(); togglePreview(t); },
  }, cover(t.image, size), h("span", { class: "art-icon", "aria-hidden": "true" }));
  if (knownPreview(t) === "") btn.classList.add("no-preview");
  paintPlay(btn);
  return btn;
}

// Who sings a song: the people it was assigned to, or else whoever added it.
const singersOf = (s) => (s.singers?.length ? s.singers : [s.requested_by]);
// The people we can name as singers. Songs from the Apple playlist start with none.
const knownSingers = (s) => singersOf(s).filter((n) => !isAnyone(n) && n !== APPLE_ADDED);
const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
function joinNames(names) {
  names = names.map((n) => (typeof displayName === "function" ? displayName(n) : n));
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}`;
}

// ---------- setup check ----------

if (!CONFIG.SUPABASE_URL || !CONFIG.SUPABASE_KEY) {
  $app.replaceChildren(
    h("section", { class: "card narrow" },
      h("h1", { text: "Almost there" }),
      h("p", { class: "muted", text: "Add the Supabase and Spotify details to config.js to switch the app on." })));
  throw new Error("config.js is not filled in");
}

const db = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_KEY);

// ---------- people: who you are, your colour and avatar ----------

const OWNER = "Jon";
// Shown in spectrum order.
const COLORS = ["#ff1744","#ff6d00","#c69c6d","#ffea00","#c6ff00","#00e676","#1de9b6","#00e5ff","#40c4ff","#2979ff","#7c4dff","#d500f9","#f50057","#ff80ab","#ffffff"];
// Music ones first: the picker shows 3 rows, then "More avatars".
const AVATARS = ["🎤","🎧","🎸","🎷","🎺","🎻","🎹","🥁","🪕","🪗","🪘","🪇","🪈","🎼","🎵","🎶","📻","💿","📀","🪩","🔊","🕺","💃","🎙️","🦊","🐼","🐸","🦁","🐯","🐨","🐵","🐙","🦄","🐧","🦉","🐢","🦖","🐝","🦋","🐬","🐱","🐶","🐰","🐻","🐲","🐷","🐮","🐔","🦆","🦩","🦜","🐳","🦈","🦀","🦔","🦥","🦦","🦘","🐺","🐗","🦓","🦒","🐘","👽","🤖","👻","🤠","😎","🥳","🧙","🧛","🧜","🦸","🥷","👑","💎","🌟","🔥","🌈","🍕","🍩","🌮","🍉","🌵","🌻","🍄","🚀","⚡"];

let people = [];
let me = null;
const key = (n) => (n ?? "").trim().toLowerCase();
const personByName = (n) => people.find((p) => key(p.name) === key(n));
const isOwner = () => !!me && key(me.name) === key(OWNER);
// A song for "Anyone" stores this as its only singer.
const ANYONE = "Anyone";
const isAnyone = (n) => key(n) === key(ANYONE);
// People and parties with a word starting "test" in their name only show up for the owner,
// and for a test person the owner is trying the site as ("Try as" in Manage users).
// Hidden on the site, not locked in the database.
const isTestName = (n) => /\btest/i.test(n ?? "");
const tryingAsTest = () => !!me && isTestName(me.name) && store.get("tryingAs") === me.id;
const canSeeTests = () => isOwner() || tryingAsTest();
const visiblePeople = () => people.filter((p) => canSeeTests() || !isTestName(p.name) || p.id === me?.id);

// Unregistered names still get a steady colour, picked from the name.
function colorOf(name) {
  if (isAnyone(name)) return "#9a9ab0";
  const p = personByName(name);
  if (p) return p.color;
  let x = 0;
  for (const ch of key(name)) x = (x * 31 + ch.charCodeAt(0)) >>> 0;
  return COLORS[x % COLORS.length];
}
const displayName = (n) => (isAnyone(n) ? ANYONE : personByName(n)?.name ?? (n ?? "").trim());
const avatarOf = (name) => (isAnyone(name) ? "🎲" : personByName(name)?.avatar ?? null);

async function loadPeople() {
  const { data, error } = await db.from("people").select("id, name, color, avatar, kid").order("name");
  if (error) return;
  people = data;
  const meId = store.get("meId");
  me = people.find((p) => p.id === meId) ?? null;
  if (!me && meId != null) store.del("meId");
  renderMe();
}

async function registerPerson(name) {
  const { data, error } = await db.rpc("get_or_create_person", { p_name: name });
  if (error || !data?.[0]) throw error ?? new Error("no person");
  const p = data[0];
  people = [...people.filter((x) => x.id !== p.id), p].sort((a, b) => a.name.localeCompare(b.name));
  return p;
}

// Mark someone as a kid, or not. Returns whether it saved.
async function setKid(p, kid) {
  const { data, error } = await db.rpc("set_person_kid", { p_id: p.id, p_kid: kid });
  if (error || !data?.[0]) return false;
  people = people.map((x) => (x.id === p.id ? { ...x, ...data[0] } : x));
  if (me?.id === p.id) Object.assign(me, data[0]);
  return true;
}

function signIn(p, { tryAs = false } = {}) {
  me = p;
  if (tryAs) store.set("tryingAs", p.id); else store.del("tryingAs");
  store.set("meId", p.id);
  store.set("myName", p.name);
  renderMe();
}

// Round avatar badge in the person's colour.
function avatar(p, size = "") {
  const name = typeof p === "string" ? p : p.name;
  const em = typeof p === "string" ? avatarOf(p) : p.avatar;
  const color = typeof p === "string" ? colorOf(p) : p.color;
  return h("span", { class: `avatar ${size}`, style: `--pc:${color}`, "aria-hidden": "true" },
    em ?? name.trim().charAt(0).toUpperCase());
}

// A name label in that person's colour, with their avatar.
function nameTag(name, withAvatar = true) {
  return h("span", { class: "name-tag", style: `--pc:${colorOf(name)}` },
    withAvatar ? h("span", { class: "nt-av", "aria-hidden": "true", text: avatarOf(name) ?? "" }) : null,
    h("span", { text: displayName(name) }));
}
function nameTags(names, withAvatar = true) {
  const out = [];
  names.forEach((n, i) => {
    if (i) out.push(i === names.length - 1 ? " & " : ", ");
    out.push(nameTag(n, withAvatar));
  });
  return out;
}

const $me = document.getElementById("me");
// Hand the device to someone else: back to "Who are you?", same page.
// No page reload: it's instant, which matters with a queue of people at one laptop.
function switchUser() {
  document.querySelectorAll(".overlay").forEach((o) => o.remove());
  store.del("meId");
  store.del("tryingAs");
  me = null;
  renderMe();
  route();
  scrollTo(0, 0);
}

// Each view can leave cleanup here (live-update channels, listeners) for when we move on.
let leaveView = () => {};

function renderMe() {
  const $foot = document.getElementById("owner-links");
  if ($foot) $foot.replaceChildren(...(isOwner() ? [" · ", h("button", { class: "linkish foot-link", type: "button", onclick: openPeopleManager }, "Manage users")] : []));
  if (!$me) return;
  if (!me) { $me.replaceChildren(); return; }
  $me.replaceChildren(...[h("button", { class: "me-btn", type: "button", style: `--pc:${me.color}`, "aria-label": `Signed in as ${me.name}. Change avatar or switch person`, onclick: () => openProfile() },
    avatar(me, "sm"), h("span", { class: "me-name", style: `--pc:${me.color}`, text: me.name }),
    isOwner() ? h("span", { class: "owner-badge", text: "owner" }) : null),
    isOwner() ? h("button", { class: "switch-btn", type: "button", title: "Manage users", "aria-label": "Manage users", onclick: openPeopleManager }, "⚙ Manage") : null,
    h("button", { class: "switch-btn", type: "button", title: "Switch user", "aria-label": "Switch user", onclick: switchUser }, "⇄ Switch")].filter(Boolean));
}

// Change avatar and colour, or switch to someone else.
function openProfile({ welcome = false } = {}) {
  if (!me) return;
  let look = { color: me.color, avatar: me.avatar };
  const AV_ROWS = 24; // 3 rows of 8
  let moreAv = false; // always start at 3 rows; your current one is in the preview above
  const $nameField = h("input", { class: "field field-sm", value: me.name, maxlength: "40", "aria-label": "Your name",
    oninput: () => render() });
  const $kid = h("input", { type: "checkbox", checked: me.kid });
  const $preview = h("div", { class: "profile-preview" });
  const $avatars = h("div", { class: "pick-grid" });
  const $colors = h("div", { class: "pick-grid colors" });
  function render() {
    $preview.replaceChildren(avatar({ ...me, ...look }, "xl"),
      h("div", { class: "profile-name", style: `--pc:${look.color}`, text: $nameField.value.trim() || me.name }));
    // Someone else's avatar or colour can't be picked: say whose it is instead.
    const others = people.filter((p) => p.id !== me.id);
    const avOwner = new Map(others.map((p) => [p.avatar, p]));
    const colOwner = new Map(others.map((p) => [p.color, p]));
    const shown = moreAv ? AVATARS : AVATARS.slice(0, AV_ROWS);
    $avatars.replaceChildren(...shown.map((a) => {
      const owner = avOwner.get(a);
      return h("button", {
        class: `pick ${a === look.avatar ? "on" : ""} ${owner ? "taken" : ""}`, type: "button",
        "aria-label": owner ? `Avatar ${a}, already taken by ${takenBy(owner)}` : `Avatar ${a}`,
        title: owner ? `Already taken by ${takenBy(owner)}` : null, "aria-disabled": owner ? "true" : null,
        "aria-pressed": String(a === look.avatar),
        onclick: () => { if (owner) return note($avNote, owner); look.avatar = a; $avNote.textContent = ""; render(); },
      }, a);
    }), h("button", { class: "more-av", type: "button", "aria-expanded": String(moreAv),
      onclick: () => { moreAv = !moreAv; render(); } }, moreAv ? "Fewer avatars ▴" : `More avatars (${AVATARS.length - AV_ROWS}) ▾`));
    $colors.replaceChildren(...COLORS.map((c) => {
      const owner = colOwner.get(c);
      return h("button", {
        class: `swatch ${c === look.color ? "on" : ""} ${owner ? "taken" : ""}`, type: "button", style: `--pc:${c}`,
        "aria-label": owner ? `Colour already taken by ${takenBy(owner)}` : `Colour ${c}`,
        title: owner ? `Already taken by ${takenBy(owner)}` : null, "aria-disabled": owner ? "true" : null,
        "aria-pressed": String(c === look.color),
        onclick: () => { if (owner) return note($colNote, owner); look.color = c; $colNote.textContent = ""; render(); },
      }, owner ? h("span", { class: "sw-av", "aria-hidden": "true", text: owner.avatar }) : null);
    }));
  }
  const $avNote = h("p", { class: "taken-note", "aria-live": "polite" });
  const $colNote = h("p", { class: "taken-note", "aria-live": "polite" });
  const takenBy = (p) => (visiblePeople().includes(p) ? p.name : "someone else");
  const note = ($el, owner) => { $el.replaceChildren("Already taken by ", visiblePeople().includes(owner) ? nameTag(owner.name) : "someone else"); };
  const close = () => $overlay.remove();
  async function save() {
    const newName = $nameField.value.replace(/\s+/g, " ").trim();
    if (newName && newName !== me.name) {
      const err = await renamePerson(me, newName);
      if (err) return toast(err);
    }
    if (look.color !== me.color || look.avatar !== me.avatar) {
      const { data, error } = await db.rpc("set_person_look", { p_id: me.id, p_color: look.color, p_avatar: look.avatar });
      if (error || !data?.[0]) {
        if (/taken/.test(error?.message ?? "")) { await loadPeople(); render(); return toast("Someone just took that. Pick another."); }
        return toast("Couldn't save that. Try again.");
      }
      Object.assign(me, data[0]);
      people = people.map((p) => (p.id === me.id ? me : p));
      renderMe();
      onPeopleChange();
    }
    if ($kid.checked !== !!me.kid && !(await setKid(me, $kid.checked))) return toast("Couldn't save that. Try again.");
    close();
  }
  const $box = h("div", { class: "card profile", role: "dialog", "aria-label": "Your avatar" },
    h("div", { class: "row r-top" },
      h("p", { class: "eyebrow", text: welcome ? `Welcome, ${me.name}` : "You" }),
      h("div", { class: "row r-top-actions" },
        welcome ? null : h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: switchUser }, "Switch user"),
        h("button", { class: "r-close", type: "button", "aria-label": "Close", onclick: save }, "✕"))),
    welcome ? h("p", { class: "muted", text: "Here's your avatar and colour. Change them if you like." }) : null,
    $preview,
    h("p", { class: "label", text: "Name" }), $nameField,
    h("label", { class: "kids-check kid-tick" }, $kid, h("span", { text: "Kid" })),
    h("p", { class: "label", text: "Avatar" }), $avatars, $avNote,
    h("p", { class: "label", text: "Colour" }), $colors, $colNote,
    h("div", { class: "row wrap profile-actions" },
      h("button", { class: "btn btn-accent", type: "button", onclick: save }, welcome ? "Let's go" : "Save")));
  const $overlay = h("div", { class: "overlay", onclick: (e) => { if (e.target === e.currentTarget) save(); } }, $box);
  render();
  document.body.append($overlay);
}

// Rename anyone. Their songs follow the new name. Returns an error message, or null.
async function renamePerson(p, name) {
  if (isAnyone(name)) return "Pick a different name";
  const { data, error } = await db.rpc("rename_person", { p_id: p.id, p_name: name });
  if (error || !data?.[0]) return error?.code === "23505" || /taken/.test(error?.message ?? "") ? `Someone's already called ${name}` : "Couldn't rename. Try again.";
  people = people.map((x) => (x.id === p.id ? { ...x, ...data[0] } : x));
  if (me?.id === p.id) { Object.assign(me, data[0]); store.set("myName", me.name); renderMe(); }
  onPeopleChange();
  return null;
}

const COLOR_NAMES = { "#ff1744": "Red", "#ff6d00": "Orange", "#c69c6d": "Tan", "#ffea00": "Yellow", "#c6ff00": "Lime",
  "#00e676": "Green", "#1de9b6": "Mint", "#00e5ff": "Cyan", "#40c4ff": "Sky", "#2979ff": "Blue", "#7c4dff": "Violet",
  "#d500f9": "Purple", "#f50057": "Magenta", "#ff80ab": "Pink", "#ffffff": "White" };

// Owner only: everyone on one screen. Name, avatar, colour and parties all edit in place.
async function openPeopleManager() {
  if (!isOwner()) return;
  const close = () => { $overlay.remove(); document.removeEventListener("keydown", onKey); onPeopleChange(); };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);
  const $body = h("div", { class: "people-manage" }, h("p", { class: "muted", text: "Loading…" }));
  const $overlay = h("div", { class: "overlay", onclick: (e) => { if (e.target === e.currentTarget) close(); } },
    h("div", { class: "card profile people-admin", role: "dialog", "aria-label": "Manage users" },
      h("div", { class: "row r-top" },
        h("p", { class: "eyebrow", text: "Manage users" }),
        h("button", { class: "r-close", type: "button", "aria-label": "Close", onclick: close }, "✕")),
      $body));
  document.body.append($overlay);

  const [{ data: parties }, { data: guestRows }] = await Promise.all([
    db.rpc("list_parties"), db.from("party_guests").select("party_id, person_id"),
  ]);
  const active = (parties ?? []).filter((p) => !p.archived);
  const guestSet = new Set((guestRows ?? []).map((g) => `${g.party_id}:${g.person_id}`));

  async function setLook(p, look) {
    const { data, error } = await db.rpc("set_person_look", { p_id: p.id, p_color: look.color ?? null, p_avatar: look.avatar ?? null });
    if (error || !data?.[0]) { toast(/taken/.test(error?.message ?? "") ? "Someone else has that one" : "Couldn't save. Try again."); return render(); }
    people = people.map((x) => (x.id === p.id ? { ...x, ...data[0] } : x));
    if (me.id === p.id) { Object.assign(me, data[0]); renderMe(); }
    render();
  }

  function row(p) {
    const avOwner = new Map(people.filter((x) => x.id !== p.id).map((x) => [x.avatar, x.name]));
    const colOwner = new Map(people.filter((x) => x.id !== p.id).map((x) => [x.color, x.name]));
    const $name = h("input", { class: "field field-sm pa-name", value: p.name, maxlength: "40", "aria-label": `Name for ${p.name}`, style: `--pc:${p.color}` });
    const saveName = async () => {
      const n = $name.value.replace(/\s+/g, " ").trim();
      if (!n || n === p.name) { $name.value = p.name; return; }
      const err = await renamePerson(p, n);
      if (err) { toast(err); $name.value = p.name; } else { toast(`Renamed to ${n}`); render(); }
    };
    $name.addEventListener("keydown", (e) => { if (e.key === "Enter") $name.blur(); if (e.key === "Escape") { $name.value = p.name; $name.blur(); } });
    $name.addEventListener("change", saveName);
    const $av = h("select", { class: "field field-sm pa-av", "aria-label": `Avatar for ${p.name}`,
      onchange: (e) => setLook(p, { avatar: e.target.value }) },
      [...new Set([p.avatar, ...AVATARS])].map((a) => h("option", { value: a, selected: a === p.avatar, disabled: avOwner.has(a),
        text: avOwner.has(a) ? `${a}  ${avOwner.get(a)}` : a })));
    const $col = h("select", { class: "field field-sm pa-col", "aria-label": `Colour for ${p.name}`, style: `--pc:${p.color}`,
      onchange: (e) => setLook(p, { color: e.target.value }) },
      [...new Set([p.color, ...COLORS])].map((c) => h("option", { value: c, selected: c === p.color, disabled: colOwner.has(c),
        text: `${COLOR_NAMES[c] ?? c}${colOwner.has(c) ? ` (${colOwner.get(c)})` : ""}` })));
    const $kid = h("input", { type: "checkbox", checked: p.kid, "aria-label": `${p.name} is a kid`,
      onchange: async (e) => { if (!(await setKid(p, e.target.checked))) toast("Couldn't save. Try again."); render(); } });
    const $parties = h("div", { class: "pa-parties" }, active.map((party) => {
      const k = `${party.id}:${p.id}`;
      const on = guestSet.has(k);
      return h("button", { class: `pa-party ${on ? "on" : ""}`, type: "button", "aria-pressed": String(on),
        title: on ? `Take ${p.name} off ${party.name}` : `Add ${p.name} to ${party.name}`,
        onclick: async () => {
          const { error } = await db.rpc("set_guest", { p_party: party.id, p_person: p.id, p_here: !on });
          if (error) return toast("That didn't work. Try again.");
          if (on) guestSet.delete(k); else guestSet.add(k);
          render();
        } }, on ? `✓ ${party.name}` : party.name);
    }));
    if (isTestName(p.name)) $parties.append(h("button", { class: "btn btn-ghost btn-sm pa-try", type: "button",
      title: `See the site as ${p.name}. Tap Switch to come back`,
      onclick: () => { close(); signIn(p, { tryAs: true }); route(); scrollTo(0, 0); } }, `Try as ${p.name}`));
    let armed = false;
    const $del = p.id === me.id ? h("span", { class: "pa-del" }) : h("button", {
      class: "btn btn-ghost btn-sm btn-danger pa-del", type: "button", "aria-label": `Delete ${p.name}`,
      onclick: async (e) => {
        if (!armed) { armed = true; e.target.textContent = "Sure?"; setTimeout(() => { armed = false; e.target.textContent = "Delete"; }, 3000); return; }
        const { error } = await db.rpc("delete_person", { p_id: p.id });
        if (error) return toast("Couldn't delete. Try again.");
        people = people.filter((x) => x.id !== p.id);
        toast(`Deleted ${p.name}`);
        render();
      } }, "Delete");
    return h("div", { class: "pa-row", style: `--pc:${p.color}` },
      h("div", { class: "pa-who" }, avatar(p), $name,
        isTestName(p.name) ? h("span", { class: "pill pm-test", title: "Test name: only you see it", text: "test" }) : null),
      h("div", { class: "pa-look" }, $av, h("span", { class: "pa-dot", "aria-hidden": "true" }), $col,
        h("label", { class: "pa-kid" }, $kid, "Kid")),
      $parties, $del);
  }

  function render() {
    const $new = h("input", { class: "field field-sm", placeholder: "New person's name", maxlength: "40", "aria-label": "New person's name" });
    const create = async () => {
      const n = $new.value.replace(/\s+/g, " ").trim();
      if (!n) return;
      if (isAnyone(n)) return toast("Pick a real name");
      if (personByName(n)) return toast(`${personByName(n).name} is already on the list`);
      try { await registerPerson(n); } catch { return toast("Couldn't add them. Try again."); }
      toast(`Added ${n}`);
      render();
    };
    $new.addEventListener("keydown", (e) => { if (e.key === "Enter") create(); });
    const list = [...people].sort((a, b) => (b.id === me.id) - (a.id === me.id) || a.name.localeCompare(b.name));
    $body.replaceChildren(
      h("p", { class: "small muted", text: "Only you see this. Changes save as you make them. Tap a party to add or remove someone. Deleting someone keeps their songs." }),
      h("div", { class: "row pm-new" }, $new, h("button", { class: "btn btn-accent btn-sm", type: "button", onclick: create }, "Add person")),
      h("div", { class: "pa-rows" }, list.map(row)));
  }
  render();
}

// Hook for the current view to repaint names when someone changes colour.
let onPeopleChange = () => {};

// The names on "Who are you?": adults or kids, with a button to see the others.
function whoList(list, kids, draw) {
  const $el = h("div", { class: "who-list" });
  const show = (showKids) => {
    const shown = list.filter((p) => !!p.kid === showKids);
    $el.replaceChildren(...[draw(shown),
      showKids !== kids || shown.length < list.length
        ? h("button", { class: "btn btn-ghost btn-sm who-swap", type: "button", onclick: () => show(!showKids) }, showKids ? "Show adults" : "Show kids")
        : null].flat().filter(Boolean));
  };
  show(kids);
  return $el;
}

// First thing on the site: say who you are.
async function viewWhoAreYou() {
  const seq = routeSeq;
  onPeopleChange = () => {};
  document.body.classList.add("landing");
  // Opened from a party link? Show that party's guest list first.
  const pid = new URLSearchParams(location.search).get("p");
  let invited = new Set();
  if (pid && /^[a-f0-9]{8}$/.test(pid)) {
    const { data } = await db.from("party_guests").select("person_id").eq("party_id", pid);
    if (seq !== routeSeq) return;
    invited = new Set((data ?? []).map((g) => g.person_id));
  }
  document.title = "Who are you? · Karaoke Night";
  const input = h("input", { class: "field", placeholder: "Your name", maxlength: "40", autocomplete: "given-name", required: true });
  const btn = h("button", { class: "btn btn-accent", type: "submit" }, "That's me");
  const form = h("form", {
    class: "row new-person",
    onsubmit: async (e) => {
      e.preventDefault();
      const name = input.value.replace(/\s+/g, " ").trim();
      if (!name) return;
      if (isAnyone(name)) return toast("Pick a real name");
      const existing = personByName(name);
      if (existing) return choose(existing);
      btn.disabled = true;
      try {
        const p = await registerPerson(name);
        signIn(p);
        route();
        openProfile({ welcome: true });
      } catch { toast("Couldn't save your name. Try again."); }
      btn.disabled = false;
    },
  }, input, btn);
  const choose = (p) => { signIn(p); route(); };
  const sorted = visiblePeople().sort((a, b) =>
    (key(b.name) === key(OWNER)) - (key(a.name) === key(OWNER)) || a.name.localeCompare(b.name));
  const grid = (list) => h("div", { class: "people-grid" }, list.map((p) => h("button", {
    class: "person", type: "button", style: `--pc:${p.color}`, onclick: () => choose(p),
  }, avatar(p, "lg"), h("span", { class: "person-name", text: p.name }))));
  $app.replaceChildren(neonHero(), pid ? "" : sideSwitch(false), h("section", { class: "card narrow who neon-card" },
    h("h2", { class: "big", text: "Who are you?" }),
    sorted.length ? h("p", { class: "muted", text: "Tap your name." }) : null,
    whoList(sorted, false, (list) => {
      const here = list.filter((p) => invited.has(p.id));
      const rest = list.filter((p) => !invited.has(p.id));
      return [
        here.length ? h("p", { class: "label who-group", text: "On the guest list" }) : null,
        here.length ? grid(here) : null,
        here.length && rest.length ? h("details", { class: "who-more" }, h("summary", { text: "Someone else" }), grid(rest))
          : rest.length ? grid(rest) : null];
    }),
    h("label", { class: "label", text: sorted.length ? "New here? Add your name" : "Your name" }),
    form));
  if (!sorted.length) input.focus();
}

// ---------- Search (via Supabase functions) ----------
// Guests search Apple Music, so every song can be played (and sung) there.
// Each song is also matched to Spotify, so the Spotify playlist keeps working.

// clean = leave out explicit songs, and cleaned-up versions of them (kids' parties).
async function searchApple(q, clean = false) {
  const { data, error } = await db.functions.invoke("apple-search", { body: clean ? { q, clean } : { q } });
  if (error) throw error;
  const tracks = data.tracks ?? [];
  return clean ? tracks.filter((t) => !t.explicit) : tracks;
}

async function searchSpotify(q) {
  const { data, error } = await db.functions.invoke("spotify-search", { body: { q } });
  if (error) throw error;
  return data.tracks ?? [];
}

// Strip "(Remastered 2011)", "- Live", "feat." etc. so Spotify finds the same song.
const cleanTitle = (t) => t.replace(/\s*[([][^)\]]*[)\]]/g, "").replace(/\s+-\s+.*$/, "").trim() || t;
const mainArtist = (a) => a.split(/\s*(?:,|&| feat\.? | ft\.? | x | and )\s*/i)[0].trim() || a;
const norm = (x) => x.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");

async function matchSpotify(track) {
  const title = cleanTitle(track.title);
  const artist = mainArtist(track.artist);
  const tries = [`track:${title} artist:${artist}`, `${title} ${artist}`];
  for (const q of tries) {
    try {
      const results = await searchSpotify(q);
      const good = results.find((r) => norm(r.artist).includes(norm(artist)) && norm(r.title).startsWith(norm(title)))
        ?? results.find((r) => norm(r.artist).includes(norm(artist)));
      if (good) return good.id;
    } catch { /* try the next query */ }
  }
  return null;
}

const spotifyIdOf = (s) => s.spotify_id || (/^[A-Za-z0-9]{22}$/.test(s.track_id) ? s.track_id : null);
const appleUrlOf = (s) => (s.track_id?.startsWith("am:") ? `https://music.apple.com/gb/song/${s.track_id.slice(3)}` : null);

const VARIANT = /\b(live|remix|mix|instrumental|karaoke|demo|sing-along|acoustic|backing|reprise|extended|relift)\b/i;

// Find an idea from ideas.js in the Apple catalogue. Remembered, so each song is looked up once.
async function findIdea(idea, clean = false) {
  const key = `${clean ? "kids-idea" : "idea"}:${norm(idea.title + idea.artist)}`;
  const hit = store.get(key);
  if (hit && hit.at > Date.now() - 30 * 864e5) return hit.track;
  const artist = mainArtist(idea.artist);
  const r = await searchApple(`${cleanTitle(idea.title)} ${artist}`, clean);
  const same = r.filter((x) => norm(x.artist).includes(norm(artist)) && norm(cleanTitle(x.title)) === norm(cleanTitle(idea.title)));
  // The plain song first, then anything that isn't a remix, live recording and so on.
  const track = same.find((x) => norm(x.title) === norm(idea.title)) ?? same.find((x) => !VARIANT.test(x.title)) ?? same[0]
    // Near enough is fine for grown-ups. Kids only get the song we picked.
    ?? (clean ? null : r.find((x) => norm(x.artist).includes(norm(artist)))) ?? null;
  if (track) store.set(key, { at: Date.now(), track });
  return track;
}

// Put a song on a party's list. Returns the database error, or null.
async function insertSong(partyId, track, name) {
  // Don't hold the guest up for long: an unmatched song gets another try when the playlist syncs.
  const spotifyId = await Promise.race([matchSpotify(track), new Promise((r) => setTimeout(() => r(null), 4000))]);
  const { error } = await db.from("songs").insert({
    party_id: partyId, track_id: track.id, title: track.title, artist: track.artist,
    album: track.album, year: track.year, image: track.image, requested_by: name, spotify_id: spotifyId,
  });
  return error;
}

// ---------- Spotify login for the host (PKCE, no secret needed) ----------

const SCOPES = "playlist-modify-private playlist-modify-public";

function b64url(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function spotifyLogin() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  store.set("pkce", { verifier, returnTo: location.href });
  const url = new URL("https://accounts.spotify.com/authorize");
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: CONFIG.SPOTIFY_CLIENT_ID,
    scope: SCOPES,
    redirect_uri: CONFIG.REDIRECT_URI,
    code_challenge_method: "S256",
    code_challenge: challenge,
  });
  location.assign(url);
}

async function finishSpotifyLogin(code) {
  const pkce = store.get("pkce");
  store.del("pkce");
  if (!pkce) throw new Error("Login expired. Try again.");
  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: CONFIG.REDIRECT_URI,
      client_id: CONFIG.SPOTIFY_CLIENT_ID,
      code_verifier: pkce.verifier,
    }),
  });
  if (!res.ok) throw new Error("Spotify login failed.");
  const t = await res.json();
  sessionStorage.setItem("spotifyToken", JSON.stringify({
    token: t.access_token, expires: Date.now() + (t.expires_in - 60) * 1000,
  }));
  sessionStorage.setItem("spotifyResume", "1");
  location.replace(pkce.returnTo);
}

function spotifyToken() {
  try {
    const t = JSON.parse(sessionStorage.getItem("spotifyToken"));
    return t && t.expires > Date.now() ? t.token : null;
  } catch { return null; }
}

async function spotifyApi(path, method = "GET", body) {
  const res = await fetch(`https://api.spotify.com/v1${path}`, {
    method,
    headers: { Authorization: `Bearer ${spotifyToken()}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const err = new Error(`Spotify said ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.status === 204 ? null : res.json().catch(() => null);
}

function playlistDescription(party, songs) {
  let d = `Karaoke: ` + songs.map((s, i) => `${i + 1}. ${s.title} (${joinNames(singersOf(s))})`).join(" · ");
  d = d.replace(/[<>"\n\r]/g, "");
  return d.length > 290 ? d.slice(0, 287) + "…" : d;
}

async function syncPlaylist(party, songs, hostKey) {
  // Songs that weren't matched to Spotify when added get one more try here.
  const ids = await Promise.all(songs.map(async (s) => spotifyIdOf(s) ?? await matchSpotify(s)));
  const uris = ids.filter(Boolean).map((id) => `spotify:track:${id}`);
  const missing = songs.length - uris.length;
  const details = { name: `🎤 ${party.name}`, description: playlistDescription(party, songs) };
  let id = party.spotify_playlist_id;

  if (id) {
    try {
      await spotifyApi(`/playlists/${id}`, "PUT", details);
    } catch (e) {
      if (e.status === 404 || e.status === 403) id = null; else throw e;
    }
  }
  if (!id) {
    const pl = await spotifyApi("/me/playlists", "POST", { ...details, public: false });
    id = pl.id;
    const { error } = await db.rpc("set_playlist", { p_party: party.id, p_host_key: hostKey, p_playlist: id });
    if (error) throw error;
    party.spotify_playlist_id = id;
  }

  // Replace the whole list, 100 tracks at a time.
  await spotifyApi(`/playlists/${id}/items`, "PUT", { uris: uris.slice(0, 100) });
  for (let i = 100; i < uris.length; i += 100) {
    await spotifyApi(`/playlists/${id}/items`, "POST", { uris: uris.slice(i, i + 100) });
  }
  return { id, missing };
}

// Who songs added straight to the Apple Music playlist are from, until someone says.
const APPLE_ADDED = "Apple Music";

// ---------- taking turns ----------
// Everyone sings once before anyone sings twice. Sung songs (played_at) stay at the top. Each round goes in the order people
// first appear on the list; a duet uses up a turn for each of its singers. `front` is the songs of the turns
// on Next up: song ids that go first, and count as turns.
function turnOrder(songs, front = []) {
  const k = (n) => n.trim().toLowerCase();
  const first = new Map();
  songs.forEach((s, i) => singersOf(s).forEach((n) => { if (!first.has(k(n))) first.set(k(n), i); }));
  const turns = new Map();
  // Songs already sung come first, in the order they were sung, and count as turns taken.
  const out = songs.filter((s) => s.played_at).sort((a, b) => a.played_at.localeCompare(b.played_at));
  out.forEach((s) => singersOf(s).forEach((n) => turns.set(k(n), (turns.get(k(n)) ?? 0) + 1)));
  const left = songs.map((s, i) => ({ s, i, names: singersOf(s).map(k) })).filter((x) => !x.s.played_at);
  for (const id of front) {
    const j = left.findIndex((x) => x.s.id === id);
    if (j < 0) continue;
    const [x] = left.splice(j, 1);
    x.names.forEach((n) => turns.set(n, (turns.get(n) ?? 0) + 1));
    out.push(x.s);
  }
  while (left.length) {
    let best = 0, bestKey = null;
    left.forEach((x, j) => {
      const key = [Math.max(...x.names.map((n) => turns.get(n) ?? 0)), Math.min(...x.names.map((n) => first.get(n))), x.i];
      const less = !bestKey || key[0] < bestKey[0] || (key[0] === bestKey[0] && (key[1] < bestKey[1] || (key[1] === bestKey[1] && key[2] < bestKey[2])));
      if (less) { best = j; bestKey = key; }
    });
    const [x] = left.splice(best, 1);
    x.names.forEach((n) => turns.set(n, (turns.get(n) ?? 0) + 1));
    out.push(x.s);
  }
  return out;
}

// ---------- Apple Music (the owner's library playlist, via the apple-music function) ----------
// Apple Music plays the night (Sing on the Apple TV). The site keeps one library playlist
// per party in the owner's Apple Music: new songs are added, and songs added on the iPad
// come back into the list. Apple can't reorder or remove, so a new order is a new playlist.

async function appleCall(body) {
  const { data, error } = await db.functions.invoke("apple-music", { body });
  if (error) {
    let msg = "";
    try { msg = (await error.context?.json())?.error ?? ""; } catch { /* not JSON */ }
    const err = new Error(msg || "Apple Music isn't responding");
    err.code = msg;
    throw err;
  }
  return data;
}

let musicKitReady = null;
// Load and set up Apple's MusicKit JS, which shows the Apple Music sign-in.
function loadMusicKit() {
  musicKitReady ??= (async () => {
    const { token } = await appleCall({ action: "token" });
    if (!window.MusicKit) {
      await new Promise((resolve, reject) => {
        document.addEventListener("musickitloaded", resolve, { once: true });
        const s = document.createElement("script");
        s.src = "https://js-cdn.music.apple.com/musickit/v3/musickit.js";
        s.async = true;
        s.onerror = () => reject(new Error("Couldn't load Apple Music"));
        document.head.append(s);
      });
    }
    await window.MusicKit.configure({ developerToken: token, app: { name: "Karaoke Night", build: "1.0" } });
    return window.MusicKit.getInstance();
  })().catch((e) => { musicKitReady = null; throw e; });
  return musicKitReady;
}

const applePlaylistLink = (party) =>
  party.apple_playlist_url || (party.apple_playlist_id ? `https://music.apple.com/library/playlist/${party.apple_playlist_id}` : null);

// ---------- views ----------

const neonHero = () => h("section", { class: "neon-hero" },
  h("h1", { class: "neon-title", text: "KARAOKE" }),
  h("p", { class: "neon-tag", text: "Shared playlists for karaoke night" }));

// The very front: adults or kids? Adults come first, as most people are.
function viewChoice() {
  document.body.classList.add("landing");
  document.title = "Karaoke Night";
  const side = (href, icon, label, cls) => h("a", { class: `side-tile ${cls}`, href },
    h("span", { class: "side-icon", "aria-hidden": "true", text: icon }), h("strong", { text: label }));
  $app.replaceChildren(neonHero(), h("nav", { class: "narrow side-tiles", "aria-label": "Adults or kids" },
    side("./?adults", "🎤", "Adults", "adults"),
    side("./?kids", "😎", "Kids", "kids")));
}

// On both front pages, to swap sides.
const sideSwitch = (kids) => h("nav", { class: "side-switch", "aria-label": "Adults or kids" },
  h("a", { href: "./?adults", class: kids ? "" : "on", "aria-current": kids ? null : "page", text: "Adults" }),
  h("a", { href: "./?kids", class: kids ? "on" : "", "aria-current": kids ? "page" : null, text: "Kids" }));

// "Songs" on a new party form: start empty, or with the playlist from an earlier party.
// Kids' parties can only reuse kids' parties, as other songs haven't been through their filter.
function songsPicker({ kids = false, from = null } = {}) {
  let options = [];
  let isKids = kids;
  const $select = h("select", { class: "field", "aria-label": "Songs to start with" });
  const $note = h("p", { class: "muted small", hidden: true });
  const el = h("div", { class: "songs-picker", hidden: true }, $select, $note);
  const chosen = () => options.find((p) => p.id === $select.value) ?? null;
  function draw(want = $select.value) {
    const list = options.filter((p) => !isKids || p.kids);
    $select.replaceChildren(h("option", { value: "", text: "Start with no songs" }),
      ...list.map((p) => h("option", { value: p.id, text: `${p.name} (${p.songs === 1 ? "1 song" : `${p.songs} songs`})` })));
    $select.value = list.some((p) => p.id === want) ? want : "";
    el.hidden = !list.length && (kids || !options.length);
    note();
  }
  function note() {
    const p = chosen();
    $note.textContent = p ? "Same songs and singers, none of them sung yet. The old party stays as it is."
      : isKids && !kids ? "Kids' parties can only reuse songs from other kids' parties." : "";
    $note.hidden = !$note.textContent;
  }
  $select.addEventListener("change", note);
  const ready = db.rpc("reusable_parties").then(({ data }) => {
    options = (data ?? []).filter((p) => (canSeeTests() || !isTestName(p.name)) && (isOwner() || !p.archived));
    draw(from ?? "");
    return chosen();
  });
  return {
    el, ready, chosen,
    setKids: (on) => { isKids = on; draw(); },
    // Makes the party. Resolves to { id, host_key }, or null after saying what's wrong.
    async create(name, kidsParty) {
      const p = chosen();
      // Songs from a test event carry test people's names, which only the owner should see.
      if (p && isTestName(p.name) && !isTestName(name)) { toast("Songs from a test event: put \"test\" in the new name too"); return null; }
      const { data, error } = await db.rpc("create_party", { p_name: name, p_kids: kidsParty, p_from: p?.id ?? null });
      if (error || !data?.[0]) { toast("Couldn't create the party. Try again."); return null; }
      store.set(`host:${data[0].id}`, data[0].host_key);
      return data[0];
    },
  };
}

function viewLanding() {
  onPeopleChange = () => {};
  document.body.classList.add("landing");
  document.title = "Karaoke Night";
  const input = h("input", { class: "field", placeholder: "Party name, e.g. Christmas karaoke", "aria-label": "Party name", maxlength: "80", required: true });
  const kidsBox = h("input", { type: "checkbox" });
  const kidsRow = h("label", { class: "kids-check" }, kidsBox,
    h("span", {}, "Kids' party", h("small", { text: "Their own look, songs and ideas" })));
  // "Reuse this playlist" on a party page comes here with that party already picked.
  const from = new URLSearchParams(location.search).get("from");
  const picker = songsPicker({ from });
  kidsBox.addEventListener("change", () => picker.setKids(kidsBox.checked));
  const btn = h("button", { class: "btn btn-accent", type: "submit" }, "Start the party");
  const form = h("form", {
    class: "stack",
    onsubmit: async (e) => {
      e.preventDefault();
      if (isTestName(input.value) && !canSeeTests()) return toast("Pick a name without \"test\" in it");
      btn.disabled = true;
      const made = await picker.create(input.value.trim(), kidsBox.checked);
      btn.disabled = false;
      if (made) location.assign(`./?p=${made.id}#host=${made.host_key}`);
    },
  }, input, picker.el, kidsRow, btn);

  const $parties = h("div");
  const $archived = h("div");
  const $new = h("section", { class: "card narrow new-party" }, h("h2", { class: "big", text: "Start a new party" }), form);
  $app.replaceChildren(
    neonHero(),
    sideSwitch(false),
    $parties,
    $new,
    $archived);
  const listed = renderPartyList($parties, $archived);
  if (from) {
    const stillHere = ((seq) => () => seq === routeSeq)(routeSeq);
    // Once the list above has drawn, so it doesn't push the form out of view.
    Promise.all([picker.ready, listed]).then(([p]) => {
      if (!p || !stillHere()) return;
      if (p.kids) { kidsBox.checked = true; picker.setKids(true); }
      $new.scrollIntoView({ block: "center" });
      input.focus({ preventScroll: true });
    });
  }
}

// Album art montage of up to 4 covers: 1 fills it, 2 side by side, 3 = one big + two stacked, 4 = a 2×2 grid.
function montage(imgs, extra = "") {
  return h("div", { class: `pt-thumb n${imgs.length} ${extra}`, "aria-hidden": "true" },
    ...(imgs.length ? imgs.map((u) => h("img", { src: u, alt: "", loading: "lazy" }))
      : [h("div", { class: "collage-empty" }, "🎤")]));
}

// A random pick of up to 4 different covers.
const randomCovers = (imgs) => [...new Set(imgs.filter(Boolean))]
  .map((u) => [Math.random(), u]).sort((a, b) => a[0] - b[0]).slice(0, 4).map((x) => x[1]);

async function renderPartyList($box, $archBox) {
  const [{ data: all, error }, { data: covers }, { data: kidsRows }] = await Promise.all([
    db.rpc("list_parties"),
    db.from("songs").select("party_id, image").is("deleted_at", null),
    db.from("parties").select("id").eq("kids", true),
  ]);
  const data = (all ?? []).filter((p) => canSeeTests() || !isTestName(p.name));
  const kidsIds = new Set((kidsRows ?? []).map((p) => p.id));
  const coversOf = new Map();
  for (const c of covers ?? []) {
    if (!coversOf.has(c.party_id)) coversOf.set(c.party_id, []);
    coversOf.get(c.party_id).push(c.image);
  }
  if (error || !data.length) { $box.replaceChildren(); $archBox.replaceChildren(); return; }
  const active = data.filter((p) => !p.archived);
  const archived = data.filter((p) => p.archived);
  const reload = () => renderPartyList($box, $archBox);
  const fmtDate = (d) => new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

  async function act(fn, args, msg) {
    const { error } = await db.rpc(fn, args);
    if (error) return toast("That didn't work. Try again.");
    if (msg) toast(msg);
    reload();
  }

  function row(p) {
    const songs = Number(p.song_count);
    const meta = `${songs === 1 ? "1 song" : `${songs} songs`} · ${fmtDate(p.created_at)}`;
    const href = isOwner() ? `./?p=${p.id}#host=${p.host_key}` : `./?p=${p.id}`;
    const nameLink = h("a", { class: "p-name", href, text: p.name });
    const main = h("div", { class: "track-text" }, nameLink,
      h("div", { class: "t-meta" }, meta, kidsIds.has(p.id) ? h("span", { class: "kids-badge", text: "Kids" }) : null),
      isTestName(p.name) ? h("div", { class: "t-meta", text: "Only you see this" }) : null);
    const $row = h("div", { class: "party-row" }, montage(randomCovers(coversOf.get(p.id) ?? []), "sm"), main);

    function startRename() {
      const field = h("input", { class: "field field-sm", value: p.name, maxlength: "80", "aria-label": "New name" });
      const save = async () => {
        const name = field.value.trim();
        if (!name || name === p.name) return reload();
        await act("rename_party", { p_party: p.id, p_name: name }, "Renamed");
      };
      field.addEventListener("keydown", (e) => {
        if (e.key === "Enter") save();
        if (e.key === "Escape") reload();
      });
      main.replaceChildren(field);
      actions.replaceChildren(
        h("button", { class: "btn btn-accent btn-sm", onclick: save }, "Save"),
        h("button", { class: "btn btn-ghost btn-sm", onclick: reload }, "Cancel"));
      field.focus();
      field.select();
    }

    let armed = false;
    const actions = h("div", { class: "row party-actions" },
      ...(!isOwner() ? [h("a", { class: "btn btn-accent btn-sm", href }, "Open")]
      : p.archived ? [
        h("button", { class: "btn btn-ghost btn-sm", onclick: () => act("archive_party", { p_party: p.id, p_archived: false }, "Restored") }, "Restore"),
        h("button", {
          class: "btn btn-ghost btn-sm btn-danger",
          onclick: (e) => {
            if (!armed) { armed = true; e.target.textContent = "Tap to confirm"; setTimeout(() => { armed = false; e.target.textContent = "Delete"; }, 3000); return; }
            act("delete_party", { p_party: p.id }, "Deleted");
          },
        }, "Delete"),
      ] : [
        h("a", { class: "btn btn-accent btn-sm", href }, "Open"),
        h("button", { class: "btn btn-ghost btn-sm", onclick: startRename }, "Rename"),
        h("button", { class: "btn btn-ghost btn-sm", onclick: () => act("archive_party", { p_party: p.id, p_archived: true }, "Archived") }, "Archive"),
      ]));
    $row.append(actions);
    return $row;
  }

  $box.replaceChildren(
    h("section", { class: "card narrow party-list neon-card" },
      h("h2", { class: "big", text: "Choose your party" }),
      active.length ? h("div", { class: "party-rows" }, active.map(row)) : h("p", { class: "muted", text: "No parties yet." })));
  $archBox.replaceChildren(archived.length && isOwner()
    ? h("section", { class: "narrow" }, h("details", { class: "archived" },
      h("summary", { text: `Archived (${archived.length})` }),
      h("div", { class: "party-rows" }, archived.map(row))))
    : "");
}

async function viewParty(partyId) {
  const seq = routeSeq;
  // Who's the host? The key can come in the link (#host=…) or be remembered on this device.
  const hashKey = new URLSearchParams(location.hash.slice(1)).get("host");
  if (hashKey) store.set(`host:${partyId}`, hashKey);
  // Trying the site as a test person shows what a guest sees, so this device's host key is left out.
  let hostKey = tryingAsTest() ? null : store.get(`host:${partyId}`);
  // The owner gets host powers at every party, no link needed.
  if (!hostKey && isOwner()) {
    const { data } = await db.rpc("list_parties");
    hostKey = data?.find((x) => x.id === partyId)?.host_key ?? null;
  }

  const [{ data: party, error: pErr }, hostCheck] = await Promise.all([
    db.from("parties").select("id, name, kids, spotify_playlist_id, apple_playlist_id, apple_playlist_url, apple_tracking_until, next_plan").eq("id", partyId).maybeSingle(),
    hostKey ? db.rpc("is_host", { p_party: partyId, p_host_key: hostKey }) : Promise.resolve({ data: false }),
  ]);
  if (seq !== routeSeq) return; // switched user while this was loading
  if (pErr || !party || (isTestName(party.name) && !canSeeTests())) {
    $app.replaceChildren(h("section", { class: "card narrow" },
      h("h1", { text: "Party not found" }),
      h("p", { class: "muted", text: "Check the link, or start a new one." }),
      h("a", { class: "btn btn-accent", href: "./" }, "Start a party")));
    return;
  }
  const isHost = hostCheck.data === true;
  if (!isHost && hostKey) { store.del(`host:${partyId}`); hostKey = null; }
  if (hashKey) history.replaceState(null, "", location.pathname + location.search);
  document.title = `${party.name} · Karaoke Night`;

  let songs = [];
  let scores = []; // [{ song_id, person_id, score }]
  const coverRank = new Map();
  let deleted = [];
  let deletedOpen = false;
  const guestLink = `${CONFIG.REDIRECT_URI}?p=${partyId}`;

  // --- left column: party card (+ host panel) ---
  let $collage = h("div", { class: "pt-thumb" });
  const $count = h("p", { class: "muted" });
  const $openSpotify = h("a", { class: "btn btn-ghost", target: "_blank", rel: "noopener", hidden: true },
    h("span", { class: "dot-spotify", "aria-hidden": "true" }), "Open in Spotify");
  // Hosts get an Apple Music button; its dot shows whether the playlist is in step.
  const $appleDot = h("span", { class: "dot-apple", "aria-hidden": "true" });
  const $appleBtn = h("button", { class: "btn btn-ghost", type: "button", "aria-expanded": "false", hidden: !isHost,
    onclick: () => togglePanel("apple") }, $appleDot, "Apple Music");

  // Singers and Share open as panels under the title, one at a time.
  let openPanel = null;
  const togglePanel = (name) => {
    openPanel = openPanel === name ? null : name;
    $guests.hidden = openPanel !== "guests";
    sharePanel.hidden = openPanel !== "share";
    $applePanel.hidden = openPanel !== "apple";
    $appleBtn.setAttribute("aria-expanded", String(openPanel === "apple"));
    $appleBtn.classList.toggle("on", openPanel === "apple");
    if (openPanel === "apple") appleInfo();
    $guestsBtn.setAttribute("aria-expanded", String(openPanel === "guests"));
    $inviteBtn.setAttribute("aria-expanded", String(openPanel === "share"));
    $guestsBtn.classList.toggle("on", openPanel === "guests");
    $inviteBtn.classList.toggle("on", openPanel === "share");
  };
  const $guestsBtn = h("button", { class: "btn btn-ghost", type: "button", "aria-expanded": "false", onclick: () => togglePanel("guests") }, "Singers");
  const $inviteBtn = h("button", { class: "btn btn-ghost", type: "button", "aria-expanded": "false", onclick: () => togglePanel("share") }, "Share");
  // Songs | Next up | Scores. The page opens on Songs, unless the address ends in #next (so a
  // spare screen comes back to Next up after a reload). Scores only appears once a song has been
  // sung, so scoring never gets in the way of finding songs.
  let tab = location.hash === "#next" ? "next" : "songs";
  const $toScore = h("span", { class: "tab-count", hidden: true });
  const tabs = [["songs", "Songs"], ["next", "Next up"], ["scores", "Scores"]].map(([v, label]) =>
    h("button", { class: "tab", type: "button", "data-v": v, onclick: () => showTab(v) }, label, v === "scores" ? $toScore : null));
  const $tabs = h("nav", { class: "tabs", "aria-label": "Party pages", hidden: true }, tabs);
  function showTab(v) {
    tab = v;
    history.replaceState(null, "", `${location.pathname}${location.search}${v === "next" ? "#next" : ""}`);
    renderTabs();
    checkNext();
  }
  function renderTabs() {
    const any = songs.some((s) => s.played_at);
    if (!any && tab === "scores") tab = "songs";
    $tabs.hidden = !songs.length && tab !== "next";
    for (const b of tabs) {
      if (b.dataset.v === "scores") b.hidden = !any;
      b.classList.toggle("on", b.dataset.v === tab);
      b.setAttribute("aria-current", b.dataset.v === tab ? "page" : "false");
    }
    $songsPage.hidden = tab !== "songs";
    $scoresPage.hidden = tab !== "scores";
    $nextPage.hidden = tab !== "next";
    $page.classList.toggle("on-next", tab === "next"); // clears the party header out of the way
  }
  const $board = h("section", { class: "card board-card" });
  const $sungList = h("ol", { class: "songs" });
  const $rate = h("section", { class: "card rate-card", hidden: true, "aria-label": "Score the last song" });
  const partyTop = h("section", { class: "party-top" },
    $collage,
    h("div", { class: "pt-text" },
      h("h1", { class: "party-name", text: party.name }),
      $count,
      isTestName(party.name) ? h("p", { class: "muted", text: isOwner() ? "Test event. Only you see it." : "Test event." }) : null,
      party.kids ? h("p", { class: "muted" }, "Kids' party. ",
        h("a", { class: "linkish", href: `./?p=${partyId}&view=kids`, text: "See the kids' screen" })) : null),
    h("div", { class: "row wrap pt-actions" },
      $guestsBtn,
      $inviteBtn,
      h("button", { class: "btn btn-ghost", type: "button", onclick: () => openRoulette() }, "Song roulette"),
      $appleBtn,
      $openSpotify));

  // --- guest list: who's at this party ---
  let guestIds = new Set();
  const canManageGuests = () => isHost || isOwner();
  const guests = () => visiblePeople().filter((p) => guestIds.has(p.id));
  const amGuest = () => !!me && guestIds.has(me.id);
  async function setGuest(person, here) {
    const { error } = await db.rpc("set_guest", { p_party: partyId, p_person: person.id, p_here: here });
    if (error) { toast("That didn't work. Try again."); return false; }
    if (here) guestIds.add(person.id); else guestIds.delete(person.id);
    guestsSeen = null; // drawn ahead of the database, so redraw on the next load
    renderGuests(); renderJoin(); renderAddAs(); renderList();
    return true;
  }
  const $guests = h("section", { class: "card guests-card", hidden: true });
  let editingGuests = false;
  // One input for the whole visit, so a live update doesn't wipe a half-typed name.
  const $guestIn = h("input", { class: "field field-sm", placeholder: "Add a guest by name", maxlength: "40",
    list: "guest-options", autocomplete: "off", enterkeyhint: "done", "aria-label": "Add a guest by name",
    onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); addGuest(); } } });
  async function addGuest() {
    const n = $guestIn.value.replace(/\s+/g, " ").trim();
    if (!n) return;
    if (isAnyone(n)) return toast("Pick a real name");
    let p = personByName(n);
    if (!p) { try { p = await registerPerson(n); } catch { return toast("Couldn't add them. Try again."); } }
    if (guestIds.has(p.id)) return toast(`${p.name} is already here`);
    if (await setGuest(p, true)) { $guestIn.value = ""; toast(`Added ${p.name}`); }
  }
  function renderGuests() {
    const typing = document.activeElement === $guestIn;
    const list = guests().sort((a, b) => a.name.localeCompare(b.name));
    const addable = visiblePeople().filter((p) => !guestIds.has(p.id))
      .sort((a, b) => a.name.localeCompare(b.name));
    // Hosts add guests by name: pick someone from the list, or type a new name to create them.
    let $add = null;
    if (canManageGuests()) {
      $add = h("div", { class: "row guest-add" }, $guestIn,
        h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: addGuest }, "Add"),
        h("datalist", { id: "guest-options" }, addable.map((p) => h("option", { value: p.name }))));
    }
    $guestsBtn.textContent = `Singers (${list.length})`;
    const canEdit = canManageGuests() || amGuest();
    $guests.replaceChildren(
      h("div", { class: "row guests-head" }, h("h2", { text: "Singers" }),
        canEdit ? h("button", { class: "linkish quiet", type: "button", onclick: () => { editingGuests = !editingGuests; renderGuests(); } }, editingGuests ? "Done" : "Edit") : null),
      !list.length ? h("p", { class: "muted small", text: "No one yet." })
      : !editingGuests ? h("div", { class: "guest-list" }, list.map((p) => h("span", { class: "guest", style: `--pc:${p.color}` },
        avatar(p, "sm"), h("span", { class: "guest-name", text: p.name }))))
      : h("div", { class: "guest-list" }, list.map((p) => h("span", { class: "guest", style: `--pc:${p.color}` },
        avatar(p, "sm"), h("span", { class: "guest-name", text: p.name }),
        canManageGuests() || p.id === me?.id ? h("button", {
          class: "chip-x", type: "button", "aria-label": p.id === me?.id ? "Leave this party" : `Remove ${p.name}`,
          title: p.id === me?.id ? "Leave" : "Remove", onclick: () => setGuest(p, false),
        }, "×") : null))),
      h("div", { class: "row wrap guest-actions" },
        me && !amGuest() ? h("button", { class: "btn btn-accent btn-sm", type: "button", onclick: () => setGuest(me, true) }, "Join this party") : null,
        editingGuests ? $add : null));
    if (typing && $guestIn.isConnected) $guestIn.focus();
  }

  let $syncBtn = null;
  if (isHost) $syncBtn = h("button", { class: "btn btn-ghost", onclick: onSync });

  // --- Apple Music: one playlist in the owner's library, kept up to date ---
  const $applePanel = h("section", { class: "card apple-card", hidden: true });
  // connected: null = checking, false, true or "not-configured". info: what Apple says
  // about the playlist (null = no playlist), or undefined until we've asked.
  let apple = { connected: null, busy: false, note: "", info: undefined, syncedAt: null, playlists: [] };
  const catId = (s) => (/^am:(\d+)$/.exec(s.track_id) ?? [])[1] ?? null;
  // Compare the Apple playlist with the list: what's missing, what's extra, is it in turn order?
  function appleHealth() {
    const tracks = apple.info?.tracks ?? [];
    const inApple = new Set(tracks);
    const todo = songs.filter((s) => !s.played_at);
    const waiting = todo.filter((s) => !catId(s) || !inApple.has(catId(s)));
    const live = new Set(songs.map(catId).filter(Boolean));
    const extra = tracks.filter((id) => !live.has(id));
    // Order only matters for songs still to sing.
    const left = new Set(todo.map(catId).filter(Boolean));
    const want = songOrder().filter((s) => !s.played_at).map(catId).filter((id) => id && inApple.has(id));
    const have = tracks.filter((id) => left.has(id));
    const outOfOrder = want.some((id, i) => have[i] !== id);
    return { waiting, extra, outOfOrder, count: tracks.length };
  }
  const ago = (t) => {
    if (!t) return "";
    const m = Math.round((Date.now() - new Date(t)) / 60000);
    return m < 1 ? "just now" : m < 60 ? `${m} min ago` : new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  };
  function renderApple() {
    if (!isHost) return;
    const has = !!party.apple_playlist_id;
    const link = applePlaylistLink(party);
    const btn = (label, onclick, cls = "btn-ghost") =>
      h("button", { class: `btn ${cls}`, type: "button", disabled: apple.busy, onclick }, label);
    const line = (cls, text) => h("p", { class: `apple-state ${cls}`, text });
    let body = [];
    let dot = "off";
    if (apple.connected === null) body = [h("p", { class: "muted small", text: "Checking Apple Music…" })];
    else if (apple.connected === "not-configured") body = [h("p", { class: "muted", text: "Add the Apple key to Supabase to switch this on." })];
    else if (!apple.connected) {
      body = [
        h("p", { class: "muted", text: "Sign in to your Apple Music once. Songs then go into a playlist in your library, and songs you add to it on the iPad show up here." }),
        btn(apple.busy ? "Connecting…" : "Connect Apple Music", connectApple, "btn-accent"),
      ];
    } else if (!has) {
      body = [
        h("p", { class: "muted", text: "No Apple Music playlist for this party yet. It's made in your library in Taking turns order, then new songs are added as they come in." }),
        btn(apple.busy ? "Making it…" : "Create Apple Music playlist", () => syncApple({ force: true, loud: true }), "btn-accent"),
      ];
    } else if (apple.info === undefined) {
      body = [h("p", { class: "muted small", text: "Checking the playlist…" })];
      dot = "ok";
    } else {
      const { waiting, extra, outOfOrder, count } = appleHealth();
      const name = apple.info?.name || `🎤 ${party.name}`;
      const states = [];
      if (waiting.length) states.push(line("warn", `${waiting.length === 1 ? "1 song isn't" : `${waiting.length} songs aren't`} in it yet: ${waiting.slice(0, 3).map((s) => s.title).join(", ")}${waiting.length > 3 ? "…" : ""}`));
      if (outOfOrder) states.push(line("warn", "It's not in Taking turns order. Apple can't reorder a playlist, so make a fresh one to fix it."));
      if (extra.length) states.push(line("muted", `${extra.length === 1 ? "1 song was" : `${extra.length} songs were`} deleted here but ${extra.length === 1 ? "is" : "are"} still in Apple Music. Skip ${extra.length === 1 ? "it" : "them"}, or make a fresh playlist.`));
      if (!states.length) states.push(line("ok", "Up to date and in Taking turns order ✓"));
      dot = waiting.length || outOfOrder ? "warn" : "ok";
      body = [
        h("div", { class: "apple-head" },
          h("strong", { text: name }),
          h("span", { class: "muted small", text: `${count === 1 ? "1 song" : `${count} songs`}${apple.syncedAt ? ` · synced ${ago(apple.syncedAt)}` : ""}` })),
        ...states,
        h("div", { class: "row wrap" },
          link ? h("a", { class: "btn btn-accent", href: link, target: "_blank", rel: "noopener" }, "Open in Apple Music") : null,
          waiting.length ? btn(apple.busy ? "Working…" : "Add missing songs", () => syncApple({ force: true, loud: true })) : null,
          btn("Make a fresh playlist", freshApple, outOfOrder || extra.length ? "btn-accent" : "btn-ghost")),
        h("p", { class: "small muted", text: "Songs are added automatically while this page is open." }),
        nightControl(),
      ];
    }
    // Every Apple Music playlist made for this party that's still in the library.
    const all = apple.playlists ?? [];
    if (apple.connected === true && all.length && (all.length > 1 || !all[0].current)) {
      body.push(h("hr"), h("h3", { class: "apple-sub", text: `This party's playlists in Apple Music (${all.length})` }),
        h("ul", { class: "apple-list" }, all.map((p) => h("li", { class: p.current ? "current" : "" },
          h("div", {},
            h("a", { href: `https://music.apple.com/library/playlist/${p.id}`, target: "_blank", rel: "noopener", text: p.name || "Untitled" }),
            h("div", { class: "muted small", text: `${p.count === 1 ? "1 song" : `${p.count} songs`}${p.made ? ` · made ${new Date(p.made).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : ""}` })),
          h("span", { class: `apple-tag ${p.current ? "ok" : ""}`, text: p.current ? "Synced" : "Old copy" })))),
        all.some((p) => !p.current) ? h("p", { class: "small muted", text: "Old copies aren't updated. Apple doesn't let apps delete playlists, so delete them in the Music app to avoid picking the wrong one." }) : null);
    }
    if (apple.note) body.push(h("p", { class: "small apple-state warn", text: apple.note }));
    $appleDot.className = `dot-apple ${dot}`;
    $applePanel.replaceChildren(
      h("div", { class: "row guests-head" }, h("h2", { text: "Apple Music" })),
      ...body);
  }
  // "Start the night": from now on, songs that play in Apple Music (on any of your
  // devices) are marked as sung. Anything played before this is ignored.
  const tracking = () => party.apple_tracking_until && new Date(party.apple_tracking_until) > new Date();
  function nightControl() {
    if (tracking()) {
      const until = new Date(party.apple_tracking_until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      return h("div", { class: "night on" },
        h("p", { class: "apple-state ok", text: `Marking songs as sung when they play in Apple Music, until ${until}.` }),
        h("button", { class: "linkish quiet", type: "button", disabled: apple.busy, onclick: () => setNight(false) }, "Stop"));
    }
    return h("div", { class: "night" },
      h("p", { class: "small muted", text: "When the singing starts, tap this. Songs that then play in Apple Music get marked as sung, and ones that aren't on the playlist are added to Played. That includes music played on your other devices." }),
      h("button", { class: "btn btn-ghost", type: "button", disabled: apple.busy, onclick: () => setNight(true) }, "Start the night"));
  }
  async function setNight(on) {
    apple.busy = true; renderApple();
    try {
      const r = await appleCall({ action: "night", party: partyId, hostKey, on });
      if (r.connected === false) { apple.connected = false; return; }
      party.apple_tracking_until = r.trackingUntil;
      toast(on ? "Started. Songs will move to Played as they're sung 🎤" : "Stopped marking sung songs");
    } catch { toast("Couldn't do that. Try again."); } finally { apple.busy = false; renderApple(); renderPlayed(); renderNext(); }
  }
  // Ask Apple Music what's been played right now, instead of waiting for the next check.
  async function getPlayed() {
    checkingPlayed = true; renderPlayed();
    try {
      const r = await appleCall({ action: "played", party: partyId, hostKey });
      if (r.connected === false) {
        apple.connected = false; renderApple();
        toast("Apple Music needs connecting again");
      } else if (!r.tracking) {
        party.apple_tracking_until = null; renderApple();
        toast("Tap Start the night first");
      } else {
        if (r.sung) await refresh();
        toast(r.sung ? `${plural(r.sung, "song")} played${r.added ? `, ${r.added} not on the playlist` : ""} ✓`
          : `Nothing new yet.${r.latest ? ` Apple's latest is ${r.latest}.` : ""}`);
      }
    } catch { toast("Couldn't reach Apple Music. Try again."); } finally { checkingPlayed = false; renderPlayed(); }
  }

  async function appleStatus() {
    try {
      const r = await appleCall({ action: "status" });
      apple.connected = r.connected;
      if (r.connected && party.apple_playlist_id) appleInfo();
    } catch (e) {
      apple.connected = e.code === "not-configured" ? "not-configured" : false;
    }
    renderApple();
  }
  // Ask Apple whether the playlist is still there, and what's in it.
  async function appleInfo() {
    if (!isHost || !apple.connected || apple.connected === "not-configured") return;
    appleCheckedAt = Date.now();
    try {
      const r = await appleCall({ action: "info", party: partyId });
      if (r.connected === false) { apple.connected = false; return; }
      apple.playlists = r.playlists ?? [];
      const cur = apple.playlists.find((p) => p.current);
      if (!cur) {
        if (r.gone) apple.note = "The synced playlist was deleted in Apple Music. Make a new one.";
        party.apple_playlist_id = null; party.apple_playlist_url = null;
        apple.info = null;
      } else {
        apple.info = cur;
        apple.syncedAt = r.syncedAt;
      }
    } catch { /* keep what we had */ } finally { renderApple(); }
  }
  async function connectApple() {
    apple.busy = true; apple.note = ""; renderApple();
    try {
      const mk = await loadMusicKit();
      const userToken = await mk.authorize();
      if (!userToken) throw new Error("Sign-in was cancelled");
      const r = await appleCall({ action: "connect", party: partyId, hostKey, userToken });
      apple.connected = !!r.connected;
      if (!r.connected) throw new Error("Apple Music didn't accept the sign-in. Is your subscription active?");
      toast("Apple Music connected ✓");
      apple.busy = false;
      if (party.apple_playlist_id) appleInfo();
    } catch (e) {
      apple.note = e.code === "not-configured" ? "The Apple key isn't in Supabase yet." : (e.message || "Couldn't connect.");
    } finally {
      apple.busy = false; renderApple();
    }
  }
  let appleSyncing = false;
  let appleCheckedAt = 0;
  // Reading the playlist back is the slowest call, so after a quiet sync only do it when there's
  // a reason: the panel is open, songs look missing, or the last look was 5 minutes ago.
  const appleNeedsLook = () => openPanel === "apple" || !apple.info
    || Date.now() - appleCheckedAt > 5 * 60000 || appleHealth().waiting.length > 0;
  // Push new songs to Apple Music and pull in songs added there. Quiet unless loud.
  async function syncApple({ force = false, loud = false } = {}) {
    if (appleSyncing || (!party.apple_playlist_id && !loud)) return;
    appleSyncing = true;
    if (loud) { apple.busy = true; apple.note = ""; renderApple(); }
    try {
      const r = await appleCall({ action: "sync", party: partyId, force, order: songOrder().map((s) => s.id) });
      if (r.connected === false) {
        apple.connected = false;
        if (r.expired) apple.note = "Your Apple Music sign-in has expired. Connect again.";
      } else if (r.playlist) {
        if (r.playlist !== party.apple_playlist_id) {
          const { data } = await db.from("parties").select("apple_playlist_id, apple_playlist_url").eq("id", partyId).maybeSingle();
          Object.assign(party, data ?? { apple_playlist_id: r.playlist });
        }
        if (r.pulled) { await refresh(); toast(`${r.pulled === 1 ? "1 song" : `${r.pulled} songs`} added from Apple Music`); }
        else if (r.sung) await refresh();
        if (r.recreated) toast("The Apple Music playlist had been deleted, so a new one was made ✓");
        else if (r.created && loud) toast(`Apple Music playlist made with ${r.pushed === 1 ? "1 song" : `${r.pushed} songs`} ✓`);
        else if (loud) toast(r.skipped ? "Already syncing. Try again in a moment." : r.pushed ? `Added ${r.pushed === 1 ? "1 song" : `${r.pushed} songs`} to Apple Music ✓` : "Apple Music already has every song ✓");
        if (isHost && (loud || r.pushed || r.pulled || r.recreated || appleNeedsLook())) await appleInfo();
      }
    } catch {
      if (loud) toast("Couldn't reach Apple Music. Try again.");
    } finally {
      appleSyncing = false; apple.busy = false; renderApple();
    }
  }
  async function freshApple() {
    if (!confirm("Make a new Apple Music playlist of the songs still to sing, in Taking turns order?\n\nApple doesn't let apps delete playlists, so the old one stays in your library. Delete it in the Music app if you like.")) return;
    apple.busy = true; apple.note = ""; renderApple();
    try {
      const r = await appleCall({ action: "fresh", party: partyId, hostKey, order: songOrder().map((s) => s.id) });
      if (r.connected === false) { apple.connected = false; return toast("Connect Apple Music first"); }
      const { data } = await db.from("parties").select("apple_playlist_id, apple_playlist_url").eq("id", partyId).maybeSingle();
      if (data) Object.assign(party, data);
      if (r.pulled) await refresh();
      toast("Fresh playlist made ✓ Pick it in Music on the Apple TV.");
      await appleInfo();
    } catch {
      toast("Couldn't make the playlist. Try again.");
    } finally {
      apple.busy = false; renderApple();
    }
  }


  const sharePanel = h("section", { class: "card host-card", hidden: true },
      h("h2", { text: "Share" }),
      h("p", { class: "muted", text: "Anyone with this link can add songs." }),
      h("div", { class: "linkbox", text: guestLink.replace(/^https:\/\//, "") }),
      h("div", { class: "row wrap" },
        h("a", {
          class: "btn btn-accent",
          href: `https://wa.me/?text=${encodeURIComponent(`Add your karaoke songs 🎤 ${guestLink}`)}`,
          target: "_blank", rel: "noopener",
        }, "Send by WhatsApp"),
        h("button", { class: "btn btn-ghost", onclick: () => copy(guestLink, "Link copied") }, "Copy link"),
        navigator.share ? h("button", {
          class: "btn btn-ghost",
          onclick: () => navigator.share({ title: party.name, text: "Add your karaoke songs 🎤", url: guestLink }).catch(() => {}),
        }, "More options") : null),
      ...(isHost ? [h("hr"),
      h("h2", { text: "Spotify playlist" }),
      h("p", { class: "muted", text: "Creates the playlist in your Spotify. Press again any time to bring it up to date." }),
      $syncBtn,
      h("hr"),
      h("p", { class: "small muted" },
        h("strong", { text: "Your host link. " }),
        "Open it on another device to manage the list. Keep it to yourself."),
      h("button", {
        class: "linkish",
        onclick: () => copy(`${guestLink}#host=${hostKey}`, "Host link copied"),
      }, "Copy my host link")] : []));

  // --- right column: add songs ---
  const myName = () => me?.name ?? "";
  const $join = h("div", { class: "join-banner", hidden: true });
  function renderJoin() {
    $join.hidden = !me || amGuest();
    if ($join.hidden) return;
    $join.replaceChildren(h("span", { text: "Are you at this party?" }),
      h("button", { class: "btn btn-accent btn-sm", type: "button", onclick: () => setGuest(me, true) }, "Join"));
  }
  // The owner can add a song for someone else: a guest's request, or a fix to the list.
  let addAs = ""; // "" = me, otherwise a person's name
  const NEW_PERSON = "\u0000new";
  const $addAs = h("select", { class: "field field-sm", "aria-label": "Add songs as" });
  const $addAsNew = h("input", { class: "field field-sm", placeholder: "Their name", maxlength: "40",
    autocomplete: "off", enterkeyhint: "done", "aria-label": "Their name", hidden: true });
  const $addAsRow = h("div", { class: "add-as", hidden: true },
    h("label", { class: "add-as-label", text: "Adding as" }), $addAs, $addAsNew);
  function renderAddAs() {
    $addAsRow.hidden = !isOwner();
    if ($addAsRow.hidden) return;
    const here = guests().filter((p) => p.id !== me?.id).sort((a, b) => a.name.localeCompare(b.name));
    const others = visiblePeople().filter((p) => p.id !== me?.id && !guestIds.has(p.id));
    const opt = (p) => h("option", { value: p.name, text: p.name });
    const known = !addAs || personByName(addAs);
    $addAs.replaceChildren(
      h("option", { value: "", text: `Me (${me.name})` }),
      here.length ? h("optgroup", { label: "At this party" }, here.map(opt)) : null,
      others.length ? h("optgroup", { label: "Everyone else" }, others.map(opt)) : null,
      h("option", { value: NEW_PERSON, text: "Someone new…" }));
    if (!$addAsNew.hidden) $addAs.value = NEW_PERSON;
    else $addAs.value = known ? (personByName(addAs)?.name ?? "") : "";
    $addAsRow.classList.toggle("on", !!addAs);
  }
  $addAs.addEventListener("change", () => {
    const isNew = $addAs.value === NEW_PERSON;
    $addAsNew.hidden = !isNew;
    addAs = isNew ? $addAsNew.value.replace(/\s+/g, " ").trim() : $addAs.value;
    if (isNew) $addAsNew.focus();
    $addAsRow.classList.toggle("on", !!addAs);
  });
  $addAsNew.addEventListener("input", () => {
    addAs = $addAsNew.value.replace(/\s+/g, " ").trim();
    $addAsRow.classList.toggle("on", !!addAs);
  });
  const $search = h("input", {
    class: "field search", type: "search", placeholder: "Song or artist", autocomplete: "off",
    enterkeyhint: "search", "aria-label": "Search songs",
  });
  const $results = h("div", { class: "results" });
  // "Need ideas?": Apple's Sing playlists, or songs like the ones already on the list.
  let ideasOpen = false;
  let ideasTab = party.kids ? "vibe" : "sing";
  const IDEA_COUNT = 8;
  // Kids' parties only get ideas from our own hand-picked kids' list, by vibe.
  const vibes = KIDS_VIBES;
  let vibe = vibes.some((v) => v[0] === store.get("idea-vibe")) ? store.get("idea-vibe") : vibes[0][0];
  let ideaRows = []; // [{ track, idea, because }]
  let ideasSeq = 0;
  let likeKey = "";
  const $ideaGrid = h("div", { class: "grid2" });
  const $ideaNote = h("p", { class: "muted small", hidden: true });
  const $vibeChips = h("div", { class: "vibe-chips" });
  const $ideaTitle = h("h3", { class: "idea-title" });
  const $ideaMore = h("button", { class: "btn btn-ghost idea-more", type: "button", onclick: () => loadIdeas() }, "Give me more");
  // Apple Music's own Sing playlists: shelves to browse, or the songs in the one that's open.
  const SING_PAGE = 20;
  const $singShelves = h("div", { class: "sing-shelves" });
  const $singList = h("div", { class: "sing-list", hidden: true });
  const $sing = h("div", { class: "sing", hidden: true }, $singShelves, $singList);
  let singOpen = null; // { playlist, tracks (null while loading), failed, shown }
  const tabBtns = [["sing", "Apple Sing"], ["like", "Like tonight's songs"]].map(([v, label]) =>
    h("button", { class: "seg-btn", type: "button", "data-v": v, onclick: () => { ideasTab = v; loadIdeas(); } }, label));
  const $ideas = h("div", { class: "ideas", hidden: true },
    party.kids ? null : h("div", { class: "seg", role: "group", "aria-label": "Ideas" }, tabBtns),
    $vibeChips,
    $ideaTitle, $ideaNote, $ideaGrid, $ideaMore, $sing);
  const $ideasBtn = h("button", { class: "linkish quiet", type: "button", "aria-expanded": "false",
    onclick: () => {
      ideasOpen = !ideasOpen;
      $ideasBtn.setAttribute("aria-expanded", String(ideasOpen));
      $ideasBtn.textContent = ideasOpen ? "Hide ideas" : "Need ideas?";
      $ideas.hidden = !ideasOpen;
      if (ideasOpen) loadIdeas();
    } }, "Need ideas?");

  const addCard = h("section", { class: "card add-card" },
    h("h2", { text: "Add a song" }),
    $join,
    $addAsRow,
    h("div", { class: "search-wrap" }, h("span", { class: "search-icon", "aria-hidden": "true" }, "🔍"), $search),
    $results, $ideasBtn, $ideas);

  // --- right column: the list ---
  const $list = h("ol", { class: "songs" });
  const $deletedSummary = h("summary");
  const $deletedList = h("ul", { class: "songs" });
  const $deleted = h("details", { class: "deleted-songs", hidden: true, ontoggle: (e) => { deletedOpen = e.target.open; } },
    $deletedSummary, $deletedList);
  // Songs already played, latest first: five of them until someone asks for the rest.
  const PLAYED_SHORT = 5;
  let allPlayed = false;
  let checkingPlayed = false;
  const $played = h("section", { class: "played-songs", hidden: true, "aria-label": "Played songs" });
  let view = ["order", "submitter"].includes(store.get("view2")) ? store.get("view2") : "turns";
  const viewBtns = [["turns", "Taking turns"], ["order", "As added"], ["submitter", "Added by"]].map(([v, label]) =>
    h("button", { class: "seg-btn", type: "button", "data-v": v, onclick: () => { view = v; store.set("view2", v); renderList(); } }, label));
  const $reuse = h("a", { class: "btn btn-ghost btn-sm reuse-btn", href: `./?adults&from=${partyId}`, hidden: true }, "Reuse this playlist");
  const listCard = h("section", { class: "card list-card" },
    h("div", { class: "row wrap list-head" }, h("h2", { text: "The playlist" }),
      h("div", { class: "seg", role: "group", "aria-label": "Show songs" }, viewBtns)),
    $list, $played, $deleted, $reuse);

  const $songsPage = h("div", { class: "party-grid" }, addCard, listCard);
  const $scoresPage = h("div", { class: "party-grid scores-page", hidden: true }, $rate, $board,
    h("section", { class: "card sung-card" }, h("h2", { text: "Sung so far" }), $sungList));
  const $nextPage = h("section", { class: "next-page", hidden: true, "aria-label": "Next up" });
  const $page = h("div", { class: "party-page" }, partyTop, $guests, sharePanel, $applePanel, $tabs, $songsPage, $nextPage, $scoresPage);
  $app.replaceChildren($page);

  // --- behaviour ---

  // Song roulette: everyone at the party, all the songs.
  const everyone = () => guests().map((p) => p.name).sort((a, b) => a.localeCompare(b));
  const openRoulette = () => showRoulette({ songs, people: everyone(), singersOf, h, cover, toast, colorOf, avatarOf });

  function copy(text, msg) {
    navigator.clipboard.writeText(text).then(() => toast(msg), () => toast("Couldn't copy. Long-press the link instead."));
  }

  // A song sung before can be on the list again: the one still to sing comes first.
  const onList = (trackId) => songs.find((s) => s.track_id === trackId && !s.played_at) ?? songs.find((s) => s.track_id === trackId);

  function addButton(track) {
    const existing = onList(track.id);
    const btn = h("button", {
      class: `add ${existing ? "added" : ""}`,
      "aria-label": existing ? `Already added by ${existing.requested_by}` : `Add ${track.title}`,
      title: existing ? `Added by ${existing.requested_by}` : "Add",
      onclick: () => addSong(track, btn),
    }, existing ? "✓" : "+");
    return btn;
  }

  function trackRow(track, compact = false, extra = null) {
    const meta = [track.album, track.year].filter(Boolean).join(" · ");
    return h("div", { class: `track ${compact ? "compact" : ""}` },
      playCover(track),
      h("div", { class: "track-text" },
        h("div", { class: "t-title", text: track.title }),
        h("div", { class: "t-artist", text: track.artist }),
        !compact && meta ? h("div", { class: "t-meta", text: meta }) : null,
        extra),
      addButton(track));
  }

  const askSing = async (body) => {
    const { data, error } = await db.functions.invoke("apple-ideas", { body });
    if (error) throw error;
    return data;
  };

  async function loadShelves() {
    if ($singShelves.children.length && !$singShelves.dataset.failed) return;
    delete $singShelves.dataset.failed;
    $singShelves.replaceChildren(h("p", { class: "muted small", text: "Finding playlists…" }));
    try {
      const { groups } = await askSing({ action: "sing" });
      if (!groups?.length) throw new Error("no playlists");
      $singShelves.replaceChildren(...groups.map((g) => h("section", { class: "sing-shelf", "aria-label": g.name },
        h("h3", { class: "idea-title", text: g.name }),
        h("div", { class: "sing-row" }, g.playlists.map((p) => h("button", { class: "sing-tile", type: "button", onclick: () => openSing(p) },
          cover(p.image), h("span", { class: "sing-name", text: p.name })))))));
    } catch {
      $singShelves.dataset.failed = "1";
      $singShelves.replaceChildren(h("p", { class: "muted small", text: "Couldn't load the playlists just now. " },
        h("button", { class: "linkish", type: "button", onclick: loadShelves }, "Try again")));
    }
  }

  async function openSing(playlist) {
    const mine = singOpen = { playlist, tracks: null, failed: false, shown: SING_PAGE };
    renderSing();
    $ideas.scrollIntoView({ block: "start" });
    try {
      const { tracks } = await askSing({ action: "songs", id: playlist.id });
      if (!tracks?.length) throw new Error("no songs");
      mine.tracks = tracks;
    } catch { mine.failed = true; }
    if (singOpen === mine) renderSing();
  }

  function renderSing() {
    $singShelves.hidden = !!singOpen;
    $singList.hidden = !singOpen;
    if (!singOpen) return;
    const { playlist, tracks, failed, shown } = singOpen;
    $singList.replaceChildren(
      h("button", { class: "linkish", type: "button", onclick: () => { singOpen = null; renderSing(); $ideas.scrollIntoView({ block: "start" }); } }, "← All playlists"),
      h("h3", { class: "idea-title", text: playlist.name }),
      h("div", { class: "grid2" }, tracks ? tracks.slice(0, shown).map((t) => trackRow(t, true))
        : h("p", { class: "muted small", text: failed ? "Couldn't load the songs just now. " : "Finding songs…" },
          failed ? h("button", { class: "linkish", type: "button", onclick: () => openSing(playlist) }, "Try again") : null)),
      tracks && tracks.length > shown ? h("button", { class: "btn btn-ghost idea-more", type: "button",
        onclick: () => { singOpen.shown += SING_PAGE; renderSing(); } }, `Show more (${tracks.length - shown} left)`) : "");
  }

  function renderIdeas() {
    tabBtns.forEach((b) => b.classList.toggle("on", b.dataset.v === ideasTab));
    const sing = ideasTab === "sing";
    $sing.hidden = !sing;
    $ideaTitle.hidden = $ideaGrid.hidden = sing;
    if (sing) { $vibeChips.hidden = $ideaNote.hidden = $ideaMore.hidden = true; renderSing(); return; }
    $vibeChips.hidden = ideasTab !== "vibe";
    // The chips stay put (rebuilding them would drop the tapped button and make the page jump).
    if (!$vibeChips.children.length) {
      $vibeChips.append(...vibes.map(([v, label, color]) => h("button", {
        class: "vibe-chip", type: "button", style: `--c: ${color}`, "data-v": v,
        onclick: () => { vibe = v; store.set("idea-vibe", v); loadIdeas(); },
      }, label)));
    }
    for (const b of $vibeChips.children) {
      b.classList.toggle("on", b.dataset.v === vibe);
      b.setAttribute("aria-pressed", String(b.dataset.v === vibe));
    }
    const v = vibes.find((x) => x[0] === vibe);
    $ideaTitle.textContent = ideasTab === "vibe" ? v[1] : "You might like";
    $ideaTitle.style.setProperty("--c", ideasTab === "vibe" ? v[2] : "var(--neon)");
    $ideaGrid.replaceChildren(...ideaRows.map(({ track, idea, because }) => {
      const row = trackRow(track, true,
        because ? h("div", { class: "t-why", text: `Because ${because.requested_by} picked ${because.title}` }) : null);
      // The level sits after the song name, to keep each row short.
      if (!because && idea?.level) {
        const t = row.querySelector(".t-title");
        t.replaceChildren(h("span", { class: "t-name", text: track.title }), h("span", { class: "level", text: LEVELS[idea.level] }));
      }
      return row;
    }));
  }

  // Apple Music's songs like the ones on the list, remembered for the visit.
  const applePools = new Map();
  async function applePool() {
    if (party.kids) return [];
    const ids = songs.slice(-8).map((x) => x.track_id).filter((id) => id?.startsWith("am:")).map((id) => id.slice(3));
    if (!ids.length) return [];
    const key = ids.join();
    if (!applePools.has(key)) {
      applePools.set(key, db.functions.invoke("apple-ideas", { body: { action: "like", ids } })
        .then(({ data, error }) => {
          if (error) throw error;
          return data.items ?? [];
        })
        .catch(() => { applePools.delete(key); return []; }));
    }
    const pool = await applePools.get(key);
    // "because" names a song on the list by its id: swap in the song itself.
    return pool.map((x) => ({ ...x, because: songs.find((s) => s.track_id === x.because) }))
      .filter((x) => x.track && x.because);
  }

  async function loadIdeas() {
    const seq = ++ideasSeq;
    if (ideasTab === "sing") { renderIdeas(); loadShelves(); return; }
    $ideaMore.hidden = false;
    const picks = ideasTab === "vibe" ? byVibe(vibe, songs, IDEA_COUNT * 3, KIDS_IDEAS) : likeTheList(songs, IDEA_COUNT * 3);
    likeKey = songs.map((s) => s.id).join();
    $ideaNote.hidden = ideasTab !== "like" || songs.length > 0;
    $ideaNote.textContent = "Add a few songs first, then ideas like them show up here.";
    // Keep the old songs on screen, faded, while the new ones load, so the page doesn't shrink and jump.
    renderIdeas();
    $ideaGrid.classList.add("loading");
    if (!ideaRows.length) $ideaGrid.replaceChildren(h("p", { class: "muted small", text: "Finding songs…" }));
    // Half from Apple Music (songs by artists like the ones on the list),
    // half from our own list. Always aim for 8: our list tops up whatever Apple can't fill.
    const fromApple = shuffle((await applePool()).filter((x) => !onList(x.track.id) && !songs.some((s) => sameSong(s, x.track))));
    if (seq !== ideasSeq) return;
    const apple = [];
    for (const x of fromApple) {
      if (apple.length >= IDEA_COUNT / 2) break;
      if (!apple.some((y) => y.track.id === x.track.id || sameSong(y.track, x.track))) apple.push(x);
    }
    const ours = [];
    const clash = (x) => [...apple, ...ours].some((f) => f.track.id === x.track.id || sameSong(f.track, x.track));
    for (let i = 0; i < picks.length && apple.length + ours.length < IDEA_COUNT; i += IDEA_COUNT) {
      const batch = await Promise.all(picks.slice(i, i + IDEA_COUNT).map(async (p) => {
        try { const track = await findIdea(p.idea, party.kids); return track ? { ...p, track } : null; } catch { return null; }
      }));
      if (seq !== ideasSeq) return;
      for (const x of batch) if (x && !clash(x)) ours.push(x);
    }
    const found = [];
    while (apple.length || ours.length) {
      if (ours.length) found.push(ours.shift());
      if (apple.length) found.push(apple.shift());
    }
    $ideaGrid.classList.remove("loading");
    const height = $ideaGrid.offsetHeight;
    ideaRows = found.slice(0, IDEA_COUNT);
    renderIdeas();
    $ideaMore.hidden = ideasTab === "like" && !songs.length;
    if (!ideaRows.length && !(ideasTab === "like" && !songs.length)) {
      $ideaGrid.replaceChildren(h("p", { class: "muted small", text: "Couldn't load ideas just now. Try again in a moment." }));
    }
    // A shorter list mustn't pull the page up under the guest's finger.
    $ideaGrid.style.minHeight = `${Math.max(height, parseFloat($ideaGrid.style.minHeight) || 0)}px`;
  }

  let lastResults = [];
  function renderResults() {
    $results.replaceChildren(...lastResults.map((t) => trackRow(t)));
    if (!ideasOpen) return;
    // "Like tonight's songs" follows the list; otherwise just refresh the Add buttons.
    if (ideasTab === "like" && likeKey !== songs.map((s) => s.id).join()) loadIdeas();
    else if (ideasTab === "sing" || ideaRows.length) renderIdeas();
  }

  let searchSeq = 0;
  const runSearch = debounce(async (q) => {
    const seq = ++searchSeq;
    if (!q) { lastResults = []; renderResults(); return; }
    try {
      const tracks = await searchApple(q, party.kids);
      if (seq !== searchSeq) return;
      lastResults = tracks;
      if (!tracks.length) {
        $results.replaceChildren(h("p", { class: "muted small", text: "No matches. Try the artist's name too." }));
        return;
      }
      renderResults();
    } catch {
      if (seq === searchSeq) $results.replaceChildren(h("p", { class: "muted small", text: "Search isn't working right now. Try again in a moment." }));
    }
  }, 300);
  $search.addEventListener("input", () => runSearch($search.value.trim()));

  async function addSong(track, btn) {
    if (isOwner() && !$addAsNew.hidden && !addAs) { $addAsNew.focus(); return toast("Type their name first"); }
    if (isOwner() && addAs && isAnyone(addAs)) return toast("Pick a real name");
    const forSomeone = isOwner() && addAs && !sameName(addAs, myName());
    const name = forSomeone ? (personByName(addAs)?.name ?? addAs) : myName();
    const existing = onList(track.id);
    if (existing) return toast(`Already on the list, picked by ${existing.requested_by}`);
    const binned = deleted.find((s) => s.track_id === track.id);
    if (binned) return restoreSong(binned);
    if (!name) return viewWhoAreYou();
    btn.disabled = true;
    const error = await insertSong(partyId, track, name);
    btn.disabled = false;
    if (error) {
      if (error.code === "23505") { await refresh(); return toast("Someone just added that one"); }
      return toast("Couldn't add that. Try again.");
    }
    // Someone new has now been created, so they show up in the picker from here on.
    if (forSomeone && !$addAsNew.hidden) { $addAsNew.hidden = true; $addAsNew.value = ""; addAs = name; }
    // Whoever adds a song joins the party's guest list.
    const joiners = [name];
    Promise.all(joiners.map(async (n) => {
      const p = personByName(n) ?? await registerPerson(n).catch(() => null);
      if (p && !guestIds.has(p.id)) await db.rpc("set_guest", { p_party: partyId, p_person: p.id, p_here: true });
    })).then(() => refresh());
    toast(forSomeone ? `Added ${track.title} for ${name} 🎤` : `Added ${track.title} 🎤`);
    await refresh();
    syncApple();
  }

  // Who can delete: the person who added it, anyone singing it, or the host.
  // Deleted songs go to a "Deleted" section where anyone can bring them back.
  const canDelete = (s) => {
    if (isHost || isOwner()) return true;
    const mine = myName();
    return !!mine && [s.requested_by, ...singersOf(s)].some((n) => sameName(n, mine));
  };

  async function removeSong(song) {
    if (!confirmRemove(song)) return;
    const { error } = await db.rpc("set_song_deleted", {
      p_song_id: song.id, p_deleted: true, p_by: myName() || null, p_host_key: hostKey ?? null,
    });
    if (error) return toast("Couldn't delete that.");
    toast(`Deleted ${song.title}. It's in Deleted if you want it back.`);
    await refresh();
  }

  // Songs added straight to the Apple Music playlist (on the Apple TV or iPad) arrive
  // without a name. Anyone can say who added them; that person then sings it.
  function adderPicker(song) {
    const names = (guests().length ? guests() : visiblePeople())
      .map((p) => p.name).sort((a, b) => a.localeCompare(b));
    const sel = h("select", { class: "adder-pick", "aria-label": `Who added ${song.title}?` },
      h("option", { value: "", text: "Who added this?" }),
      names.map((n) => h("option", { value: n, text: n })));
    sel.addEventListener("change", async () => {
      if (!sel.value) return;
      const { error } = await db.rpc("set_song_adder", { p_song_id: song.id, p_name: sel.value });
      if (error) { sel.value = ""; return toast("Couldn't save that. Try again."); }
      toast(`${song.title} is now ${sel.value}'s`);
      refresh();
    });
    return sel;
  }

  async function setSung(song, played) {
    const { error } = await db.rpc("set_song_played", { p_song_id: song.id, p_played: played });
    if (error) return toast("Couldn't save that. Try again.");
    song.played_at = played ? new Date().toISOString() : null;
    songsSeen = null; // drawn ahead of the database, so redraw on the next load
    renderList();
    refresh();
  }

  // A song Apple Music played that nobody had picked: put it on the list to sing.
  async function playlistFromPlayed(song, btn) {
    btn.disabled = true;
    const { error } = await db.rpc("set_song_played", { p_song_id: song.id, p_played: false });
    if (error) { btn.disabled = false; return toast("Couldn't add that. Try again."); }
    toast(`${song.title} is on the playlist 🎤`);
    await refresh();
    syncApple();
  }

  // --- scores: anyone but the singers rates a sung song, 1 to 5 ---
  const { amSinger, canScore, myScore, scoreOf, standings } = scoring({
    me: () => me, people: () => people, scores: () => scores, singersOf, knownSingers, displayName });
  // Everyone's scores as a sound equaliser: a column per rating, Ouch to Legend, lit by how many gave it.
  // The most popular rating is always full height, so every singer and song gets its own shape.
  function equaliser(spread, steps, labels = false) {
    const most = Math.max(...spread, 1);
    return h("span", { class: `eq ${labels ? "eq-big" : ""}`, style: `--steps:${steps}`, "aria-hidden": labels ? null : "true" },
      RATINGS.map(([, word, color], i) => h("span", { class: "eq-col", style: `--c:${color};--lit:${spread[i] ? Math.max(1, Math.round((steps * spread[i]) / most)) : 0};--i:${i}` },
        labels ? h("span", { class: "eq-n", text: String(spread[i]) }) : null,
        h("span", { class: "eq-bar", "aria-hidden": "true" }),
        labels ? h("span", { class: "eq-word", text: word }) : null)));
  }
  const meter = ({ avg, spread }) => [equaliser(spread, 5), h("span", { text: showScore(avg) })];
  // Scores stay hidden from a guest until they've given theirs, so nobody just copies.
  const canSeeScore = (s) => !canScore(s) || myScore(s) != null;

  async function saveScore(song, score) {
    if (!me) return;
    const mine = { song_id: song.id, person_id: me.id, score };
    scores = scores.filter((x) => !(x.song_id === song.id && x.person_id === me.id));
    if (score != null) scores.push(mine);
    songsSeen = null; // drawn ahead of the database, so redraw on the next load
    renderList();
    const { error } = await db.rpc("set_song_score", { p_song_id: song.id, p_person: me.id, p_score: score });
    if (error) toast("Couldn't save that score. Try again.");
    refresh();
  }

  function scoreButtons(song, onPick) {
    const mine = myScore(song);
    return h("div", { class: `score-btns ${mine ? "picked" : ""}`, role: "group", "aria-label": `How was ${song.title}?` },
      RATINGS.map(([face, word, color], i) => h("button", {
        class: `score-btn ${mine === i + 1 ? "on" : ""}`, type: "button", style: `--c:${color}`, "aria-pressed": String(mine === i + 1),
        "aria-label": `${word}, ${i + 1} out of 5`, onclick: () => onPick(i + 1),
      }, h("span", { class: "sb-face", "aria-hidden": "true", text: face }), h("span", { class: "sb-word", text: word }))));
  }

  // The latest song this guest hasn't scored, at the top of the Scores tab so it's one tap.
  const skipKey = () => `score-skip:${partyId}:${me?.id}`;
  let thanks = null; // { id, timer }: just scored, stays up a moment before the next one
  function renderRate() {
    const recent = Date.now() - 12 * 3600000;
    const skipped = store.get(skipKey()) ?? [];
    const next = !me || !amGuest() ? [] : songs
      .filter((s) => canScore(s) && myScore(s) == null && new Date(s.played_at) > recent && !skipped.includes(s.id))
      .sort((a, b) => b.played_at.localeCompare(a.played_at));
    // A quiet count on the tab is the only nudge on the Songs page.
    $toScore.hidden = !next.length;
    $toScore.textContent = String(next.length);
    $toScore.setAttribute("aria-label", `${next.length} to score`);
    const done = thanks && songs.find((s) => s.id === thanks.id && canScore(s) && myScore(s) != null);
    const song = done || next[0];
    if (!song) { $rate.hidden = true; return; }
    const { avg, count } = scoreOf(song);
    $rate.hidden = false;
    $rate.classList.toggle("done", !!done);
    const [face, word, color] = done ? ratingOf(myScore(song)) : [];
    $rate.replaceChildren(
      h("div", { class: "row rate-head" },
        done ? h("span", { class: "rate-face", "aria-hidden": "true", text: face }) : cover(song.image),
        h("div", { class: "track-text" },
          h("h2", done ? { style: `color:${color}`, text: `${word}!` } : { text: "How was that?" }),
          h("div", { class: "rate-song" }, ...(done
            ? [count === 1 ? `First score for ${song.title}` : `${song.title} is on ${showScore(avg)} from ${plural(count, "score")}`]
            : [...nameTags(knownSingers(song), false), ` · ${song.title}`]))),
        done ? null : h("button", { class: "linkish quiet", type: "button", onclick: () => {
          store.set(skipKey(), [...skipped, song.id]);
          renderRate();
        } }, "Skip")),
      done ? "" : scoreButtons(song, (n) => {
        clearTimeout(thanks?.timer);
        thanks = { id: song.id, timer: setTimeout(() => { thanks = null; renderRate(); }, 2500) };
        saveScore(song, n);
      }));
  }

  // Score a song, see its result, or put right who sang it.
  let redrawSheet = null;
  function openSong(id, { editing = false } = {}) {
    let picked = null; // names while changing the singers
    const close = () => { $overlay.remove(); redrawSheet = null; document.removeEventListener("keydown", onKey); };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    const $body = h("div");
    const $other = h("input", { class: "field field-sm", placeholder: "Someone else", maxlength: "40", list: "singer-options",
      autocomplete: "off", enterkeyhint: "done", "aria-label": "Someone else who sang",
      onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); addOther(); } } });
    const $overlay = h("div", { class: "overlay", onclick: (e) => { if (e.target === e.currentTarget) close(); } },
      h("div", { class: "card profile song-sheet", role: "dialog", "aria-modal": "true", "aria-label": "Score and singers" }, $body));
    const isPicked = (n) => picked.some((x) => sameName(x, n));
    function addOther() {
      const n = $other.value.replace(/\s+/g, " ").trim();
      if (!n) return true;
      if (isAnyone(n) || sameName(n, APPLE_ADDED)) { toast("Pick a real name"); return false; }
      if (!isPicked(n)) picked.push(personByName(n)?.name ?? n);
      $other.value = "";
      draw();
      return true;
    }
    async function saveSingers(song, btn) {
      if (!addOther()) return;
      if (!picked.length) return toast("Pick who sang it");
      if (picked.length > 10) return toast("Ten singers at most");
      btn.disabled = true;
      const names = [...picked];
      const { error } = await db.rpc("set_song_singers", { p_song_id: song.id, p_names: names });
      if (error) { btn.disabled = false; return toast("Couldn't save that. Try again."); }
      // Whoever sang joins the party's guest list.
      await Promise.all(names.map(async (n) => {
        const p = personByName(n) ?? await registerPerson(n).catch(() => null);
        if (p && !guestIds.has(p.id)) await db.rpc("set_guest", { p_party: partyId, p_person: p.id, p_here: true });
      }));
      picked = null; editing = false;
      toast(`Sung by ${joinNames(names)}`);
      await refresh();
      redrawSheet?.();
    }
    function draw() {
      const song = songs.find((s) => s.id === id);
      if (!song || !song.played_at) return close();
      const singers = knownSingers(song);
      if (editing && !picked) picked = singers.map(displayName);
      const typing = document.activeElement === $other;
      const head = [
        h("div", { class: "row r-top" }, h("p", { class: "eyebrow", text: editing ? "Who sang it?" : "Score" }),
          h("button", { class: "r-close", type: "button", "aria-label": "Close", onclick: close }, "✕")),
        h("div", { class: "row sheet-song" }, cover(song.image),
          h("div", { class: "track-text" }, h("div", { class: "t-title", text: song.title }), h("div", { class: "t-artist", text: song.artist }))),
      ];
      if (editing) {
        const names = [...guests().map((p) => p.name), ...picked.filter((n) => !guests().some((p) => sameName(p.name, n)))]
          .sort((a, b) => a.localeCompare(b));
        const saveBtn = h("button", { class: "btn btn-accent", type: "button", onclick: () => saveSingers(song, saveBtn) }, "Save");
        $body.replaceChildren(...head,
          h("div", { class: "pick-people" }, names.map((n) => h("button", {
            class: `person-chip ${isPicked(n) ? "on" : ""}`, type: "button", style: `--pc:${colorOf(n)}`, "aria-pressed": String(isPicked(n)),
            onclick: () => { picked = isPicked(n) ? picked.filter((x) => !sameName(x, n)) : [...picked, n]; draw(); },
          }, h("span", { "aria-hidden": "true", text: avatarOf(n) ?? "" }), n))),
          h("div", { class: "row guest-add" }, $other,
            h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: addOther }, "Add"),
            h("datalist", { id: "singer-options" }, visiblePeople().filter((p) => !names.some((n) => sameName(n, p.name))).map((p) => h("option", { value: p.name })))),
          h("div", { class: "row sheet-actions" }, saveBtn,
            h("button", { class: "btn btn-ghost", type: "button", onclick: () => { if (!singers.length) return close(); picked = null; editing = false; $other.value = ""; draw(); } }, "Cancel")));
        if (typing) $other.focus();
        return;
      }
      const { avg, count, spread } = scoreOf(song);
      const mine = myScore(song);
      $body.replaceChildren(...head,
        h("div", { class: "sheet-singers" }, singers.length ? ["Sung by ", ...nameTags(singers)] : "We don't know who sang this.", " ",
          h("button", { class: "linkish quiet", type: "button", onclick: () => { editing = true; draw(); } }, singers.length ? "Change" : "Say who")),
        canSeeScore(song) && singers.length ? h("div", { class: "sheet-result" },
          avg == null ? h("span", { class: "muted", text: "No scores yet" })
            : [h("div", { class: "sheet-avg" }, h("span", { class: "big-score", text: showScore(avg) }), h("span", { class: "muted small", text: `out of 5, from ${plural(count, "score")}` })), equaliser(spread, 8, true)]) : "",
        canScore(song) ? h("p", { class: "label", text: mine == null ? "How was it?" : "Your score" }) : "",
        canScore(song) ? scoreButtons(song, (n) => saveScore(song, n)) : "",
        canScore(song) && mine != null ? h("button", { class: "linkish quiet sheet-clear", type: "button", onclick: () => saveScore(song, null) }, "Remove my score") : "",
        amSinger(song) ? h("p", { class: "muted small", text: "You sang this one, so the others score it." }) : "");
    }
    redrawSheet = draw;
    document.addEventListener("keydown", onKey);
    document.body.append($overlay);
    draw();
  }

  // --- scoreboard ---
  let boardTab = "singers";
  let openRow = null; // the row whose spread of scores is showing
  // The night's winners. Level scores share the title.
  function bestTile(label, rows, picture, detail) {
    const top = rows.filter((r) => r.place === 1);
    const names = top.map((r) => r.name);
    return h("div", { class: "best" },
      h("p", { class: "best-label", text: label }), h("div", { class: "best-pics" }, top.slice(0, 3).map(picture)),
      h("div", { class: "best-name", text: names.length > 3 ? `${names.length} tied` : names.join(" & ") }),
      top.length === 1 && detail(top[0]) ? h("div", { class: "muted small", text: detail(top[0]) }) : null,
      h("div", { class: "best-score" }, ...meter(top[0])));
  }
  function renderBoard() {
    const sung = songs.filter((s) => s.played_at);
    $sungList.replaceChildren(...[...sung].sort((a, b) => b.played_at.localeCompare(a.played_at)).map((s) =>
      h("li", { class: "song" }, playCover(s),
        h("div", { class: "track-text" },
          h("div", { class: "t-title", text: s.title }),
          h("div", { class: "t-artist", text: s.artist }),
          sungLine(s)),
        inlineScore(s))));
    const { singers, performances } = standings(songs);
    const singersTab = boardTab === "singers";
    const rows = singersTab ? singers : performances;
    const what = (r) => (singersTab
      ? h("div", { class: "b-what" }, avatar(r.name, "sm"), nameTag(r.name, false))
      : h("div", { class: "b-what" }, cover(r.s.image), h("div", { class: "track-text" },
        h("div", { class: "t-title", text: r.name }), h("div", { class: "t-artist" }, ...nameTags(knownSingers(r.s), false)))));
    $board.replaceChildren(
      h("h2", { text: "Scoreboard" }),
      ...(!rows.length ? [h("p", { class: "muted small board-empty", text: "No scores yet. Tap Score on a song that's been sung." })] : [
        h("div", { class: "bests" },
          bestTile("Best performer", singers, (r) => avatar(r.name, "lg"), (r) => `average of ${plural(r.songs, "song")}`),
          bestTile("Best performance", performances, (r) => cover(r.s.image), (r) => joinNames(knownSingers(r.s)))),
        h("div", { class: "seg", role: "group", "aria-label": "Rank by" }, [["singers", "Performers"], ["songs", "Performances"]].map(([v, label]) =>
          h("button", { class: `seg-btn ${boardTab === v ? "on" : ""}`, type: "button", "aria-pressed": String(boardTab === v),
            onclick: () => { boardTab = v; openRow = null; renderBoard(); } }, label))),
        h("table", { class: "board" },
          h("thead", {}, h("tr", {}, h("th", { scope: "col", "aria-label": "Place" }), h("th", { scope: "col", text: singersTab ? "Singer" : "Song" }),
            h("th", { scope: "col", class: "b-n", text: singersTab ? "Songs" : "Scores" }), h("th", { scope: "col", class: "b-n", text: "Score" }))),
          h("tbody", {}, rows.flatMap((r) => {
            const open = openRow === r.id;
            return [
              h("tr", { class: `b-row ${open ? "open" : ""}`, onclick: () => { openRow = open ? null : r.id; renderBoard(); } },
                h("td", { class: "b-place", text: String(r.place) }), h("td", {}, what(r)),
                h("td", { class: "b-n muted", text: String(singersTab ? r.songs : r.count) }),
                h("td", { class: "b-n" }, h("button", { class: "b-score", type: "button", "aria-expanded": String(open),
                  "aria-label": `${r.name}: ${showScore(r.avg)} out of 5. Show the spread of scores` }, ...meter(r)))),
              open ? h("tr", { class: "b-spread" }, h("td", { colspan: "4" }, equaliser(r.spread, 10, true))) : null,
            ];
          }).filter(Boolean))),
      ]));
  }

  // Under a sung song, on either tab: the button to score it, or its score, and who sang it.
  let scoringId = null; // the song whose faces are open in the list
  function scorePill(s) {
    if (!knownSingers(s).length) return h("button", { class: "score-pill", type: "button", onclick: () => openSong(s.id, { editing: true }) }, "Who sang it?");
    const got = scoreOf(s);
    if (canScore(s) && myScore(s) == null) {
      return h("button", { class: "score-pill", type: "button", "aria-label": `Score ${s.title}`, "aria-expanded": String(scoringId === s.id),
        onclick: () => { scoringId = scoringId === s.id ? null : s.id; renderList(); } }, "Score");
    }
    return got.avg == null ? null : h("button", { class: "score-pill done", type: "button", onclick: () => openSong(s.id),
      "aria-label": `${s.title} scored ${showScore(got.avg)}. See more` }, ...meter(got));
  }
  const inlineScore = (s) => (scoringId === s.id && canScore(s) && myScore(s) == null ? scoreButtons(s, (n) => {
    scoringId = null;
    toast(`${RATINGS[n - 1][1]}! ${RATINGS[n - 1][0]}`);
    saveScore(s, n);
  }) : null);
  function sungLine(s) {
    const singers = knownSingers(s);
    return h("div", { class: "sung-line" }, scorePill(s),
      !singers.length ? null : h("button", { class: "sung-by", type: "button", title: "Change who sang it", "aria-label": `Sung by ${joinNames(singers)}. Change who sang ${s.title}`,
        onclick: () => openSong(s.id, { editing: true }) }, h("span", {}, "Sung by ", ...nameTags(singers, false)), h("span", { class: "pencil", "aria-hidden": "true" }, "✎")));
  }

  async function restoreSong(song) {
    const { error } = await db.rpc("set_song_deleted", { p_song_id: song.id, p_deleted: false });
    if (error) return toast("Couldn't bring that back.");
    toast(`${song.title} is back on the list 🎤`);
    await refresh();
    syncApple();
  }

  // Gone for good: only from Deleted, same people who can delete.
  async function purgeSong(song) {
    if (!confirmRemove(song, "remove it for good")) return;
    const { error } = await db.rpc("purge_song", {
      p_song_id: song.id, p_by: myName() || null, p_host_key: hostKey ?? null,
    });
    if (error) return toast("Couldn't remove that.");
    toast(`${song.title} is gone for good.`);
    await refresh();
  }

  // Two taps to delete, no pop-up dialog.
  let armed = null;
  function confirmRemove(song, what = "delete") {
    if (armed === song.id) { armed = null; return true; }
    armed = song.id;
    renderList();
    toast(`Tap ✕ again to ${what}`);
    setTimeout(() => { if (armed === song.id) { armed = null; renderList(); } }, 3000);
    return false;
  }

  // --- Next up: whose turn it is, big enough to read across a room ---
  // Goes by singer, in fair order (turnsFor in nextup.js). Each singer brings their song: their next
  // one on the playlist, one from a spin, or one the host picks. The songs of the turns go to the front of
  // Taking turns. The Apple Music playlist's own order has to be set by hand in the Music app.
  const NEXT_COUNT = 3;
  let appleOrder = null; // { playlist, tracks, removed } from the last check
  let nextSeen = null;
  const nextTurns = () => {
    // Songs taken out of the playlist in the Music app aren't offered as someone's next.
    const gone = new Set(followsApple() ? appleOrder.removed : []);
    return turnsFor({ songs, people: guests(), plan: planOf(party), singersOf, skip: (s) => gone.has(catId(s)) });
  };
  const followsApple = () => !!appleOrder?.tracks.length && appleOrder.playlist === party.apple_playlist_id;
  const songOrder = () => turnOrder(songs, nextTurns().map((t) => t.song?.id));

  // --- the host's controls. Everything edits the one plan ---
  let savingNext = 0;
  // singers: { song id: names } to change along with it.
  async function savePlan(plan, singers = {}) {
    // Drop what no longer counts, so the plan stays small.
    const before = planOf(party);
    plan.order = plan.order.filter((o) => guestIds.has(o.p) && lastOf(o.p) === o.last);
    plan.songs = Object.fromEntries(Object.entries(plan.songs).filter(([, x]) => songs.some((s) => s.id === x.s && !s.played_at)));
    party.next_plan = plan;
    for (const s of songs) if (singers[s.id]) s.singers = singers[s.id];
    songsSeen = null; // drawn ahead of the database, so redraw on the next load
    savingNext++;
    renderList();
    const { error } = await db.rpc("set_next_plan", { p_party: partyId, p_host_key: hostKey, p_plan: plan, p_singers: singers });
    savingNext--;
    if (error) {
      party.next_plan = before;
      toast("Couldn't save that. Try again.");
      await refresh();
      return false;
    }
    channel.send({ type: "broadcast", event: "next", payload: {} });
    await refresh(); // in case a load from before the change landed in the meantime
    checkNext();
    return true;
  }
  const lastOf = (id) => { const p = guests().find((x) => x.id === id); return p ? lastSang(songs, p.name, singersOf) : null; };
  const copyPlan = () => JSON.parse(JSON.stringify(planOf(party)));
  // Keep only as much of the new order as it takes: down to the last singer who was moved, now or before.
  function frontOrder(turns, last) {
    const old = planOf(party).order.filter((o) => lastOf(o.p) === o.last).map((o) => o.p);
    turns.forEach((t, i) => { if (old.includes(t.p.id)) last = Math.max(last, i); });
    return turns.slice(0, last + 1).map((t) => ({ p: t.p.id, last: lastOf(t.p.id) }));
  }
  function moveSinger(id, to) {
    const turns = nextTurns();
    const i = turns.findIndex((t) => t.p.id === id);
    if (i < 0 || to < 0 || to >= turns.length) return;
    turns.splice(to, 0, ...turns.splice(i, 1));
    savePlan({ ...copyPlan(), order: frontOrder(turns, Math.max(i, to)) });
  }
  function sitOut(p, out) {
    const plan = copyPlan();
    plan.out = plan.out.filter((x) => x !== p.id);
    if (out) plan.out.push(p.id);
    savePlan(plan);
    toast(out ? `${p.name} is sitting out` : `${p.name} is back in`);
  }
  // Set what someone sings. song = null goes back to their next one on the playlist.
  // names: who sings it, if that's to change. A song borrowed from someone goes back if it isn't used,
  // and one put back on the list to be sung again (again) comes off.
  async function setSong(p, song, how, { names = null, first = false, again = false } = {}) {
    const plan = copyPlan(), singers = {};
    const old = plan.songs[p.id];
    if (old?.was && old.s !== song?.id && songs.some((s) => s.id === old.s && !s.played_at)) singers[old.s] = old.was;
    delete plan.songs[p.id];
    const spare = old?.again && old.s !== song?.id
      && songs.find((s) => s.id === old.s && !s.played_at && singersOf(s).some((n) => sameName(n, p.name)));
    if (spare) {
      delete singers[spare.id];
      const { error } = await db.rpc("set_song_deleted", { p_song_id: spare.id, p_deleted: true, p_by: myName() || null, p_host_key: hostKey });
      if (error) return toast("Couldn't save that. Try again.");
      songs = songs.filter((s) => s !== spare);
    }
    if (song) {
      const already = singersOf(song).some((n) => sameName(n, p.name));
      const change = names ?? (already ? null : [p.name]);
      plan.songs[p.id] = { s: song.id, how };
      if (again || (old?.again && old.s === song.id)) plan.songs[p.id].again = true;
      if (old?.was && old.s === song.id) plan.songs[p.id].was = old.was;
      else if (change) plan.songs[p.id].was = song.singers ?? [];
      if (change) singers[song.id] = change;
    }
    if (first) {
      const turns = nextTurns();
      const i = turns.findIndex((t) => t.p.id === p.id);
      plan.order = frontOrder([i < 0 ? { p } : turns[i], ...turns.filter((_, j) => j !== i)], 0);
    }
    return savePlan(plan, singers);
  }
  const spin = (opts) => showRoulette({ songs: songs.filter((s) => !s.played_at), singersOf, h, cover, toast, colorOf, avatarOf, ...opts });
  const randomSong = (p) => spin({ people: [p.name], singer: p.name, pickLabel: "Sing this one", onPick: (song) => setSong(p, song, "random") });
  function spinSinger() {
    const people = nextTurns().flatMap((t) => t.with);
    spin({ people: [...new Set(people.map((p) => p.name))].sort((a, b) => a.localeCompare(b)), pickLabel: "Sing this next",
      onPick: (song, name) => setSong(personByName(name), song, "random", { first: true }) });
  }
  // Pick any song for someone: one still to sing, one that's been sung, or one from Apple Music.
  function pickSong(p) {
    let found = [], findSeq = 0, saving = false;
    const close = () => { $overlay.remove(); document.removeEventListener("keydown", onKey); };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    const $find = h("input", { class: "field", type: "search", placeholder: "Song or artist", autocomplete: "off", "aria-label": "Find a song" });
    const $with = h("select", { class: "field field-sm", "aria-label": "Duet with" }, h("option", { value: "", text: "No duet partner" }),
      everyone().filter((n) => !sameName(n, p.name)).map((n) => h("option", { value: n, text: `Duet with ${n}` })));
    const $rows = h("div", { class: "pick-rows" });
    const $overlay = h("div", { class: "overlay", onclick: (e) => { if (e.target === e.currentTarget) close(); } },
      h("div", { class: "card profile song-sheet", role: "dialog", "aria-modal": "true", "aria-label": `Pick a song for ${p.name}` },
        h("div", { class: "row r-top" }, h("p", { class: "eyebrow", text: `Pick a song for ${p.name}` }),
          h("button", { class: "r-close", type: "button", "aria-label": "Close", onclick: close }, "✕")),
        $find, $with, $rows));
    const pickRow = (t, who, onclick) => h("button", { class: "pick-row", type: "button", onclick }, cover(t.image),
      h("span", { class: "track-text" }, h("span", { class: "t-title", text: t.title }), h("span", { class: "t-artist" }, t.artist, " · ", ...who)));
    async function choose(t, song) {
      if (saving) return;
      saving = true;
      $rows.classList.add("saving");
      const again = !!song?.played_at;
      if (again) {
        // A copy of its own, so the first singer and their score stay as they are.
        const { data: id, error } = await db.rpc("sing_again", { p_party: partyId, p_host_key: hostKey, p_song_id: song.id, p_name: p.name });
        await refresh();
        song = songs.find((s) => s.id === id);
        if (!song || error) {
          saving = false; $rows.classList.remove("saving");
          return toast("Couldn't add that song. Try again.");
        }
      } else if (!song) {
        const binned = deleted.find((s) => s.track_id === t.id);
        const { error } = binned ? await db.rpc("set_song_deleted", { p_song_id: binned.id, p_deleted: false })
          : { error: await insertSong(partyId, t, p.name) };
        await refresh();
        song = onList(t.id);
        if (!song || (error && error.code !== "23505")) {
          saving = false; $rows.classList.remove("saving");
          return toast("Couldn't add that song. Try again.");
        }
        syncApple();
      }
      close();
      setSong(p, song, "pick", { names: $with.value ? [p.name, $with.value] : null, again });
    }
    function drawRows() {
      const q = norm($find.value);
      const mineFirst = (s) => (singersOf(s).some((n) => sameName(n, p.name)) ? 0 : 1);
      const fits = (s) => norm(`${s.title}${s.artist}${singersOf(s).join("")}`).includes(q);
      const singerTags = (s) => nameTags(knownSingers(s).length ? knownSingers(s) : [ANYONE], false);
      const mine = songs.filter((s) => !s.played_at && fits(s))
        .sort((a, b) => mineFirst(a) - mineFirst(b));
      // Latest first, each song once, and not if it's already waiting to be sung again.
      const sung = songs.filter((s) => s.played_at && fits(s) && onList(s.track_id).played_at)
        .sort((a, b) => b.played_at.localeCompare(a.played_at))
        .filter((s, i, all) => all.findIndex((x) => x.track_id === s.track_id) === i);
      const more = found.filter((t) => ![...mine, ...sung].some((s) => s.track_id === t.id));
      $rows.replaceChildren(
        ...mine.map((s) => pickRow(s, singerTags(s), () => choose(s, s))),
        ...(!mine.length && sung.length && !q ? [h("p", { class: "muted", text: "No songs left to sing." })] : []),
        ...(sung.length ? [h("p", { class: "pick-label muted", text: "Already sung" })] : []),
        ...sung.map((s) => pickRow(s, ["sung by ", ...singerTags(s)], () => choose(s, s))),
        ...(more.length ? [h("p", { class: "pick-label muted", text: "From Apple Music" })] : []),
        ...more.map((t) => {
          const on = onList(t.id);
          return on ? pickRow(t, [on.played_at ? "already sung" : "on the playlist"], () => choose(on, on))
            : pickRow(t, ["not on the playlist yet"], () => choose(t, null));
        }),
        ...(!mine.length && !sung.length && !more.length ? [h("p", { class: "muted", text: q ? "Nothing found yet." : "No songs left to sing. Search for one." })] : []));
    }
    const search = debounce(async () => {
      const q = $find.value.trim(), mine = ++findSeq;
      let got = [];
      if (q.length > 1) try { got = await searchApple(q, party.kids); } catch { /* the list itself still works */ }
      if (mine === findSeq) { found = got; drawRows(); }
    }, 350);
    $find.addEventListener("input", () => { drawRows(); search(); });
    drawRows();
    document.body.append($overlay);
  }

  function renderNext() {
    const turns = nextTurns();
    const out = isHost ? guests().filter((p) => planOf(party).out.includes(p.id)) : [];
    const askStart = isHost && !!party.apple_playlist_id && !tracking();
    const look = (p) => [p.id, p.name, p.color, p.avatar];
    // The songs each singer could have instead, straight from the menu.
    const theirs = (t) => songs.filter((s) => !s.played_at && s !== t.song && singersOf(s).some((n) => sameName(n, t.p.name)));
    // Redraw only on a change, so the screen never flickers and open menus stay open.
    const seen = JSON.stringify([askStart, apple.busy, party.apple_playlist_id, out.map(look),
      turns.map((t) => [look(t.p), t.how, t.with.map(look), t.song && [t.song.id, t.song.title, t.song.artist, t.song.image, knownSingers(t.song)], theirs(t).map((s) => [s.id, s.title])])]);
    if (seen === nextSeen) return;
    nextSeen = seen;
    const singers = (t) => (t.song ? knownSingers(t.song) : [t.p.name]);
    const card = (t, i) => h("li", { class: "next-song", style: `--pc:${t.p.color}` },
      cover(t.song?.image),
      h("div", { class: "next-text" },
        h("div", { class: "next-when", text: ["Next", "Then", "After that"][i] }),
        h("div", { class: "next-who" }, ...nameTags(singers(t))),
        h("div", { class: `next-title ${t.song ? "" : "none"}`, text: t.song?.title ?? "No song yet" })));

    // The host's menus: choose who takes this turn, or what they sing.
    const menu = (label, cls, options, act) => h("select", { class: `turn-menu ${cls}`, "aria-label": label,
      onchange: (e) => { const v = e.target.value; e.target.value = ""; act(v); } }, options);
    const who = (t, i) => menu(`Turn ${i + 1}: ${joinNames(singers(t))}. Change singer`, "turn-who", [
      h("option", { value: "", selected: true, text: joinNames(singers(t)) }),
      h("optgroup", { label: "Sing here instead" }, turns.filter((x) => x !== t).map((x) => h("option", { value: String(x.p.id), text: joinNames(singers(x)) }))),
      h("option", { value: "out", text: `Sit ${t.p.name} out` }),
    ], (v) => (v === "out" ? sitOut(t.p, true) : moveSinger(Number(v), i)));
    const what = (t) => menu(`${t.p.name}'s song: ${t.song?.title ?? "none yet"}. Change song`, `turn-song ${t.song ? "" : "none"}`, [
      h("option", { value: "", selected: true, text: t.song?.title ?? "Add a song" }),
      t.how !== "next" ? h("option", { value: "next", text: "Their next on the playlist" }) : null,
      h("option", { value: "random", text: "🎰 Spin for a song…" }),
      h("option", { value: "pick", text: "Pick any song…" }),
      theirs(t).length ? h("optgroup", { label: `${t.p.name}'s other songs` }, theirs(t).map((s) => h("option", { value: String(s.id), text: s.title }))) : null,
    ], (v) => {
      if (v === "next") setSong(t.p, null);
      else if (v === "random") randomSong(t.p);
      else if (v === "pick") pickSong(t.p);
      else setSong(t.p, songs.find((s) => s.id === Number(v)), "pick");
    });
    const arrow = (t, to, label, text) => h("button", { class: "move-btn", type: "button", disabled: to < 0 || to >= turns.length,
      "aria-label": `Move ${t.p.name} ${label}`, title: `Move ${label}`, onclick: () => moveSinger(t.p.id, to) }, text);
    const row = (t, i) => h("tr", { style: `--pc:${t.p.color}` },
      h("td", { class: "turn-n", text: String(i + 1) }),
      h("td", { class: "turn-p" }, h("div", { class: "turn-cell" }, avatar(t.p, "sm"), isHost ? who(t, i) : h("span", {}, ...nameTags(singers(t), false)))),
      h("td", { class: "turn-s" }, isHost ? what(t) : h("span", { class: t.song ? "" : "muted", text: t.song?.title ?? "No song yet" })),
      isHost ? h("td", { class: "turn-m" }, h("div", { class: "turn-cell" }, arrow(t, i - 1, "up", "▲"), arrow(t, i + 1, "down", "▼"))) : null);
    const link = applePlaylistLink(party);
    $nextPage.replaceChildren(...[
      turns.length ? h("ol", { class: "next-list" }, turns.slice(0, NEXT_COUNT).map(card))
        : h("p", { class: "next-empty", text: out.length ? "Everyone's sitting out." : "Nobody's joined this party yet." }),
      turns.length ? h("section", { class: "card turns-card" },
        h("div", { class: "row wrap list-head" }, h("h2", { text: "Singing order" }),
          isHost ? h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: spinSinger }, "Spin for who's next") : null),
        h("table", { class: "turns" },
          h("thead", {}, h("tr", {}, h("th", { scope: "col", "aria-label": "Turn" }), h("th", { scope: "col", text: "Singer" }), h("th", { scope: "col", text: "Song" }),
            isHost ? h("th", { scope: "col", "aria-label": "Move" }) : null)),
          h("tbody", {}, turns.map(row)))) : null,
      out.length ? h("section", { class: "sitting" }, h("span", { class: "muted", text: "Sitting out:" }),
        out.map((p) => h("button", { class: "person-chip", type: "button", style: `--pc:${p.color}`, "aria-label": `Bring ${p.name} back`, onclick: () => sitOut(p, false) },
          avatar(p, "sm"), p.name, h("span", { class: "muted", text: "Bring back" })))) : null,
      askStart ? h("p", { class: "next-note" }, "Tap Start the night and turns move along by themselves. ",
        h("button", { class: "btn btn-ghost btn-sm", type: "button", disabled: apple.busy, onclick: () => setNight(true) }, "Start the night")) : null,
      isHost && link ? h("p", { class: "next-note" }, "Apple Music doesn't follow this order. Set it by hand in ",
        h("a", { class: "linkish", href: link, target: "_blank", rel: "noopener" }, "your playlist"), ".") : null].filter(Boolean));
  }
  // While Next up is showing: keep the order fresh and the screen awake.
  let wakeLock = null;
  let checkingNext = false;
  async function checkNext() {
    if (tab !== "next") {
      wakeLock?.release().catch(() => {}); wakeLock = null;
      return;
    }
    if (document.hidden || checkingNext) return;
    checkingNext = true;
    try {
      if (tab === "next" && (!wakeLock || wakeLock.released)) {
        wakeLock = await navigator.wakeLock?.request("screen").catch(() => null) ?? null;
      }
      if (party.apple_playlist_id) {
        const { data: r } = await db.functions.invoke("apple-order", { body: { party: partyId } });
        if (r?.connected && r.playlist) appleOrder = r;
      }
    } catch { /* keep the last answer we had */ } finally { checkingNext = false; }
    if (seq !== routeSeq) return;
    if (tab !== "next") { wakeLock?.release().catch(() => {}); wakeLock = null; }
    renderNext();
  }

  let songRow = null; // set by renderList, which draws every row the same way
  function renderPlayed() {
    const played = songs.filter((s) => s.played_at).sort((a, b) => b.played_at.localeCompare(a.played_at));
    $played.hidden = !played.length && !tracking();
    if ($played.hidden || !songRow) return;
    const shown = allPlayed ? played : played.slice(0, PLAYED_SHORT);
    $played.replaceChildren(
      h("div", { class: "row wrap played-head" },
        h("h3", {}, "Played", played.length ? h("span", { class: "muted", text: ` ${plural(played.length, "song")}` }) : null),
        tracking() ? h("button", { class: "btn btn-ghost btn-sm", type: "button", disabled: checkingPlayed, onclick: getPlayed },
          checkingPlayed ? "Checking…" : "Get latest played") : null),
      played.length ? h("ol", { class: "songs" }, shown.map(songRow))
        : h("p", { class: "muted small", text: "Nothing yet. Songs show up here once they've played." }),
      ...(played.length > PLAYED_SHORT ? [h("button", { class: "btn btn-ghost btn-sm played-more", type: "button", "aria-expanded": String(allPlayed),
        onclick: () => { allPlayed = !allPlayed; renderPlayed(); } }, allPlayed ? "Show fewer" : `Show all ${played.length}`)] : []));
  }

  function renderList() {
    $count.textContent = songs.length === 1 ? "1 song" : `${songs.length} songs`;
    for (const b of viewBtns) b.classList.toggle("on", b.dataset.v === view);
    const turns = songOrder();

    const upNext = turns.filter((s) => !s.played_at);
    const toSing = songs.filter((s) => !s.played_at);
    songRow = (s) => {
      const num = s.played_at ? "✓" : String((view === "turns" ? upNext : toSing).indexOf(s) + 1);
      return h("li", { class: `song ${s.played_at ? "sung" : ""}` },
        h("span", { class: "num", text: num }),
        playCover(s),
        h("div", { class: "track-text" },
          appleUrlOf(s)
            ? h("a", { class: "t-title t-link", href: appleUrlOf(s), target: "_blank", rel: "noopener", title: "Open in Apple Music", text: s.title })
            : h("div", { class: "t-title", text: s.title }),
          // Once we know who sang it, that's the name to show.
          h("div", { class: "t-artist" }, s.artist, " · ",
            ...(s.played_at && knownSingers(s).length ? nameTags(knownSingers(s), false) : [nameTag(s.requested_by, false)])),
          s.played_at ? h("div", { class: "sung-line" }, scorePill(s),
            s.requested_by === APPLE_ADDED ? h("button", { class: "score-pill", type: "button", "aria-label": `Add ${s.title} to the playlist`,
              onclick: (e) => playlistFromPlayed(s, e.currentTarget) }, "+ Playlist") : null) : s.requested_by === APPLE_ADDED ? adderPicker(s) : null),
        h("button", {
          class: `sung-btn ${s.played_at ? "on" : ""}`, type: "button",
          "aria-label": s.played_at ? `Mark ${s.title} as not sung` : `Mark ${s.title} as sung`,
          "aria-pressed": String(!!s.played_at), title: s.played_at ? "Sung. Tap to undo" : "Mark as sung",
          onclick: () => setSung(s, !s.played_at),
        }, "✓"),
        canDelete(s) ? h("button", {
          class: `remove ${armed === s.id ? "armed" : ""}`, "aria-label": `Delete ${s.title}`,
          title: "Delete", onclick: () => removeSong(s),
        }, "✕") : null,
        inlineScore(s));
    };

    const deletedRow = (s) => h("li", { class: "song deleted" },
      cover(s.image),
      h("div", { class: "track-text" },
        h("div", { class: "t-title", text: s.title }),
        h("div", { class: "t-artist", text: s.artist }),
        h("div", { class: "by" }, nameTag(s.requested_by, false),
          s.deleted_by ? h("span", { class: "added-by" }, " · deleted by ", nameTag(s.deleted_by, false)) : null)),
      h("button", { class: "btn btn-ghost btn-sm", type: "button", onclick: () => restoreSong(s) }, "Restore"),
      canDelete(s) ? h("button", {
        class: `remove ${armed === s.id ? "armed" : ""}`, type: "button", "aria-label": `Remove ${s.title} for good`,
        title: "Remove for good", onclick: () => purgeSong(s),
      }, "✕") : null);

    // Group songs by person. A duet shows up under each singer.
    const grouped = (namesFor) => {
      const groups = new Map();
      for (const s of toSing) {
        for (const n of namesFor(s)) {
          const key = n.trim().toLowerCase();
          if (!groups.has(key)) groups.set(key, { name: n.trim(), songs: [] });
          groups.get(key).songs.push(s);
        }
      }
      return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name)).flatMap((g) => [
        h("li", { class: "group-head" }, h("span", { class: "gh-name" }, avatar(g.name, "sm"), nameTag(g.name, false)),
          h("span", { class: "muted", text: g.songs.length === 1 ? "1 song" : `${g.songs.length} songs` })),
        ...g.songs.map(songRow),
      ]);
    };

    $list.replaceChildren(...(!songs.length ? [h("li", { class: "empty muted", text: "No songs yet. Be the first!" })]
      : !toSing.length ? [h("li", { class: "empty muted", text: "Every song's been sung. Add another!" })]
      : view === "submitter" ? grouped((s) => [s.requested_by])
      : view === "turns" ? upNext.map(songRow)
      : toSing.map(songRow)));
    renderPlayed();

    $deleted.hidden = !deleted.length;
    $deleted.open = deletedOpen;
    $deletedSummary.textContent = `Deleted (${deleted.length})`;
    $deletedList.replaceChildren(...deleted.map(deletedRow));
    $reuse.hidden = !(isHost || isOwner()) || !songs.length;

    // Album art montage of up to 4 covers: 1 fills it, 2 side by side, 3 = one big + two stacked, 4 = a 2×2 grid.
    // Songs from the same album share a cover, so it's only shown once.
    // Each cover gets a random rank the first time it's seen, so the pick changes on every reload
    // but stays put while the page is open (no shuffling on each live update).
    for (const u of songs.map((s) => s.image)) if (u && !coverRank.has(u)) coverRank.set(u, Math.random());
    const shown = [...new Set(songs.map((s) => s.image).filter(Boolean))]
      .sort((a, b) => coverRank.get(a) - coverRank.get(b)).slice(0, 4);
    $collage.replaceWith($collage = montage(shown));

    if (party.spotify_playlist_id) {
      $openSpotify.href = `https://open.spotify.com/playlist/${party.spotify_playlist_id}`;
      $openSpotify.hidden = false;
    }
    if ($syncBtn && !$syncBtn.disabled) {
      $syncBtn.textContent = party.spotify_playlist_id ? "Update Spotify playlist" : "Create Spotify playlist";
    }
    renderResults();
    renderTabs();
    renderNext();
    renderRate();
    renderBoard();
    redrawSheet?.();
  }

  // Several updates often land together (your own add, its live update, the guest list).
  // Load once at a time, plus once more if something changed meanwhile, so an old answer
  // can never replace a newer one.
  let loading = null;
  let nextLoad = null;
  function refresh() {
    if (!loading) return (loading = load().finally(() => (loading = null)));
    return (nextLoad ??= loading.catch(() => {}).then(() => { nextLoad = null; return refresh(); }));
  }
  // What was last drawn, so an update that changes nothing leaves the page (and open menus) alone.
  let songsSeen = null;
  let guestsSeen = null;
  async function load() {
    const [{ data, error }, { data: g }, { data: pa }, { data: sc }] = await Promise.all([
      db.from("songs").select("*").eq("party_id", partyId).order("created_at").order("id"),
      db.from("party_guests").select("person_id").eq("party_id", partyId),
      db.from("parties").select("apple_playlist_id, apple_playlist_url, apple_tracking_until, next_plan").eq("id", partyId).maybeSingle(),
      db.from("scores").select("song_id, person_id, score").eq("party_id", partyId).order("song_id").order("person_id"),
    ]);
    if (pa && pa.apple_tracking_until !== party.apple_tracking_until) { party.apple_tracking_until = pa.apple_tracking_until; renderPlayed(); renderNext(); }
    if (pa && pa.apple_playlist_id !== party.apple_playlist_id) { Object.assign(party, pa); apple.info = undefined; renderApple(); appleInfo(); }
    else if (isHost) renderApple();
    if (g) {
      guestIds = new Set(g.map((x) => x.person_id));
      const seen = [...guestIds].sort((a, b) => a - b).join();
      if (seen !== guestsSeen) { guestsSeen = seen; renderGuests(); renderJoin(); renderAddAs(); }
    }
    if (pa && !savingNext) party.next_plan = pa.next_plan;
    const seen = error ? songsSeen : JSON.stringify([data, sc, party.next_plan, [...guestIds]]);
    if (seen !== songsSeen) {
      songsSeen = seen;
      if (sc) scores = sc;
      songs = data.filter((s) => !s.deleted_at);
      // Not songs that are on the list anyway, such as a repeat the host changed their mind about.
      deleted = data.filter((s) => s.deleted_at && !onList(s.track_id)).sort((a, b) => b.deleted_at.localeCompare(a.deleted_at));
      renderList();
    }
  }

  async function onSync() {
    if (!CONFIG.SPOTIFY_CLIENT_ID) return toast("Add the Spotify Client ID to config.js first");
    if (!songs.length) return toast("Add some songs first");
    if (!spotifyToken()) return spotifyLogin();
    $syncBtn.disabled = true;
    $syncBtn.textContent = "Working…";
    try {
      await refresh();
      const { id, missing } = await syncPlaylist(party, songOrder(), hostKey);
      toast(missing ? `Spotify playlist updated. ${missing === 1 ? "1 song isn't" : `${missing} songs aren't`} on Spotify.` : "Spotify playlist is up to date ✓");
      $openSpotify.href = `https://open.spotify.com/playlist/${id}`;
      $openSpotify.hidden = false;
    } catch (e) {
      if (e.status === 401) { sessionStorage.removeItem("spotifyToken"); return spotifyLogin(); }
      toast(e.status === 403 ? "Spotify refused. Is your account added in the Spotify app's User Management?" : "Couldn't update Spotify. Try again.");
    } finally {
      $syncBtn.disabled = false;
      renderList();
    }
  }

  onPeopleChange = () => { renderGuests(); renderJoin(); renderAddAs(); renderList(); refresh(); };
  await refresh();
  if (seq !== routeSeq) return;

  // Apple Music: hosts see the connect/sync panel. Whoever has the page open keeps the
  // playlist in step (the server runs at most one sync per party every 15 seconds).
  renderApple();
  if (isHost) appleStatus();
  syncApple();
  const appleTimer = setInterval(() => { if (!document.hidden) syncApple(); }, 30000);
  checkNext();
  const nextTimer = setInterval(checkNext, 15000);

  // Live updates from everyone else.
  const channel = db.channel(`party-${partyId}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "party_guests" }, (p) => {
      // Other parties' guest lists arrive here too: ignore them.
      if ((p.new?.party_id ?? p.old?.party_id ?? partyId) === partyId) refresh();
    })
    .on("broadcast", { event: "next" }, refresh) // the host changed what's next
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "songs", filter: `party_id=eq.${partyId}` }, refresh)
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "songs", filter: `party_id=eq.${partyId}` }, refresh)
    .on("postgres_changes", { event: "DELETE", schema: "public", table: "songs" }, (p) => {
      if ([...songs, ...deleted].some((s) => s.id === p.old?.id)) refresh();
    })
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "scores", filter: `party_id=eq.${partyId}` }, refresh)
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "scores", filter: `party_id=eq.${partyId}` }, refresh)
    .on("postgres_changes", { event: "DELETE", schema: "public", table: "scores" }, (p) => {
      if (songs.some((s) => s.id === p.old?.song_id)) refresh();
    })
    // Joined, or rejoined after the connection dropped: catch up on anything missed.
    .subscribe((status) => { if (status === "SUBSCRIBED") refresh(); });
  // Catch up when a phone wakes back up.
  const onVisible = () => { if (!document.hidden) { refresh(); checkNext(); } };
  document.addEventListener("visibilitychange", onVisible);
  leaveView = () => { clearTimeout(thanks?.timer); redrawSheet = null; db.removeChannel(channel); document.removeEventListener("visibilitychange", onVisible); clearInterval(appleTimer); clearInterval(nextTimer); wakeLock?.release().catch(() => {}); };

  // Back from Spotify login: carry on creating the playlist.
  if (isHost && sessionStorage.getItem("spotifyResume")) {
    sessionStorage.removeItem("spotifyResume");
    onSync();
  }
}

// ---------- version stamp (filled in by GitHub Pages on each deploy) ----------

// The version is "1.N", where N counts the changes (commits) in the build this page is running.
// GitHub Pages stamps the commit into index.html; GitHub's API turns it into a count.
const build = document.querySelector('meta[name="build"]');
const myRev = build?.content && !build.content.includes("{") ? build.content : null;

async function showVersion() {
  if (!myRev) return; // leave "dev build"
  let n = store.get(`build:${myRev}`);
  if (!n) {
    try {
      const res = await fetch(`https://api.github.com/repos/jb-site/karaoke/commits?sha=${myRev}&per_page=1`);
      const last = /[?&]page=(\d+)>; rel="last"/.exec(res.headers.get("Link") ?? "");
      n = res.ok ? (last ? Number(last[1]) : 1) : null;
      if (n) store.set(`build:${myRev}`, n);
    } catch { /* show the build code instead */ }
  }
  const when = new Date(build.dataset.built).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const $v = document.getElementById("version");
  $v.textContent = `Version ${n ? `1.${n}` : myRev.slice(0, 7)} · went live ${when}`;
  $v.title = `Build ${myRev}`;
}

// Browsers keep old copies of a page for a while. If a newer build is live, fetch it and reload,
// but never while someone is typing or has a panel open. One automatic try per build, so a slow
// deploy can't cause a loop; after that the footer offers a button.
const busy = () => !!document.querySelector(".overlay")
  || [...document.querySelectorAll("input:not([type=checkbox])")].some((i) => i.value || i === document.activeElement);
async function getNewVersion() {
  await fetch(location.pathname + location.search, { cache: "reload" });
  location.reload();
}
async function checkVersion() {
  const q = new URLSearchParams(location.search);
  if (!myRev || q.has("code") || q.has("error")) return; // in the middle of a Spotify login
  try {
    const { rev } = await (await fetch("version.json", { cache: "no-store" })).json();
    if (!rev || rev === myRev) return;
    if (!busy() && sessionStorage.getItem("updatedTo") !== rev) {
      sessionStorage.setItem("updatedTo", rev);
      return await getNewVersion();
    }
    const $v = document.getElementById("version");
    if (!document.getElementById("update")) {
      $v.after(" · ", h("button", { id: "update", class: "linkish foot-link", type: "button", onclick: () => getNewVersion().catch(() => location.reload()) }, "Get the new version"));
    }
  } catch { /* offline: try again next time */ }
}
showVersion();
checkVersion();
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkVersion(); });

// ---------- router ----------

async function main() {
  const params = new URLSearchParams(location.search);
  if (params.get("error")) {
    const pkce = store.get("pkce");
    store.del("pkce");
    toast("Spotify login was cancelled");
    if (pkce?.returnTo) { location.replace(pkce.returnTo); return; }
  }
  if (params.get("code")) {
    try { await finishSpotifyLogin(params.get("code")); } catch (e) { toast(e.message); history.replaceState(null, "", "./"); viewLanding(); }
    return;
  }
  await loadPeople();
  db.channel("people")
    .on("postgres_changes", { event: "*", schema: "public", table: "people" }, async () => { await loadPeople(); onPeopleChange(); })
    .subscribe();
  return route();
}

let routeSeq = 0; // goes up on every change of view, so a slow one can tell it's been left
async function route() {
  const seq = ++routeSeq;
  leaveView();
  leaveView = () => {};
  onPeopleChange = () => {};
  stopPreview();
  document.body.classList.remove("landing");
  const q = new URLSearchParams(location.search);
  const p = /^[a-f0-9]{8}$/.test(q.get("p") ?? "") ? q.get("p") : null;
  // A kids' party opens the kids' screens straight away, except for the owner.
  // ?view=kids or ?view=full picks one by hand; ?kids is the kids' front page.
  let kidsMode = q.has("kids");
  if (p) {
    const isKids = await isKidsParty(p);
    if (seq !== routeSeq) return;
    kidsMode = isKids && (q.get("view") === "kids" || (q.get("view") !== "full" && !isOwner()));
  }
  document.body.classList.toggle("kids", kidsMode);
  document.querySelector(".brand").href = kidsMode ? "./?kids" : "./";
  if (kidsMode) return !me ? kidsUI.who(p) : p ? kidsUI.party(p) : kidsUI.landing();
  // Signed out at the plain address: ask which side first. A party link already says.
  if (!me) return p || q.has("adults") ? viewWhoAreYou() : viewChoice();
  return p ? viewParty(p) : viewLanding();
}

// Whether a party is for kids never changes, so each device only asks once.
async function isKidsParty(id) {
  const known = store.get(`kids:${id}`);
  if (known != null) return known;
  const { data } = await db.from("parties").select("kids").eq("id", id).maybeSingle();
  if (data) store.set(`kids:${id}`, data.kids);
  return !!data?.kids;
}

const kidsUI = kidsViews({
  h, db, $app, store, toast, avatar, nameTag, playCover, cover, montage, randomCovers, turnOrder, singersOf, knownSingers, displayName, sameName, personByName,
  findIdea, byVibe, registerPerson, signIn, openProfile, route, isTestName, canSeeTests, visiblePeople, isAnyone, appleCall,
  searchSongs: searchApple,
  saveSong: async (partyId, track, name) => {
    const error = await insertSong(partyId, track, name);
    if (!error) await joinParty(partyId, name);
    return error;
  },
  joinParty, sideSwitch, setKid, whoList, songsPicker,
  isOwnerName: (n) => key(n) === key(OWNER),
  me: () => me,
  people: () => people,
  openRoulette: (songs, names) => showRoulette({ songs, people: names, singersOf, h, cover, toast, colorOf, avatarOf }),
  // Tells a slow view whether it's still the one on screen.
  stillHere: () => { const seq = routeSeq; return () => seq === routeSeq; },
  onLeave: (fn) => { leaveView = fn; },
  onPeopleChange: (fn) => { onPeopleChange = fn; },
});

async function joinParty(partyId, name) {
  const p = personByName(name) ?? await registerPerson(name).catch(() => null);
  if (p) await db.rpc("set_guest", { p_party: partyId, p_person: p.id, p_here: true });
}

main().catch(() => {
  $app.replaceChildren(h("section", { class: "card narrow" },
    h("h1", { text: "Something went wrong" }),
    h("p", { class: "muted", text: "Refresh the page to try again." })));
});
