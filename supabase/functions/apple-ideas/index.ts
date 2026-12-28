// Supabase Edge Function: song ideas from the Apple Music catalogue, for "Need ideas?".
//
// Actions (POST JSON { action, ... }):
//   vibe  { vibe }   -> { tracks }  songs from Apple Music's own karaoke playlists for that vibe
//   sing  {}         -> { groups: [{ name, playlists: [{ id, name, image }] }] }  Apple Music's Sing
//                      playlists, for guests to browse
//   songs { id }     -> { tracks }  the songs in one of those playlists, in Apple's order
//   like  { ids }    -> { items: [{ track, because }] }  top songs by artists similar to the
//                      artists of these catalogue song ids; because = the id it came from
//   find  { term }   -> { playlists }  catalogue playlists for a search (for choosing vibes)
//
// Uses the developer token only (no user token). Results are cached for a day.
// Secrets: APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY, optional APPLE_COUNTRY (default gb).

const ALLOWED_ORIGINS = [
  "https://jb-site.github.io",
  "http://localhost:8000",
  "http://127.0.0.1:8000",
];
const API = "https://api.music.apple.com/v1";
const SF = (Deno.env.get("APPLE_COUNTRY") || "gb").toLowerCase();
const DAY = 24 * 3600 * 1000;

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

// ---------- Apple Music catalogue ----------

const cache = new Map<string, { at: number; value: unknown }>();
async function cached<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < DAY) return hit.value as T;
  const value = await fn();
  if (cache.size > 3000) cache.clear();
  cache.set(key, { at: Date.now(), value });
  return value;
}

async function apple(path: string) {
  const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${await developerToken()}` } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Apple said ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return await res.json();
}

// The same shape as apple-search returns.
// deno-lint-ignore no-explicit-any
const toTrack = (s: any) => {
  const a = s?.attributes;
  if (!a || s.type !== "songs") return null;
  return {
    id: `am:${s.id}`,
    title: a.name,
    artist: a.artistName,
    album: a.albumName ?? null,
    year: (a.releaseDate ?? "").slice(0, 4) || null,
    image: a.artwork?.url ? String(a.artwork.url).replace("{w}", "300").replace("{h}", "300") : null,
    preview: a.previews?.[0]?.url ?? null,
  };
};

// Apple Music's own karaoke ("Sing") playlists for each vibe, found with the find action.
const VIBE_PLAYLISTS: Record<string, string[]> = {
  crowd: ["pl.9512e02d8df94ac5ac6ea89ca2b34b8e", "pl.970a2c64f78d4899a23e014208944557"], // Crowd-Pleasers, Sing the Hits
  belter: ["pl.204c99e7576e4dcbb55b706485e7f6e8"], // Songs for Pros
  duet: ["pl.85c09a586a2349a882e7e0223bb4bb34"], // Iconic Duets
  cheese: ["pl.2970daf76b844291b3493f04eec9a533", "pl.c7224a49d34948fab3ee89f81dfad284"], // Sing: Pop, Selfie Sing
  rock: ["pl.fd8febae00c640578d64acd144702ff5", "pl.cef51bb331854e8d87b78f8651c7e3a0"], // Sing: Rock, Sing: Classic Rock
  ballad: ["pl.9281896b8ae443d6b9ac20a734961720"], // Ballads
  disco: ["pl.59f2ec550fdb4c62a5f102dd6d0a26af", "pl.d7de2997e1aa429f8d9ead088ef0591c"], // Sing: Dance, Sing: Soul/Funk
  easy: ["pl.c8f94ae511504792bd77c4bbcf72077f", "pl.d80313375e044a5ebb18cc532e7212aa"], // Songs for Beginners, Family Favourites
  indie: ["pl.cf577a60cd4d481c946f202211c5c708", "pl.115f3159d12846f3a9e82222b6ac7620"], // Sing: Alternative, Sing: Indie
  musicals: ["pl.96191da90be14d44af792b54bfcaba7a"], // Disney Sing-Alongs
  rap: ["pl.ae4e3f1c139b44e7a6bf0423eea849fa", "pl.fb55c90e0338476b9a1759198aaa5a62"], // Sing: Hip-Hop, Sing: R&B
  xmas: ["pl.2c57ea89334441d78f043ed24fdaca3b"], // Festive Favourites
};

// The Sing playlists guests can browse, in the order they show. Found with the find action.
const SING_PLAYLISTS: [string, string[]][] = [
  ["Made to sing", [
    "pl.970a2c64f78d4899a23e014208944557", // Sing the Hits
    "pl.9512e02d8df94ac5ac6ea89ca2b34b8e", // Crowd-Pleasers
    "pl.c8f94ae511504792bd77c4bbcf72077f", // Songs for Beginners
    "pl.492f8fd1fc0545bea9725fa0304c91ec", // Epic Choruses
    "pl.d80313375e044a5ebb18cc532e7212aa", // Family Favourites
    "pl.986e7175c2984c2285b5131dac58bf44", // Classic Love Songs
    "pl.85c09a586a2349a882e7e0223bb4bb34", // Iconic Duets
    "pl.9281896b8ae443d6b9ac20a734961720", // Ballads
    "pl.204c99e7576e4dcbb55b706485e7f6e8", // Songs for Pros
    "pl.c7224a49d34948fab3ee89f81dfad284", // Selfie Sing
    "pl.96191da90be14d44af792b54bfcaba7a", // Disney Sing-Alongs
    "pl.cc6f5cd6ed56431d8128126e51d2abbe", // Top 100 2026
    "pl.2c57ea89334441d78f043ed24fdaca3b", // Festive Favourites
  ]],
  ["By decade", [
    "pl.32deef8ac2f74c129041283c0c3b498c", // ’60s
    "pl.14cccbd7945044e5951e4641ffcd7a0b", // ’70s
    "pl.c348b4ec509a48f4bf788be41d2f5ceb", // ’80s
    "pl.54717216e8a845fc92fffd39dc70f525", // ’90s
    "pl.6cda67fec90847768896b938c8e888d2", // 2000s
    "pl.44b3de3fc59149a1993091cb81e34cde", // 2010s
    "pl.a9c434d1933a40da8043fb17a4633e21", // 2020s
  ]],
  ["By style", [
    "pl.2970daf76b844291b3493f04eec9a533", // Pop
    "pl.fd8febae00c640578d64acd144702ff5", // Rock
    "pl.cef51bb331854e8d87b78f8651c7e3a0", // Classic Rock
    "pl.59f2ec550fdb4c62a5f102dd6d0a26af", // Dance
    "pl.d7de2997e1aa429f8d9ead088ef0591c", // Soul/Funk
    "pl.115f3159d12846f3a9e82222b6ac7620", // Indie
    "pl.cf577a60cd4d481c946f202211c5c708", // Alternative
    "pl.fb55c90e0338476b9a1759198aaa5a62", // R&B
    "pl.ae4e3f1c139b44e7a6bf0423eea849fa", // Hip-Hop
    "pl.9e2e3b6b2f394e8fb14e41a1920e311a", // Country
    "pl.a3834d8c6606446d8e3c6f6c197292d9", // Eurovision
    "pl.453b8be454a641d392e5117060a11ae0", // Pride
    "pl.e095966b9dde4e50bd5309ebb5dbfce7", // Summertime Sounds
    "pl.eedcf6c827634111bc74c594a9611035", // K-Pop
    "pl.940a3f7d05e943a9a4b156832f113b56", // Latin
    "pl.0d55d699af3248c49479e9d5c674f6e2", // Vocal Pop/Jazz
    "pl.485e685ff54b4fb491d1e910b7a34660", // Hard Rock
    "pl.13af5e98f5204bf7a50b65f7256ad49d", // Metal
  ]],
  ["By artist", [
    "pl.8271664f609e49d088b11cabbcfde458", // Queen
    "pl.92311f71afb24b2aaa441c99b709feae", // Taylor Swift
    "pl.7a7d3ee3620548f5b621eedfc5f1e0b9", // Michael Jackson
    "pl.905f2f44d13d4104bcec8038597446ec", // Whitney Houston
    "pl.95bd297350374f32b0cecc94c11e6e6c", // Madonna
    "pl.10befd3201f74891bed7ec061dbdc8c5", // Lady Gaga
    "pl.d3753090f20343e58ab621c0a8be1aaa", // Ed Sheeran
    "pl.ea88a829da5b40d1bc38ac12fa410bf3", // Beyoncé
    "pl.4054312e9c304912b28bf7067078fee3", // Bruno Mars
    "pl.3550fcd0e48b4d7b9fde04c399a6b163", // Katy Perry
    "pl.660772b95ad34ce4b0eb53b31412410a", // Coldplay
    "pl.b0d76ec6398e43dca295e7c8ed09abbf", // Harry Styles
    "pl.4da45612448c4bf1aa130571fecbd832", // Miley Cyrus
    "pl.4dadcb950e244440aaaf8d8b098cdf46", // Billie Eilish
    "pl.19e49de80efa45d28632dc6fca94f147", // Sabrina Carpenter
    "pl.7867b8acbafd4dd9b87da62e95e3d065", // Benson Boone
    "pl.a4e42e0da3d048dbac8926ae0a2d2c12", // Bob Marley & The Wailers
    "pl.ed86e464859043b49f7ac781242bdd2b", // USHER
  ]],
];

// The group already says what kind of playlist it is: "Sing: Pop" -> "Pop", "Queen: Sing" -> "Queen".
const shortName = (name: string) => name.replace(/^Sing:\s*/, "").replace(/:\s*Sing$/, "");

async function singPlaylists() {
  return await cached("sing", async () => {
    const ids = SING_PLAYLISTS.flatMap(([, list]) => list);
    const batches = [];
    for (let i = 0; i < ids.length; i += 25) batches.push(ids.slice(i, i + 25));
    const found = await Promise.all(batches.map((b) => apple(`/catalog/${SF}/playlists?ids=${b.join()}`)));
    // deno-lint-ignore no-explicit-any
    const byId = new Map(found.flatMap((r) => r?.data ?? []).map((p: any) => [p.id, p.attributes]));
    // A playlist Apple has dropped is left out.
    return SING_PLAYLISTS.map(([name, list]) => ({
      name,
      playlists: list.filter((id) => byId.get(id)?.name).map((id) => {
        const a = byId.get(id);
        return { id, name: shortName(a.name), image: a.artwork?.url ? String(a.artwork.url).replace("{w}", "300").replace("{h}", "300") : null };
      }),
    })).filter((g) => g.playlists.length);
  });
}

// deno-lint-ignore no-explicit-any
async function findPlaylists(term: string): Promise<any[]> {
  return await cached(`find:${term}`, async () => {
    const r = await apple(`/catalog/${SF}/search?types=playlists&limit=25&term=${encodeURIComponent(term)}`);
    // deno-lint-ignore no-explicit-any
    return (r?.results?.playlists?.data ?? []).map((p: any) => ({
      id: p.id, name: p.attributes?.name, curator: p.attributes?.curatorName, type: p.attributes?.playlistType,
    }));
  });
}

async function playlistTracks(id: string) {
  return await cached(`pl:${id}`, async () => {
    const out = [];
    for (let offset = 0; offset < 300; offset += 100) {
      const r = await apple(`/catalog/${SF}/playlists/${id}/tracks?limit=100&offset=${offset}`);
      out.push(...(r?.data ?? []).map(toTrack).filter(Boolean));
      if (!r?.next) break;
    }
    return out;
  });
}

async function vibeTracks(vibe: string) {
  const lists = VIBE_PLAYLISTS[vibe] ?? [];
  const tracks = (await Promise.all(lists.map((id) => playlistTracks(id).catch(() => [])))).flat();
  // deno-lint-ignore no-explicit-any
  return [...new Map(tracks.map((t: any) => [t.id, t])).values()];
}

// Similar artists' top songs, for songs already on the list.
async function artistOf(songId: string): Promise<string | null> {
  return await cached(`artist:${songId}`, async () => {
    const r = await apple(`/catalog/${SF}/songs/${songId}?include=artists`);
    return r?.data?.[0]?.relationships?.artists?.data?.[0]?.id ?? null;
  });
}
async function similarArtists(artistId: string): Promise<string[]> {
  return await cached(`similar:${artistId}`, async () => {
    const r = await apple(`/catalog/${SF}/artists/${artistId}/view/similar-artists?limit=6`);
    // deno-lint-ignore no-explicit-any
    return (r?.data ?? []).map((a: any) => a.id);
  });
}
async function topSongs(artistId: string) {
  return await cached(`top:${artistId}`, async () => {
    const r = await apple(`/catalog/${SF}/artists/${artistId}/view/top-songs?limit=5`);
    return (r?.data ?? []).map(toTrack).filter(Boolean);
  });
}

async function likeThese(ids: string[], problems: string[]) {
  const items: { track: unknown; because: string }[] = [];
  const note = (e: unknown) => { problems.push(String((e as Error).message ?? e).slice(0, 200)); return null; };
  await Promise.all(ids.map(async (id) => {
    const artist = await artistOf(id).catch(note);
    if (!artist) return;
    const similar = ((await similarArtists(artist).catch(note)) ?? []).slice(0, 5);
    const songs = await Promise.all(similar.map((a) => topSongs(a).catch(() => [])));
    // A couple of top songs from each similar artist.
    for (const list of songs) for (const track of list.slice(0, 3)) items.push({ track, because: `am:${id}` });
  }));
  return items;
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "";
  const cors = {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

  try {
    const { action, vibe, ids, term, id } = await req.json();
    if (action === "vibe") {
      if (typeof vibe !== "string" || !VIBE_PLAYLISTS[vibe]) return json({ error: "Bad vibe" }, 400);
      return json({ tracks: await vibeTracks(vibe) });
    }
    if (action === "sing") return json({ groups: await singPlaylists() });
    if (action === "songs") {
      if (!SING_PLAYLISTS.some(([, list]) => list.includes(id))) return json({ error: "Bad playlist" }, 400);
      return json({ tracks: await playlistTracks(id) });
    }
    if (action === "like") {
      const clean = (Array.isArray(ids) ? ids : []).map(String).filter((x) => /^\d{1,15}$/.test(x)).slice(0, 8);
      const problems: string[] = [];
      const items = await likeThese(clean, problems);
      return json({ items, ...(problems.length ? { problems: problems.slice(0, 3) } : {}) });
    }
    if (action === "find") {
      if (typeof term !== "string" || !term.trim() || term.length > 80) return json({ error: "Bad term" }, 400);
      return json({ playlists: await findPlaylists(term.trim()) });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    if ((e as Error).message === "not-configured") return json({ error: "not-configured" }, 503);
    return json({ error: String((e as Error).message ?? e) }, 500);
  }
});
