// Scoring sung songs: the ratings, and the sums behind the scoreboards on the full page and the kids' screens.

// Worst to best: a score of 1 to 5.
export const RATINGS = [["🙉", "Ouch", "#7c8cff"], ["😬", "Shaky", "#40c4ff"], ["🙂", "Fine", "#1de9b6"], ["👏", "Great", "#ffb020"], ["🤩", "Legend", "#ff4fd8"]];
// Kids' parties: the same five steps, but nobody gets told they were bad.
export const KIDS_RATINGS = [["💪", "Brave", "#7ad7ff"], ["🙂", "Nice", "#3dff9a"], ["😎", "Cool", "#ffd24a"], ["🔥", "Epic", "#ff7a1a"], ["🤩", "Legend", "#ff4fd8"]];
export const ratingOf = (n, ratings = RATINGS) => ratings[Math.min(5, Math.max(1, Math.round(n))) - 1];
export const showScore = (n) => (n === 5 ? "5" : n.toFixed(1));
export const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

const key = (n) => (n ?? "").trim().toLowerCase();
const shown = (r) => Math.round(r.avg * 10); // level on the score shown means a shared place
function ranked(rows) {
  rows.sort((a, b) => shown(b) - shown(a) || b.songs - a.songs || b.count - a.count || a.name.localeCompare(b.name));
  rows.forEach((r) => { r.place = 1 + rows.filter((x) => shown(x) > shown(r)).length; });
  return rows;
}

// me, people and scores are functions, so the answers always follow the latest load.
export function scoring({ me, people, scores, singersOf, knownSingers, displayName }) {
  const amSinger = (s) => !!me() && singersOf(s).some((n) => key(n) === key(me().name));
  const canScore = (s) => !!me() && !!s.played_at && knownSingers(s).length > 0 && !amSinger(s);
  const myScore = (s) => scores().find((x) => x.song_id === s.id && x.person_id === me()?.id)?.score ?? null;
  // If someone scored a song and it later turns out they sang it, their score is left out.
  function scoreOf(s) {
    const singing = new Set(singersOf(s).map(key));
    const got = scores().filter((x) => x.song_id === s.id && !singing.has(key(people().find((p) => p.id === x.person_id)?.name)));
    // spread: how many people gave each rating, worst to best.
    const spread = RATINGS.map((_, i) => got.filter((x) => x.score === i + 1).length);
    return { count: got.length, spread, avg: got.length ? got.reduce((t, x) => t + x.score, 0) / got.length : null };
  }
  function standings(songs) {
    const scored = songs.filter((s) => s.played_at).map((s) => ({ s, ...scoreOf(s) })).filter((x) => x.count && knownSingers(x.s).length);
    // A singer's score is the average of their songs, so each song counts the same. Duets count for everyone who sang.
    const by = new Map();
    for (const x of scored) for (const n of knownSingers(x.s)) {
      if (!by.has(key(n))) by.set(key(n), { id: `p:${key(n)}`, name: displayName(n), avgs: [], count: 0, spread: RATINGS.map(() => 0) });
      const p = by.get(key(n));
      p.avgs.push(x.avg); p.count += x.count;
      x.spread.forEach((c, i) => { p.spread[i] += c; });
    }
    return {
      singers: ranked([...by.values()].map((p) => ({ ...p, avg: p.avgs.reduce((a, b) => a + b, 0) / p.avgs.length, songs: p.avgs.length }))),
      performances: ranked(scored.map((x) => ({ ...x, id: `s:${x.s.id}`, name: x.s.title, songs: 1 }))),
    };
  }
  return { amSinger, canScore, myScore, scoreOf, standings };
}
