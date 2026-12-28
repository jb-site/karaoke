// Kids' parties: hand-picked song ideas, and the simpler screens kids see.
// The songs here were chosen for their words, not just Apple's explicit label.

import { planOf, turnsFor } from "./nextup.js";
import { KIDS_RATINGS, ratingOf, showScore, scoring } from "./scores.js";

export const KIDS_VIBES = [
  ["pop", "Pop hits", "#ff4fd8", "🔥"],
  ["kpop", "K-pop", "#b26bff", "💜"],
  ["films", "Movie songs", "#00e5ff", "🍿"],
  ["show", "Showstoppers", "#ffd24a", "⚡"],
  ["party", "Dance floor", "#3dff9a", "💃"],
  ["silly", "Just for laughs", "#ff7a1a", "😂"],
  ["classic", "Throwbacks", "#7ad7ff", "📼"],
  ["xmas", "Christmas", "#ff3b3b", "🎄"],
];

export const KIDS_IDEAS = [
  // Movie songs
  ["Let It Go", "Idina Menzel", "films show"],
  ["Do You Want to Build a Snowman?", "Kristen Bell", "films"],
  ["For the First Time in Forever", "Kristen Bell", "films"],
  ["Into the Unknown", "Idina Menzel", "films show"],
  ["How Far I'll Go", "Auli'i Cravalho", "films show"],
  ["You're Welcome", "Dwayne Johnson", "films silly"],
  ["We Don't Talk About Bruno", "Carolina Gaitán", "films"],
  ["Surface Pressure", "Jessica Darrow", "films"],
  ["Golden", "HUNTR/X", "kpop films show"],
  ["Soda Pop", "Saja Boys", "kpop films"],
  ["Hakuna Matata", "Nathan Lane", "films silly"],
  ["Circle of Life", "Carmen Twillie", "films"],
  ["I Just Can't Wait to Be King", "Jason Weaver", "films"],
  ["Under the Sea", "Samuel E. Wright", "films party"],
  ["Part of Your World", "Jodi Benson", "films"],
  ["You've Got a Friend in Me", "Randy Newman", "films"],
  ["The Bare Necessities", "Phil Harris", "films"],
  ["Be Our Guest", "Jerry Orbach", "films"],
  ["I'll Make a Man Out of You", "Donny Osmond", "films"],
  ["Try Everything", "Shakira", "films pop"],
  ["Everything Is Awesome", "Tegan and Sara", "films silly party"],
  ["A Million Dreams", "Ziv Zaifman", "films show"],
  ["This Is Me", "Keala Settle", "films show"],
  ["Pure Imagination", "Gene Wilder", "films"],
  ["Supercalifragilisticexpialidocious", "Julie Andrews", "films silly"],
  ["Popular", "Ariana Grande", "films"],
  ["Defying Gravity", "Cynthia Erivo", "films show"],
  // Pop hits
  ["BIRDS OF A FEATHER", "Billie Eilish", "pop"],
  ["Ordinary", "Alex Warren", "pop"],
  ["As It Was", "Harry Styles", "pop"],
  ["Azizam", "Ed Sheeran", "pop party"],
  ["Dance The Night", "Dua Lipa", "pop party films"],
  ["22", "Taylor Swift", "pop party"],
  ["Believer", "Imagine Dragons", "pop"],
  ["Counting Stars", "OneRepublic", "pop"],
  ["Shake It Off", "Taylor Swift", "pop party"],
  ["Love Story", "Taylor Swift", "pop"],
  ["You Belong with Me", "Taylor Swift", "pop"],
  ["Firework", "Katy Perry", "pop show"],
  ["Roar", "Katy Perry", "pop show"],
  ["Happy", "Pharrell Williams", "pop party"],
  ["Can't Stop the Feeling!", "Justin Timberlake", "pop films party"],
  ["What Makes You Beautiful", "One Direction", "pop"],
  ["Flowers", "Miley Cyrus", "pop"],
  ["Party in the U.S.A.", "Miley Cyrus", "pop party"],
  ["Count on Me", "Bruno Mars", "pop"],
  ["Shotgun", "George Ezra", "pop"],
  ["Dance Monkey", "Tones and I", "pop"],
  ["Brave", "Sara Bareilles", "pop"],
  ["Hall of Fame", "The Script", "pop"],
  ["Fight Song", "Rachel Platten", "pop show"],
  ["Dynamite", "BTS", "kpop pop party"],
  ["Stargazing", "Myles Smith", "pop"],
  ["Reach", "S Club", "pop party"],
  ["Stop", "Spice Girls", "pop party"],
  // K-pop
  ["How It's Done", "HUNTR/X", "kpop films"],
  ["What It Sounds Like", "HUNTR/X", "kpop films show"],
  ["Your Idol", "Saja Boys", "kpop films"],
  ["Cupid", "FIFTY FIFTY", "kpop pop"],
  ["Super Shy", "NewJeans", "kpop pop"],
  // Big voices
  ["Never Enough", "Loren Allred", "show films"],
  ["Rise Up", "Andra Day", "show"],
  ["Unstoppable", "Sia", "show pop"],
  ["Titanium", "David Guetta", "show party"],
  ["Beautiful Things", "Benson Boone", "show pop"],
  ["Someone You Loved", "Lewis Capaldi", "show pop"],
  // Dance floor
  ["Y.M.C.A.", "Village People", "party classic"],
  ["Cha Cha Slide", "Mr. C The Slide Man", "party"],
  ["Waka Waka (This Time for Africa)", "Shakira", "party"],
  ["Gangnam Style", "PSY", "kpop party silly"],
  ["Dancing Queen", "ABBA", "party classic"],
  ["Walking on Sunshine", "Katrina and the Waves", "party"],
  ["The Loco-Motion", "Kylie Minogue", "party"],
  ["September", "Earth, Wind & Fire", "party classic"],
  ["ABC", "Jackson 5", "party classic"],
  ["Celebration", "Kool & The Gang", "party"],
  ["Footloose", "Kenny Loggins", "party films"],
  ["Ghostbusters", "Ray Parker Jr.", "party films silly"],
  // Just for laughs
  ["The Fox (What Does the Fox Say?)", "Ylvis", "silly"],
  ["Peaches", "Jack Black", "silly films"],
  ["Steve's Lava Chicken", "Jack Black", "silly films"],
  ["The Lion Sleeps Tonight", "Tight Fit", "silly"],
  ["Agadoo", "Black Lace", "silly party"],
  ["Superman", "Black Lace", "silly party"],
  ["Monster Mash", "Bobby \"Boris\" Pickett", "silly"],
  ["Yellow Submarine", "The Beatles", "silly classic"],
  ["Octopus's Garden", "The Beatles", "silly classic"],
  ["Eat It", "\"Weird Al\" Yankovic", "silly"],
  // Throwbacks
  ["We Will Rock You", "Queen", "classic"],
  ["Sweet Caroline", "Neil Diamond", "classic party"],
  ["I'm a Believer", "Smash Mouth", "classic films"],
  ["All Star", "Smash Mouth", "classic films"],
  ["Mr. Blue Sky", "Electric Light Orchestra", "classic"],
  ["Here Comes the Sun", "The Beatles", "classic"],
  ["Three Little Birds", "Bob Marley & The Wailers", "classic"],
  ["Lean on Me", "Bill Withers", "classic"],
  ["Eye of the Tiger", "Survivor", "classic"],
  ["Stand by Me", "Ben E. King", "classic"],
  ["Daydream Believer", "The Monkees", "classic"],
  ["Viva la Vida", "Coldplay", "classic"],
  ["Crocodile Rock", "Elton John", "classic silly"],
  // Christmas
  ["All I Want for Christmas Is You", "Mariah Carey", "xmas"],
  ["Last Christmas", "Wham!", "xmas"],
  ["Jingle Bell Rock", "Bobby Helms", "xmas"],
  ["Rockin' Around the Christmas Tree", "Brenda Lee", "xmas"],
  ["Rudolph the Red-Nosed Reindeer", "Gene Autry", "xmas"],
  ["Frosty the Snowman", "Gene Autry", "xmas"],
  ["Merry Xmas Everybody", "Slade", "xmas"],
  ["I Wish It Could Be Christmas Everyday", "Wizzard", "xmas"],
  ["Santa Claus Is Coming to Town", "Jackson 5", "xmas"],
  ["Feliz Navidad", "José Feliciano", "xmas"],
  ["Step into Christmas", "Elton John", "xmas"],
  ["Snowman", "Sia", "xmas"],
  ["Walking in the Air", "Aled Jones", "xmas"],
].map(([title, artist, vibes]) => ({ title, artist, vibes: vibes.split(" ") }));

const IDEA_COUNT = 8;

// The kids' screens. app.js hands over its shared pieces in `ctx`.
export function kidsViews(ctx) {
  const { h, db, $app, store, toast, avatar, nameTag, playCover, cover, montage, randomCovers, turnOrder, singersOf, knownSingers, displayName, sameName, personByName,
    searchSongs, findIdea, byVibe, saveSong, joinParty, registerPerson, signIn, openProfile, route, isOwnerName, isTestName, canSeeTests, visiblePeople,
    isAnyone, openRoulette, appleCall, sideSwitch, setKid, whoList } = ctx;

  const RAINBOW = ["#ff4fd8", "#ffd24a", "#3dff9a", "#00e5ff", "#ff7a1a", "#b26bff"];
  const sign = () => h("div", { class: "kids-sign" },
    h("h1", { "aria-label": "Kids' Karaoke" }, [..."KARAOKE"].map((c, i) =>
      h("span", { "aria-hidden": "true", style: `--c:${RAINBOW[i % RAINBOW.length]}` }, c))));
  const grownUps = (href) => h("p", { class: "kids-exit" }, h("a", { href, text: "Grown-ups" }));
  const tidy = (x) => x.replace(/\s+/g, " ").trim();

  // Parties made for kids, and the people at them.
  async function kidsParties() {
    const { data, error } = await db.from("parties").select("id, name, created_at").eq("kids", true).eq("archived", false)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []).filter((p) => canSeeTests() || !isTestName(p.name));
  }

  // ---------- who are you? ----------
  function who(partyId) {
    document.title = "Who are you? · Kids' Karaoke";
    const list = visiblePeople().sort((a, b) => a.name.localeCompare(b.name));
    const input = h("input", { class: "field", placeholder: "Type your name", maxlength: "40", autocomplete: "off", "aria-label": "Your name", required: true });
    const btn = h("button", { class: "btn btn-accent", type: "submit" }, "Go!");
    const choose = (p) => { signIn(p); route(); };
    const form = h("form", { class: "row new-person", onsubmit: async (e) => {
      e.preventDefault();
      const name = tidy(input.value);
      if (!name) return;
      if (isAnyone(name) || isOwnerName(name)) return toast("That name's taken. Try adding your last name.");
      const existing = personByName(name);
      if (existing) return choose(existing);
      btn.disabled = true;
      try {
        const p = await registerPerson(name);
        await setKid(p, true); // new here, on the kids' side
        choose(ctx.people().find((x) => x.id === p.id) ?? p);
        openProfile({ welcome: true });
      }
      catch { toast("That didn't work. Try again."); }
      btn.disabled = false;
    } }, input, btn);
    $app.replaceChildren(h("div", { class: "kids-page" }, sign(), partyId ? null : sideSwitch(true),
      h("section", { class: "card neon-card" },
        h("h2", { class: "big", text: "Who are you?" }),
        whoList(list, true, (shown) => shown.length ? h("div", { class: "people-grid" }, shown.map((p) => h("button", {
          class: "person", type: "button", style: `--pc:${p.color}`, onclick: () => choose(p),
        }, avatar(p, "xl"), h("span", { class: "person-name", text: p.name })))) : null),
        list.length ? h("p", { class: "label", text: "Not here? Type your name" }) : null,
        form),
      partyId ? grownUps(`./?p=${partyId}&view=full`) : null));
  }

  // ---------- the kids' front page: pick a party, or make one ----------
  async function landing() {
    const current = ctx.stillHere();
    document.title = "Kids' Karaoke";
    let parties = [], songs = [];
    try {
      parties = await kidsParties();
      if (parties.length) {
        const { data } = await db.from("songs").select("party_id, image").is("deleted_at", null).in("party_id", parties.map((p) => p.id));
        songs = data ?? [];
      }
    } catch { toast("Couldn't load the parties. Try again."); }
    if (!current()) return;
    const input = h("input", { class: "field", placeholder: "Party name", maxlength: "80", "aria-label": "Party name", required: true });
    const btn = h("button", { class: "btn btn-accent", type: "submit" }, "Make it!");
    const picker = ctx.songsPicker({ kids: true });
    const form = h("form", { class: "stack", onsubmit: async (e) => {
      e.preventDefault();
      const name = tidy(input.value);
      if (!name) return;
      if (isTestName(name) && !canSeeTests()) return toast("Try a different name");
      btn.disabled = true;
      const made = await picker.create(name, true);
      btn.disabled = false;
      if (made) location.assign(`./?p=${made.id}&view=kids`);
    } }, picker.el, h("div", { class: "row new-person" }, input, btn));
    $app.replaceChildren(h("div", { class: "kids-page" }, sign(), sideSwitch(true),
      parties.length ? h("section", { class: "card neon-card" },
        h("h2", { class: "big", text: "Pick a party" }),
        h("div", { class: "kids-parties" }, parties.map((p) => {
          const mine = songs.filter((s) => s.party_id === p.id);
          return h("a", { class: "kids-party", href: `./?p=${p.id}&view=kids` },
            montage(randomCovers(mine.map((s) => s.image))),
            h("span", {}, h("strong", { text: p.name }), h("small", { text: mine.length === 1 ? "1 song" : `${mine.length} songs` })));
        }))) : null,
      h("section", { class: `card ${parties.length ? "" : "neon-card"}` },
        h("h2", { class: "big", text: "Make a new party" }), form)));
  }

  // ---------- a party: pick a song, or see the list ----------
  async function party(partyId) {
    const current = ctx.stillHere();
    const { data: info, error } = await db.from("parties").select("id, name, apple_playlist_id, next_plan").eq("id", partyId).maybeSingle();
    if (!current()) return;
    if (error || !info || (isTestName(info.name) && !canSeeTests())) {
      $app.replaceChildren(h("div", { class: "kids-page" }, sign(), h("section", { class: "card" },
        h("h2", { class: "big", text: "Can't find that party" }), h("a", { class: "btn btn-accent", href: "./?kids" }, "See all parties"))));
      return;
    }
    document.title = `${info.name} · Kids' Karaoke`;
    const me = ctx.me();
    let songs = [], scores = [], deleted = [], guestIds = new Set(), seen = null;
    let tab = "pick";
    let vibe = null; // the idea tile that's open
    let ideas = [], ideaSeq = 0, results = null, searchSeq = 0; // results: null = not searching
    const live = () => songs.filter((s) => !s.deleted_at);
    // The same order as Next up on the full page.
    const songOrder = () => turnOrder(live(), turnsFor({ songs: live(), people: visiblePeople().filter((p) => guestIds.has(p.id)),
      plan: planOf(info), singersOf }).map((t) => t.song?.id));

    const { canScore, myScore, scoreOf, standings } = scoring({
      me: () => ctx.me(), people: () => ctx.people(), scores: () => scores, singersOf, knownSingers, displayName });

    // Scores only shows up once someone has been scored.
    const tabs = [["pick", "Pick a song"], ["list", "Our songs"], ["scores", "Scores"]].map(([v, label]) =>
      h("button", { class: "kids-tab", type: "button", "data-v": v, onclick: () => { tab = v; render(); scrollTo(0, 0); } }, label));
    const $search = h("input", { class: "field search", type: "search", placeholder: "Song or singer", autocomplete: "off",
      enterkeyhint: "search", "aria-label": "Search songs" });
    const $picks = h("div", { class: "kids-picks" });
    const $pick = h("section", {}, h("div", { class: "search-wrap" },
      h("span", { class: "search-icon", "aria-hidden": "true" }, "🔍"), $search), $picks);
    const $list = h("section");
    const $scores = h("section");
    $app.replaceChildren(h("div", { class: "kids-page kids-party-page" },
      h("h1", { class: "party-name", text: info.name }),
      h("div", { class: "kids-tabs", role: "group", "aria-label": "Screens" }, tabs),
      $pick, $list, $scores, grownUps(`./?p=${partyId}&view=full`)));

    const onList = (id) => songs.find((s) => s.track_id === id && !s.played_at) ?? songs.find((s) => s.track_id === id);

    function songRow(track) {
      const there = onList(track.id);
      const btn = h("button", { class: `btn kids-add ${there ? "done" : "btn-accent"}`, type: "button", disabled: !!there,
        "aria-label": there ? `${track.title} is on the list` : `Add ${track.title}`, onclick: () => add(track, btn) },
      there ? "✓ Added" : "Add");
      return h("div", { class: "kids-song" }, playCover(track),
        h("div", { class: "track-text" }, h("div", { class: "t-title", text: track.title }), h("div", { class: "t-artist", text: track.artist })), btn);
    }

    function renderPicks() {
      if (results) {
        $picks.replaceChildren(...(results.length ? results.map(songRow)
          : [h("p", { class: "kids-note", text: "No songs found. Try another one!" })]));
        return;
      }
      if (!vibe) {
        $picks.replaceChildren(h("div", { class: "kids-tiles" }, KIDS_VIBES.map(([v, label, color, icon]) =>
          h("button", { class: "kids-tile", type: "button", style: `--c:${color}`, onclick: () => openVibe(v) },
            h("span", { class: "kids-icon", "aria-hidden": "true", text: icon }), label))));
        return;
      }
      const [, label, color, icon] = KIDS_VIBES.find((x) => x[0] === vibe);
      $picks.replaceChildren(
        h("div", { class: "kids-vibe-head" },
          h("button", { class: "btn btn-ghost", type: "button", onclick: () => { vibe = null; ideaSeq++; renderPicks(); } }, "← Back"),
          h("h2", { style: `--c:${color}`, text: `${icon} ${label}` })),
        ...(ideas.length ? ideas.map(songRow) : [h("p", { class: "kids-note", text: ideas.failed ? "Couldn't find songs. Try again!" : "Finding songs…" })]),
        ideas.length || ideas.failed ? h("button", { class: "btn btn-ghost kids-more", type: "button", onclick: () => openVibe(vibe) }, "Show me more") : "");
    }

    async function openVibe(v) {
      const seq = ++ideaSeq;
      if (vibe !== v) ideas = [];
      vibe = v;
      renderPicks();
      // A few spares, in case Apple is missing one.
      const picks = byVibe(v, live(), IDEA_COUNT + 4, KIDS_IDEAS);
      const found = await Promise.all(picks.map(({ idea }) => findIdea(idea, true).catch(() => null)));
      if (seq !== ideaSeq || !current()) return;
      ideas = [...new Map(found.filter((t) => t && !onList(t.id)).map((t) => [t.id, t])).values()].slice(0, IDEA_COUNT);
      ideas.failed = !ideas.length;
      renderPicks();
    }

    let typing;
    $search.addEventListener("input", () => {
      clearTimeout(typing);
      const q = $search.value.trim();
      const seq = ++searchSeq;
      if (!q) { results = null; return renderPicks(); }
      typing = setTimeout(async () => {
        try {
          const r = await searchSongs(q, true);
          if (seq !== searchSeq || !current()) return;
          results = r;
          renderPicks();
        } catch {
          if (seq === searchSeq && current()) $picks.replaceChildren(h("p", { class: "kids-note", text: "Search isn't working. Try again in a minute." }));
        }
      }, 300);
    });

    async function add(track, btn) {
      btn.disabled = true;
      btn.textContent = "Adding…";
      const binned = deleted.find((s) => s.track_id === track.id);
      let failed;
      // A song that was taken off the list can be put back, unless the explicit filter took it off.
      if (binned) {
        if (sameName(binned.deleted_by ?? "", "Explicit filter")) { renderPicks(); return toast("That one can't go on. Pick another!"); }
        failed = (await db.rpc("set_song_deleted", { p_song_id: binned.id, p_deleted: false })).error;
      } else failed = await saveSong(partyId, track, ctx.me()?.name ?? me.name);
      if (failed && failed.code !== "23505") { renderPicks(); return toast("That didn't work. Try again."); }
      toast(failed ? "Someone just added that one" : `${track.title} is on the list! 🎤`);
      await refresh();
      renderPicks();
      sync();
    }

    // ---------- our songs ----------
    let armed = null;
    async function takeOff(s) {
      if (armed !== s.id) {
        armed = s.id;
        renderList();
        setTimeout(() => { if (armed === s.id && current()) { armed = null; renderList(); } }, 3000);
        return;
      }
      armed = null;
      const { error } = await db.rpc("set_song_deleted", { p_song_id: s.id, p_deleted: true, p_by: ctx.me()?.name ?? null });
      if (error) toast("That didn't work. Try again.");
      await refresh();
      renderList();
    }
    async function sung(s, done) {
      const { error } = await db.rpc("set_song_played", { p_song_id: s.id, p_played: done });
      if (error) return toast("That didn't work. Try again.");
      if (done) toast("Well done! 👏");
      await refresh();
    }
    // ---------- scores: tap a song that's been sung, then a face ----------
    let scoringId = null; // the song whose faces are open
    async function giveScore(s, n) {
      const [face, word] = KIDS_RATINGS[n - 1];
      const mine = { song_id: s.id, person_id: ctx.me().id, score: n };
      scores = [...scores.filter((x) => !(x.song_id === s.id && x.person_id === mine.person_id)), mine];
      scoringId = null;
      seen = null; // drawn ahead of the database, so redraw on the next load
      render();
      const { error } = await db.rpc("set_song_score", { p_song_id: s.id, p_person: mine.person_id, p_score: n });
      toast(error ? "That didn't work. Try again." : `${word}! ${face}`);
      await refresh();
    }
    const faceScore = (r) => h("span", { class: "kids-score" }, h("span", { "aria-hidden": "true", text: ratingOf(r.avg, KIDS_RATINGS)[0] }), ` ${showScore(r.avg)}`);
    function scoreBtn(s) {
      const mine = myScore(s);
      if (canScore(s) && mine == null) {
        return h("button", { class: "btn btn-accent btn-sm", type: "button", "aria-expanded": String(scoringId === s.id), "aria-label": `Score ${s.title}`,
          onclick: () => { scoringId = scoringId === s.id ? null : s.id; renderList(); } }, "Score it");
      }
      const got = scoreOf(s);
      if (got.avg == null) return null;
      // Tap your score to change it.
      return !canScore(s) ? faceScore(got) : h("button", { class: "kids-score-btn", type: "button", "aria-expanded": String(scoringId === s.id),
        "aria-label": `${s.title} is on ${showScore(got.avg)}. Change your score`, onclick: () => { scoringId = scoringId === s.id ? null : s.id; renderList(); } }, faceScore(got));
    }
    const faces = (s) => (scoringId !== s.id || !canScore(s) ? null : h("div", { class: `score-btns kids-faces ${myScore(s) ? "picked" : ""}`, role: "group", "aria-label": `How was ${s.title}?` },
      KIDS_RATINGS.map(([face, word, color], i) => h("button", { class: `score-btn ${myScore(s) === i + 1 ? "on" : ""}`, type: "button", style: `--c:${color}`,
        "aria-pressed": String(myScore(s) === i + 1), onclick: () => giveScore(s, i + 1) },
      h("span", { class: "sb-face", "aria-hidden": "true", text: face }), h("span", { class: "sb-word", text: word })))));

    function renderScores() {
      const { singers, performances } = standings(live());
      const any = singers.length > 0;
      tabs[2].hidden = !any;
      tabs[0].parentElement.classList.toggle("three", any);
      if (!any && tab === "scores") tab = "list";
      if (!any) return $scores.replaceChildren();
      const table = (title, rows, what) => h("div", {}, h("h2", { class: "kids-sung-head", text: title }),
        h("ol", { class: "kids-list" }, rows.map((r) => h("li", { class: `kids-song ${r.place === 1 ? "kids-top" : ""}` },
          h("span", { class: "kids-place", text: r.place === 1 ? "🏆" : String(r.place) }), ...what(r), faceScore(r)))));
      $scores.replaceChildren(
        table("Top singers", singers, (r) => [avatar(r.name), h("div", { class: "track-text" }, h("div", { class: "t-title" }, nameTag(r.name, false)))]),
        table("Top songs", performances, (r) => [cover(r.s.image), h("div", { class: "track-text" }, h("div", { class: "t-title", text: r.name }), whoSings(r.s))]));
    }

    const whoSings = (s) => h("div", { class: "kids-who" }, singersOf(s).map((n) => nameTag(n)));
    const isMine = (s) => sameName(s.requested_by, ctx.me()?.name ?? "");

    function renderList() {
      const order = songOrder();
      const next = order.filter((s) => !s.played_at);
      const done = order.filter((s) => s.played_at);
      const row = (s) => h("li", { class: `kids-song ${s.played_at ? "sung" : ""}` }, playCover(s),
        h("div", { class: "track-text" }, h("div", { class: "t-title", text: s.title }), whoSings(s)),
        s.played_at ? h("div", { class: "kids-sung-btns" }, scoreBtn(s),
          h("button", { class: "linkish quiet", type: "button", onclick: () => sung(s, false) }, "Sing again"))
          : isMine(s) ? h("button", { class: `btn btn-sm ${armed === s.id ? "kids-sure" : "btn-ghost"}`, type: "button",
            "aria-label": `Take ${s.title} off the list`, onclick: () => takeOff(s) }, armed === s.id ? "Sure?" : "Remove") : null,
        faces(s));
      const [first, ...rest] = next;
      $list.replaceChildren(...(!order.length ? [h("p", { class: "kids-note", text: "No songs yet. Pick the first one!" })] : [
        first ? h("div", { class: "kids-next" },
          h("p", { class: "kids-next-label", text: "Up next" }),
          h("div", { class: "kids-next-row" }, playCover(first, "big"),
            h("div", { class: "track-text" }, h("div", { class: "kids-next-title", text: first.title }),
              h("div", { class: "t-artist", text: first.artist }), whoSings(first))),
          h("div", { class: "row wrap" },
            h("button", { class: "btn btn-accent", type: "button", onclick: () => sung(first, true) }, "We sang it!"),
            next.length > 1 ? h("button", { class: "btn btn-ghost", type: "button", onclick: () => openRoulette(next,
              visiblePeople().filter((p) => guestIds.has(p.id)).map((p) => p.name).sort((a, b) => a.localeCompare(b))) }, "🎲 Surprise us") : null,
            isMine(first) ? h("button", { class: `btn ${armed === first.id ? "kids-sure" : "btn-ghost"}`, type: "button", onclick: () => takeOff(first) },
              armed === first.id ? "Sure?" : "Remove") : null))
          : h("p", { class: "kids-note", text: "You've sung them all! Pick some more." }),
        rest.length ? h("ol", { class: "kids-list" }, rest.map(row)) : null,
        done.length ? h("h2", { class: "kids-sung-head", text: "Sung" }) : null,
        done.length ? h("ol", { class: "kids-list" }, done.map(row)) : null,
      ].filter(Boolean)));
    }

    function render() {
      const n = live().length;
      renderScores();
      for (const t of tabs) {
        t.classList.toggle("on", t.dataset.v === tab);
        t.setAttribute("aria-pressed", String(t.dataset.v === tab));
      }
      tabs[1].textContent = n ? `Our songs (${n})` : "Our songs";
      $pick.hidden = tab !== "pick";
      $list.hidden = tab !== "list";
      $scores.hidden = tab !== "scores";
      renderPicks();
      renderList();
    }

    // One load at a time, plus one more if something changed meanwhile.
    let loading = null, again = null;
    function refresh() {
      if (!loading) return (loading = load().finally(() => (loading = null)));
      return (again ??= loading.catch(() => {}).then(() => { again = null; return refresh(); }));
    }
    async function load() {
      const [{ data, error }, { data: g }, { data: pa }, { data: sc }] = await Promise.all([
        db.from("songs").select("*").eq("party_id", partyId).order("created_at").order("id"),
        db.from("party_guests").select("person_id").eq("party_id", partyId),
        db.from("parties").select("apple_playlist_id, next_plan").eq("id", partyId).maybeSingle(),
        db.from("scores").select("song_id, person_id, score").eq("party_id", partyId).order("song_id").order("person_id"),
      ]);
      if (!current()) return;
      if (g) guestIds = new Set(g.map((x) => x.person_id));
      if (pa) Object.assign(info, pa);
      const now = error ? seen : JSON.stringify([data, sc, info.next_plan, [...guestIds]]);
      if (now === seen) return;
      seen = now;
      if (sc) scores = sc;
      songs = data.filter((s) => !s.deleted_at);
      deleted = data.filter((s) => s.deleted_at);
      render();
    }

    // Keep the grown-up's Apple Music playlist in step, as the full page does.
    let syncing = false;
    async function sync() {
      if (syncing || !info.apple_playlist_id) return;
      syncing = true;
      try {
        const r = await appleCall({ action: "sync", party: partyId, order: songOrder().map((s) => s.id) });
        if (r.pulled || r.sung) await refresh();
      } catch { /* the next one will catch up */ } finally { syncing = false; }
    }

    render();
    await refresh();
    if (!current()) return;
    // Anyone who picks their name on a kids' party is at the party.
    if (!isOwnerName(me.name) && !guestIds.has(me.id)) joinParty(partyId, me.name).then(refresh);
    sync();
    const timer = setInterval(() => { if (!document.hidden) sync(); }, 30000);
    const channel = db.channel(`kids-${partyId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "party_guests" }, (p) => {
        if ((p.new?.party_id ?? p.old?.party_id ?? partyId) === partyId) refresh();
      })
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
      .subscribe((status) => { if (status === "SUBSCRIBED") refresh(); });
    const onVisible = () => { if (!document.hidden) refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    ctx.onLeave(() => { db.removeChannel(channel); document.removeEventListener("visibilitychange", onVisible); clearInterval(timer); });
    ctx.onPeopleChange(() => { renderList(); renderScores(); });
  }

  return { who, landing, party };
}
