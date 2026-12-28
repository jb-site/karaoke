// Next up: working out what to move in the Music app, since the site can't reorder an Apple playlist.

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
