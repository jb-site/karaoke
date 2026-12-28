// Next up: whose turn is next and what they're singing, and what to move in the Music app to match.

const low = (n) => n.trim().toLowerCase();
export const planOf = (party) => ({ order: [], songs: {}, out: [], ...party.next_plan });

// When someone last sang ("" = not yet).
export const lastSang = (songs, name, singersOf) => songs.reduce((t, s) =>
  (s.played_at && s.played_at > t && singersOf(s).some((n) => low(n) === low(name)) ? s.played_at : t), "");

// One turn each for everyone at the party, fairest first: people who haven't sung yet (in the order their
// songs were added), then whoever sang longest ago. The host's changes (the plan) come on top:
//   order: people moved to the front. Each lasts until they've sung.
//   songs: the song set for someone, instead of the next one of theirs on the playlist.
//   out: people sitting out.
// songs: not deleted, as added. people: [{ id, name }]. skip(song): never offer it as someone's next.
// Returns [{ p, song, how, with }]: song is null if they have none left, with = everyone singing it.
// A duet takes the turns of everybody in it.
export function turnsFor({ songs, people, plan, singersOf, skip = () => false }) {
  const sings = (s, p) => singersOf(s).some((n) => low(n) === low(p.name));
  const todo = songs.filter((s) => !s.played_at);
  const out = people.filter((p) => plan.out.includes(p.id));
  const last = new Map(people.map((p) => [p.id, lastSang(songs, p.name, singersOf)]));
  const first = new Map(people.map((p) => { const i = songs.findIndex((s) => sings(s, p)); return [p.id, i < 0 ? Infinity : i]; }));
  const set = new Map(); // person id -> their set song
  for (const p of people) {
    const s = todo.find((x) => x.id === plan.songs[p.id]?.s && sings(x, p));
    if (s) set.set(p.id, s);
  }
  const by = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const front = plan.order.filter((o) => last.get(o.p) === o.last).map((o) => o.p);
  const place = (p) => { const i = front.indexOf(p.id); return i < 0 ? Infinity : i; };
  const queue = people.filter((p) => !out.includes(p)).sort((a, b) =>
    by(place(a), place(b)) || by(last.get(a.id), last.get(b.id)) || by(first.get(a.id), first.get(b.id)) || a.name.localeCompare(b.name));
  const taken = new Set(), done = new Set(), turns = [];
  for (const p of queue) {
    if (done.has(p.id)) continue;
    // Their own next song: not a duet with someone sitting out if they have another.
    const mine = todo.filter((s) => sings(s, p) && !taken.has(s.id) && !skip(s));
    const song = (set.has(p.id) && !taken.has(set.get(p.id).id) ? set.get(p.id) : null)
      ?? mine.find((s) => !out.some((o) => sings(s, o))) ?? mine[0] ?? null;
    const together = song ? people.filter((x) => sings(song, x)) : [p];
    together.forEach((x) => done.add(x.id));
    if (song) taken.add(song.id);
    turns.push({ p, song, how: song && song === set.get(p.id) ? plan.songs[p.id].how : "next", with: together });
  }
  return turns;
}


// want: song ids that should come first, in order. have: the unsung song ids in the Apple playlist's order.
// Returns the fewest single moves that get there, to be done from the top:
//   { id, below } or { id, above }: put it just below / above that song. missing: it isn't in the playlist now.
export function movesFor(want, have) {
  const target = [...want, ...have.filter((id) => !want.includes(id))];
  // Songs already in the right order relative to each other can stay put: keep the longest such run,
  // and when it's a tie, move the songs the host picked rather than the ones around them.
  const at = target.map((id) => have.indexOf(id));
  const weight = target.map((id) => (want.includes(id) ? 1 : 1.0001));
  const best = [], from = [];
  target.forEach((_, i) => {
    best[i] = at[i] < 0 ? -Infinity : weight[i];
    from[i] = -1;
    if (at[i] < 0) return;
    for (let j = 0; j < i; j++) {
      if (at[j] >= 0 && at[j] < at[i] && best[j] + weight[i] > best[i]) { best[i] = best[j] + weight[i]; from[i] = j; }
    }
  });
  const stay = new Set();
  for (let i = best.indexOf(Math.max(...best)); i >= 0 && best[i] > 0; i = from[i]) stay.add(target[i]);
  const moves = [];
  let now = [...have];
  target.forEach((id, i) => {
    if (stay.has(id)) return;
    const missing = !have.includes(id);
    now = now.filter((x) => x !== id);
    if (i) {
      moves.push({ id, below: target[i - 1], missing });
      now.splice(now.indexOf(target[i - 1]) + 1, 0, id);
    } else {
      if (now.length || missing) moves.push({ id, above: now[0], missing });
      now.unshift(id);
    }
  });
  return moves;
}
