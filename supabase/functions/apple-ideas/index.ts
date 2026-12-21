// Supabase Edge Function: song ideas from the Apple Music catalogue, for "Need ideas?".
//
// Actions (POST JSON { action, ... }):
//   vibe  { vibe }   -> { tracks }  songs from Apple Music's own karaoke playlists for that vibe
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
  easy: ["pl.d80313375e044a5ebb18cc532e7212aa"], // Family Favourites
  indie: ["pl.cf577a60cd4d481c946f202211c5c708", "pl.115f3159d12846f3a9e82222b6ac7620"], // Sing: Alternative, Sing: Indie
  musicals: ["pl.96191da90be14d44af792b54bfcaba7a"], // Disney Sing-Alongs
  rap: ["pl.ae4e3f1c139b44e7a6bf0423eea849fa", "pl.fb55c90e0338476b9a1759198aaa5a62"], // Sing: Hip-Hop, Sing: R&B
  xmas: ["pl.2c57ea89334441d78f043ed24fdaca3b"], // Festive Favourites
};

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
    const { action, vibe, ids, term } = await req.json();
    if (action === "vibe") {
      if (typeof vibe !== "string" || !VIBE_PLAYLISTS[vibe]) return json({ error: "Bad vibe" }, 400);
      return json({ tracks: await vibeTracks(vibe) });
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
