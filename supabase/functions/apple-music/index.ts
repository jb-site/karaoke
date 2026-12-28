// Supabase Edge Function: keeps each party's playlist in the owner's Apple Music library.
//
// Actions (POST JSON { action, ... }):
//   token                              -> { token }  developer token for MusicKit JS
//   status                             -> { connected }
//   connect  { party, hostKey, userToken } stores the owner's Music User Token
//   sync     { party, force?, order? } adds new songs to the Apple playlist and pulls in
//                                      songs added in the Music app (e.g. on the iPad)
//   fresh    { party, hostKey, order? } makes a new Apple playlist in the given song order
//   night    { party, hostKey, on }    start/stop marking songs as sung from recently played
//   played   { party, hostKey? }       check recently played now, without the playlist sync
//   order    { party }                 the synced playlist's tracks in their order right now, for
//                                      Next up (follows songs moved or deleted in the Music app)
//   info     { party }                 the party's playlists that still exist in Apple Music:
//                                      the one being synced (with its tracks) and older copies
//
// Apple's API can add tracks to a library playlist but can't remove or reorder them,
// so a new order means a new playlist.
//
// Secrets: APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY (the whole .p8 file),
// optional APPLE_COUNTRY (default gb). SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are built in.

import { createClient } from "jsr:@supabase/supabase-js@2";

const ALLOWED_ORIGINS = [
  "https://jb-site.github.io",
  "http://localhost:8000",
  "http://127.0.0.1:8000",
];
const API = "https://api.music.apple.com/v1";
const IMPORT_NAME = "Apple Music"; // the site lets anyone change this to who really added it

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

// ---------- developer token (ES256 JWT, signed with the .p8 key) ----------

let devToken: { token: string; expires: number } | null = null;

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64urlText = (s: string) => b64url(new TextEncoder().encode(s));

async function developerToken(): Promise<string> {
  if (devToken && Date.now() < devToken.expires) return devToken.token;
  const team = Deno.env.get("APPLE_TEAM_ID")?.trim();
  const kid = Deno.env.get("APPLE_KEY_ID")?.trim();
  const pem = Deno.env.get("APPLE_PRIVATE_KEY");
  if (!team || !kid || !pem) throw new Error("not-configured");
  const der = Uint8Array.from(
    atob(pem.replace(/-----[^-]+-----/g, "").replace(/\\n/g, "").replace(/\s+/g, "")),
    (c) => c.charCodeAt(0),
  );
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const now = Math.floor(Date.now() / 1000);
  const life = 30 * 24 * 3600; // Apple allows up to 6 months
  const head = b64urlText(JSON.stringify({ alg: "ES256", kid }));
  const body = b64urlText(JSON.stringify({ iss: team, iat: now, exp: now + life }));
  const sig = new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(`${head}.${body}`)),
  );
  const token = `${head}.${body}.${b64url(sig)}`;
  devToken = { token, expires: Date.now() + (life - 3600) * 1000 };
  return token;
}

// ---------- Apple Music API ----------

class AppleError extends Error {
  constructor(public status: number, msg: string) { super(msg); }
}

async function userToken(): Promise<string | null> {
  const { data } = await db.from("apple_auth").select("user_token").eq("id", 1).maybeSingle();
  return data?.user_token ?? null;
}

// A 403 can be about one request (say, a playlist that can't be edited), so check the sign-in
// itself before deciding it has expired.
async function signInRejected() {
  const ut = await userToken();
  if (!ut) return true;
  try {
    await apple("/me/storefront", ut);
    return false;
  } catch (e) {
    return e instanceof AppleError && e.status === 403;
  }
}

async function apple(path: string, ut: string | null, method = "GET", body?: unknown) {
  const headers: Record<string, string> = { Authorization: `Bearer ${await developerToken()}` };
  if (ut) headers["Music-User-Token"] = ut;
  if (body) headers["Content-Type"] = "application/json";
  const res = await fetch(`${API}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  if (!res.ok) throw new AppleError(res.status, `Apple said ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.status === 204 ? null : await res.json().catch(() => null);
}

const catalogIdOf = (trackId: string) => (/^am:(\d{1,15})$/.exec(trackId) ?? [])[1] ?? null;
const songRefs = (ids: string[]) => ids.map((id) => ({ id, type: "songs" }));

// Catalogue ids of every track in a library playlist, in order.
async function playlistCatalogIds(playlistId: string, ut: string): Promise<string[]> {
  const out: string[] = [];
  for (let offset = 0; offset < 2000; offset += 100) {
    let page;
    try {
      page = await apple(`/me/library/playlists/${playlistId}/tracks?limit=100&offset=${offset}`, ut);
    } catch (e) {
      if (e instanceof AppleError && e.status === 404 && offset === 0) return out; // empty playlist
      throw e;
    }
    // deno-lint-ignore no-explicit-any
    for (const t of page?.data ?? []) {
      const pp = t.attributes?.playParams ?? {};
      const id = pp.catalogId ?? pp.purchasedId ?? (/^\d+$/.test(t.id) ? t.id : null);
      if (id) out.push(String(id));
    }
    if (!page?.next) break;
  }
  return out;
}

async function playlistExists(id: string, ut: string) {
  try {
    return !!(await apple(`/me/library/playlists/${id}`, ut))?.data?.[0];
  } catch (e) {
    if (e instanceof AppleError && e.status === 404) return false;
    throw e;
  }
}

async function addTracks(playlistId: string, ids: string[], ut: string) {
  for (let i = 0; i < ids.length; i += 50) {
    await apple(`/me/library/playlists/${playlistId}/tracks`, ut, "POST", { data: songRefs(ids.slice(i, i + 50)) });
  }
}

async function createPlaylist(name: string, ids: string[], ut: string) {
  const first = ids.slice(0, 50);
  const res = await apple("/me/library/playlists", ut, "POST", {
    attributes: { name, description: "Made by Karaoke Night" },
    ...(first.length ? { relationships: { tracks: { data: songRefs(first) } } } : {}),
  });
  const pl = res?.data?.[0];
  if (!pl?.id) throw new Error("Apple didn't return a playlist");
  if (ids.length > 50) await addTracks(pl.id, ids.slice(50), ut);
  return { id: pl.id as string, url: (pl.attributes?.url as string) ?? null };
}

// ---------- helpers ----------

async function isHost(party: string, hostKey: unknown) {
  if (typeof hostKey !== "string" || !hostKey) return false;
  const { data } = await db.from("parties").select("id").eq("id", party).eq("host_key", hostKey).maybeSingle();
  return !!data;
}

// Older songs were added from Spotify search, so they have no Apple id. Find each one in
// the Apple catalogue by title and artist, once, and save the Apple id on the song.
async function matchOldSongs(songs: { id: number; track_id: string; title: string; artist: string; deleted_at: string | null; played_at: string | null }[]) {
  const country = (Deno.env.get("APPLE_COUNTRY") || "gb").toLowerCase();
  const taken = new Set(songs.map((s) => s.track_id));
  for (const s of songs) {
    if (s.deleted_at || catalogIdOf(s.track_id)) continue;
    const term = `${s.title.replace(/\s*[([].*?[)\]]|\s+-\s+.*$/g, "")} ${s.artist}`.slice(0, 120);
    try {
      const res = await apple(`/catalog/${country}/search?types=songs&limit=1&term=${encodeURIComponent(term)}`, null);
      const id = res?.results?.songs?.data?.[0]?.id;
      if (!id || taken.has(`am:${id}`)) continue;
      const { error } = await db.from("songs").update({ track_id: `am:${id}` }).eq("id", s.id);
      if (!error) { taken.add(`am:${id}`); s.track_id = `am:${id}`; }
    } catch { /* try again next sync */ }
  }
}

async function activeSongs(party: string) {
  const { data, error } = await db.from("songs").select("id, track_id, title, artist, deleted_at, played_at")
    .eq("party_id", party).order("created_at").order("id");
  if (error) throw error;
  const songs = data ?? [];
  if (songs.some((s) => !s.deleted_at && !catalogIdOf(s.track_id))) await matchOldSongs(songs);
  return songs;
}

// Tracks this playlist already has, counted per catalogue id.
async function knownCounts(party: string, playlistId: string) {
  const { data, error } = await db.from("apple_playlist_items").select("catalog_id")
    .eq("party_id", party).eq("playlist_id", playlistId);
  if (error) throw error;
  const m = new Map<string, number>();
  for (const r of data ?? []) m.set(r.catalog_id, (m.get(r.catalog_id) ?? 0) + 1);
  return m;
}

// The order for Next up. Several screens can ask at once, so an answer is shared for a few seconds.
const orderCache = new Map<string, { at: number; body: Record<string, unknown> }>();
async function playlistOrder(party: string, playlistId: string, ut: string) {
  const hit = orderCache.get(playlistId);
  if (hit && Date.now() - hit.at < 8000) return hit.body;
  const [tracks, known] = await Promise.all([playlistCatalogIds(playlistId, ut), knownCounts(party, playlistId)]);
  const inApple = new Set(tracks);
  // removed: songs that were in the playlist and have since been deleted in the Music app.
  const body = { connected: true, playlist: playlistId, tracks, removed: [...known.keys()].filter((id) => !inApple.has(id)) };
  orderCache.set(playlistId, { at: Date.now(), body });
  return body;
}

async function remember(party: string, playlistId: string, ids: string[]) {
  if (!ids.length) return;
  const { error } = await db.from("apple_playlist_items")
    .insert(ids.map((catalog_id) => ({ party_id: party, playlist_id: playlistId, catalog_id })));
  if (error) throw error;
}

// Song details for tracks added in the Music app.
async function catalogSongs(ids: string[]) {
  const country = (Deno.env.get("APPLE_COUNTRY") || "gb").toLowerCase();
  const out = new Map<string, Record<string, unknown>>();
  for (let i = 0; i < ids.length; i += 100) {
    const res = await apple(`/catalog/${country}/songs?ids=${ids.slice(i, i + 100).join(",")}`, null);
    // deno-lint-ignore no-explicit-any
    for (const s of res?.data ?? []) out.set(String(s.id), s.attributes ?? {});
  }
  return out;
}

const cap = (s: unknown, n: number) => (typeof s === "string" ? s.slice(0, n) : null);
const artUrl = (a: Record<string, unknown>) => {
  // deno-lint-ignore no-explicit-any
  const u = (a.artwork as any)?.url as string | undefined;
  const url = u?.replace("{w}", "300").replace("{h}", "300");
  return url && /^https:\/\/is[0-9]+-ssl\.mzstatic\.com\//.test(url) ? url : null;
};

// A song that came from Apple Music, not from a guest. Blocked ones go straight to Deleted.
const FILTERED = "Explicit filter";
const songRow = (party: string, id: string, a: Record<string, unknown>, blocked: boolean) => ({
  party_id: party, track_id: `am:${id}`,
  title: cap(a.name, 300) ?? "Unknown song", artist: cap(a.artistName, 300) ?? "Unknown artist",
  album: cap(a.albumName, 300), year: cap(a.releaseDate, 4), image: artUrl(a),
  requested_by: IMPORT_NAME, singers: ["Anyone"],
  ...(blocked ? { deleted_at: new Date().toISOString(), deleted_by: FILTERED } : {}),
});

// Pull in songs that are in the Apple playlist but not in the app (added on the iPad).
// At a kids' party, explicit ones go straight to the Deleted section: guests never see them,
// and the host is told they're still in the Apple playlist (Apple won't let us remove them).
async function pullNew(party: string, playlistId: string, ut: string, kids: boolean) {
  const [inApple, known] = await Promise.all([playlistCatalogIds(playlistId, ut), knownCounts(party, playlistId)]);
  const seen = new Map<string, number>();
  const extra: string[] = [];
  for (const id of inApple) {
    const n = (seen.get(id) ?? 0) + 1;
    seen.set(id, n);
    if (n > (known.get(id) ?? 0)) extra.push(id);
  }
  if (!extra.length) return 0;

  const songs = await activeSongs(party);
  const byTrack = new Map(songs.map((s) => [s.track_id, s]));
  const info = await catalogSongs([...new Set(extra)]);
  let added = 0;
  for (const id of new Set(extra)) {
    const blocked = kids && info.get(id)?.contentRating === "explicit";
    const existing = byTrack.get(`am:${id}`);
    if (existing) {
      // Someone deleted it in the app, then it was added again in Apple Music: bring it back.
      if (existing.deleted_at && !blocked) {
        await db.from("songs").update({ deleted_at: null, deleted_by: null }).eq("id", existing.id);
        added++;
      }
      continue;
    }
    const a = info.get(id);
    if (!a) continue;
    const { error } = await db.from("songs").insert(songRow(party, id, a, blocked));
    if (!error && !blocked) added++;
  }
  // Only once they're in the list: if Apple or the database fails above, the next sync tries again.
  await remember(party, playlistId, extra);
  return added;
}

// Add app songs that aren't in the Apple playlist yet.
async function pushNew(party: string, playlistId: string, ut: string) {
  const known = await knownCounts(party, playlistId);
  const todo = (await activeSongs(party))
    .filter((s) => !s.deleted_at && !s.played_at)
    .map((s) => catalogIdOf(s.track_id))
    .filter((id): id is string => !!id && !known.has(id));
  if (!todo.length) return 0;
  await addTracks(playlistId, todo, ut);
  await remember(party, playlistId, todo);
  return todo.length;
}

async function newPlaylist(party: { id: string; name: string }, order: string[], ut: string) {
  // Number later copies, so they're easy to tell apart in the Music app.
  const { data: rows } = await db.from("apple_playlist_items").select("playlist_id").eq("party_id", party.id);
  const n = new Set((rows ?? []).map((r) => r.playlist_id)).size;
  const pl = await createPlaylist(`🎤 ${party.name}${n ? ` (${n + 1})` : ""}`, order, ut);
  await remember(party.id, pl.id, order);
  await db.from("parties").update({ apple_playlist_id: pl.id, apple_playlist_url: pl.url }).eq("id", party.id);
  return pl;
}

// ---------- sung songs, from the account's recently played list ----------

// Recently played songs, newest first (all devices on the account).
async function recentPlayed(ut: string): Promise<{ id: string; title: string }[]> {
  const res = await apple("/me/recent/played/tracks?types=songs,library-songs&limit=30", ut);
  const out: { id: string; title: string }[] = [];
  // deno-lint-ignore no-explicit-any
  for (const t of res?.data ?? []) {
    const pp = t.attributes?.playParams ?? {};
    const id = t.type === "songs" ? t.id : (pp.catalogId ?? null);
    if (id) out.push({ id: String(id), title: `${t.attributes?.name ?? "Unknown song"} by ${t.attributes?.artistName ?? "unknown artist"}` });
  }
  return out;
}

// What's been played since the last check: everything above the point where the list carries
// on as it was before. Playing an old song again can move it to the top, so look for a run of
// songs still in their old order rather than for one particular song.
const RUN = 5;
function newPlays(cur: string[], prev: string[]): string[] {
  if (!prev.length) return cur;
  for (let i = 0; i < cur.length; i++) {
    let at = -1;
    if (cur.slice(i, i + RUN).every((id) => (at = prev.indexOf(id, at + 1)) !== -1)) return cur.slice(0, i);
  }
  return cur.filter((id) => !prev.includes(id));
}

// Titles vary between releases ("Remastered", "feat." and so on), and someone searching on the
// Apple TV may pick a different release from the one on the list. Same rules as ideas.js.
const norm = (x: unknown) => String(x ?? "").toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
const baseTitle = (t: unknown) => norm(String(t ?? "").replace(/\s*[([][^)\]]*[)\]]/g, "").replace(/\s+-\s+.*$/, ""));
const firstArtist = (a: unknown) => norm(String(a ?? "").split(/\s*(?:,|&| feat\.? | ft\.? | x | and )\s*/i)[0]);
type Named = { title: string; artist: string };
const sameSong = (a: Named, b: Named) => !!baseTitle(a.title) && baseTitle(a.title) === baseTitle(b.title) &&
  (norm(a.artist).includes(firstArtist(b.artist)) || norm(b.artist).includes(firstArtist(a.artist)));

// Songs that have come to the top of the list since the last check count as played now. Ones that
// aren't in the party (queued straight on the Apple TV, say) are added to it, already played.
// Apple gives no play times, so plays from before "Start the night" sit in the snapshot.
async function trackPlays(party: string, ut: string, snapshot: string[] | null, kids: boolean) {
  const recent = await recentPlayed(ut);
  const cur = recent.map((r) => r.id);
  const latest = recent[0]?.title ?? null;
  const fresh = [...new Set(newPlays(cur, snapshot ?? []))];
  let sung = 0, added = 0;
  if (fresh.length) {
    const songs = await activeSongs(party);
    const byTrack = new Map(songs.map((s) => [s.track_id, s]));
    const strangers = fresh.filter((id) => !byTrack.has(`am:${id}`));
    const info = strangers.length ? await catalogSongs(strangers) : new Map<string, Record<string, unknown>>();
    const now = Date.now();
    for (const [i, id] of fresh.entries()) {
      const played_at = new Date(now - i * 1000).toISOString(); // a second apart, to keep the order
      const a = info.get(id);
      const named = a && { title: String(a.name ?? ""), artist: String(a.artistName ?? "") };
      const same = named ? songs.filter((s) => !s.deleted_at && sameSong(s, named)) : [];
      const song = byTrack.get(`am:${id}`) ?? same.find((s) => !s.played_at) ?? same[0];
      if (song) {
        // Deleted songs stay deleted: they may still be in the Apple playlist and get skipped past.
        if (song.deleted_at || song.played_at) continue;
        const { error } = await db.from("songs").update({ played_at }).eq("id", song.id);
        if (error) throw error;
        song.played_at = played_at;
        sung++;
        continue;
      }
      if (!a) continue;
      const blocked = kids && a.contentRating === "explicit";
      const { error } = await db.from("songs").insert({ ...songRow(party, id, a, blocked), played_at });
      if (error && error.code !== "23505") throw error; // 23505: another check just added it
      if (!error && !blocked) added++;
    }
  }
  // Only once they're saved: if Apple or the database fails above, the next check tries again.
  await db.from("parties").update({ apple_recent_snapshot: cur }).eq("id", party);
  return { sung: sung + added, added, latest };
}

// ---------- handler ----------

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "";
  const cors = {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400", // lets browsers skip the permission check on repeat calls
    Vary: "Origin",
  };
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

  let lockedParty: string | null = null;
  let action: unknown = null;
  try {
    const body = await req.json();
    action = body.action;
    const { party: partyId, hostKey, userToken: newUserToken, force, order } = body;

    if (action === "token") return json({ token: await developerToken() });

    if (action === "status") {
      const { data } = await db.from("apple_auth").select("updated_at").eq("id", 1).maybeSingle();
      return json({ connected: !!data, since: data?.updated_at ?? null });
    }

    if (typeof partyId !== "string" || !/^[a-z0-9]{1,16}$/.test(partyId)) return json({ error: "Bad party" }, 400);
    const { data: party } = await db.from("parties").select("id, name, kids, apple_playlist_id, apple_synced_at, apple_tracking_until, apple_recent_snapshot").eq("id", partyId).maybeSingle();
    if (!party) return json({ error: "No such party" }, 404);

    if (action === "connect") {
      if (!(await isHost(partyId, hostKey))) return json({ error: "Host only" }, 403);
      if (typeof newUserToken !== "string" || newUserToken.length < 20 || newUserToken.length > 2000) {
        return json({ error: "Bad token" }, 400);
      }
      await apple("/me/storefront", newUserToken); // check it works before saving
      await db.from("apple_auth").upsert({ id: 1, user_token: newUserToken, updated_at: new Date().toISOString() });
      return json({ connected: true });
    }

    const ut = await userToken();
    if (!ut) return json({ connected: false });

    const tracking = !!party.apple_tracking_until && new Date(party.apple_tracking_until) > new Date();

    if (action === "night") {
      if (!(await isHost(partyId, hostKey))) return json({ error: "Host only" }, 403);
      if (body.on) {
        const snap = (await recentPlayed(ut)).map((r) => r.id);
        const until = new Date(Date.now() + 12 * 3600 * 1000).toISOString();
        await db.from("parties").update({ apple_tracking_until: until, apple_recent_snapshot: snap }).eq("id", partyId);
        return json({ connected: true, trackingUntil: until });
      }
      await db.from("parties").update({ apple_tracking_until: null }).eq("id", partyId);
      return json({ connected: true, trackingUntil: null });
    }

    if (action === "played") {
      if (!tracking) return json({ connected: true, tracking: false });
      const { latest, ...found } = await trackPlays(partyId, ut, party.apple_recent_snapshot, party.kids);
      // What the owner last listened to is only for the host.
      return json({ connected: true, tracking: true, ...found, ...(await isHost(partyId, hostKey) ? { latest } : {}) });
    }

    if (action === "order") {
      if (!party.apple_playlist_id) return json({ connected: true, playlist: null, tracks: [], removed: [] });
      return json(await playlistOrder(partyId, party.apple_playlist_id, ut));
    }

    if (action === "info") {
      const { data: rows } = await db.from("apple_playlist_items").select("playlist_id, created_at")
        .eq("party_id", partyId).order("created_at");
      const ids = [...new Set([...(rows ?? []).map((r) => r.playlist_id), party.apple_playlist_id].filter(Boolean))] as string[];
      const made = new Map<string, string>();
      for (const r of rows ?? []) if (!made.has(r.playlist_id)) made.set(r.playlist_id, r.created_at);
      const found = await Promise.all(ids.map(async (id) => {
        let pl;
        try {
          pl = (await apple(`/me/library/playlists/${id}`, ut))?.data?.[0];
        } catch (e) {
          if (!(e instanceof AppleError && e.status === 404)) throw e;
        }
        if (!pl) return null; // deleted in the Music app
        const current = id === party.apple_playlist_id;
        const tracks = await playlistCatalogIds(id, ut);
        return { id, name: pl.attributes?.name ?? null, current, made: made.get(id) ?? null, count: tracks.length, ...(current ? { tracks } : {}) };
      }));
      const playlists = found.filter((p) => p !== null);
      if (party.apple_playlist_id && !playlists.some((p) => p.current)) {
        // The synced one was deleted in the Music app: forget it, so the site offers a new one.
        await db.from("parties").update({ apple_playlist_id: null, apple_playlist_url: null }).eq("id", partyId);
        return json({ connected: true, playlists, gone: true });
      }
      return json({ connected: true, syncedAt: party.apple_synced_at ?? null, playlists });
    }

    if (action === "sync" || action === "fresh") {
      const isFresh = action === "fresh";
      if (isFresh && !(await isHost(partyId, hostKey))) return json({ error: "Host only" }, 403);
      const { data: got } = await db.rpc("apple_take_lock", { p_party: partyId, p_gap: isFresh || force ? 0 : 15 });
      if (!got) return json({ connected: true, skipped: true, playlist: party.apple_playlist_id });
      lockedParty = partyId;

      let pulled = 0, pushed = 0;
      let playlistId = party.apple_playlist_id as string | null;
      let recreated = false;
      // Deleted in the Music app? Apple reports an empty playlist and a deleted one the same
      // way when reading tracks, so ask for the playlist itself.
      if (playlistId && !isFresh && !(await playlistExists(playlistId, ut))) {
        playlistId = null;
        recreated = true;
      }
      if (isFresh || !playlistId) {
        // A new playlist, in the order the site sends (song ids: taking turns), else as added.
        // Songs already sung are left out, so the new playlist starts with who's next.
        const songs = (await activeSongs(partyId)).filter((s) => !s.deleted_at && !s.played_at);
        const rank = new Map<number, number>((Array.isArray(order) ? order : []).map((id: number, i: number) => [Number(id), i]));
        songs.sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9));
        const ids = songs.map((s) => catalogIdOf(s.track_id)).filter((id): id is string => !!id);
        // Before leaving the old playlist, keep anything added to it on the iPad.
        if (playlistId) pulled = await pullNew(partyId, playlistId, ut, party.kids).catch(() => 0);
        const pl = await newPlaylist(party, ids, ut);
        playlistId = pl.id;
        pushed = ids.length;
        if (pulled) pushed += await pushNew(partyId, playlistId, ut);
      } else {
        pulled = await pullNew(partyId, playlistId, ut, party.kids);
        pushed = await pushNew(partyId, playlistId, ut);
      }
      let sung = 0;
      if (tracking) {
        sung = await trackPlays(partyId, ut, party.apple_recent_snapshot, party.kids).then((r) => r.sung).catch(() => 0);
      }
      await db.from("parties").update({ apple_synced_at: new Date().toISOString(), apple_sync_lock: null }).eq("id", partyId);
      lockedParty = null;
      return json({ connected: true, playlist: playlistId, pulled, pushed, sung, created: isFresh || !party.apple_playlist_id || recreated, recreated });
    }

    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    if (lockedParty) await db.from("parties").update({ apple_sync_lock: null }).eq("id", lockedParty);
    if ((e as Error).message === "not-configured") return json({ error: "not-configured" }, 503);
    if (e instanceof AppleError && (e.status === 401 || e.status === 403)) {
      if (action !== "connect" && e.status === 403) {
        if (!(await signInRejected())) return json({ error: e.message }, 502);
        // The Music User Token expired or was revoked: ask the host to reconnect.
        await db.from("apple_auth").delete().eq("id", 1);
      }
      return json({ connected: false, expired: true, error: e.message }, 200);
    }
    return json({ error: String((e as Error).message ?? e) }, 500);
  }
});
