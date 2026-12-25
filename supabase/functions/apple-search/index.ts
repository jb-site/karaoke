// Supabase Edge Function: searches the Apple Music catalogue for guests.
// Uses Apple's free iTunes Search API (no key). Results are cached briefly,
// because Apple allows only about 20 searches a minute. When it refuses (a busy party),
// the same search goes to the Apple Music API instead, which allows far more.
// Optional secrets: APPLE_COUNTRY (default GB); APPLE_TEAM_ID, APPLE_KEY_ID and
// APPLE_PRIVATE_KEY for the backup.

const ALLOWED_ORIGINS = [
  "https://jb-site.github.io",
  "http://localhost:8000",
  "http://127.0.0.1:8000",
];

const cache = new Map<string, { at: number; tracks: unknown[] }>();
const TTL = 6 * 60 * 60 * 1000;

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

// ---------- the two searches: same songs, same ids, same shape ----------

// clean = for a kids' party: leave out songs Apple marks as explicit, and the "clean" versions
// of explicit songs too. Those only mute the swearing; the song is still about the same thing.
const LIMIT = 10;

async function viaItunes(country: string, q: string | null, id: string | null, clean: boolean) {
  const url = new URL(`https://itunes.apple.com/${id ? "lookup" : "search"}`);
  if (id) url.searchParams.set("id", id);
  else {
    url.searchParams.set("term", q!);
    url.searchParams.set("media", "music");
    url.searchParams.set("entity", "song");
    // Ask for spares, so dropping explicit ones still leaves a full list.
    url.searchParams.set("limit", String(clean ? 50 : LIMIT));
  }
  url.searchParams.set("country", country);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Apple error ${res.status}`);
  const data = await res.json();
  // deno-lint-ignore no-explicit-any
  return (data.results ?? []).filter((t: any) => t.kind === "song" && t.trackId).map((t: any) => ({
    id: `am:${t.trackId}`,
    title: t.trackName,
    artist: t.artistName,
    album: t.collectionName ?? null,
    year: (t.releaseDate ?? "").slice(0, 4) || null,
    image: t.artworkUrl100 ? String(t.artworkUrl100).replace("100x100bb", "300x300bb") : null,
    preview: t.previewUrl ?? null, // 30-second clip from Apple, free
    explicit: t.trackExplicitness === "explicit" || t.trackExplicitness === "cleaned",
  }));
}

async function viaAppleMusic(country: string, q: string | null, id: string | null, clean: boolean) {
  const base = `https://api.music.apple.com/v1/catalog/${country.toLowerCase()}`;
  const res = await fetch(
    id ? `${base}/songs/${id}` : `${base}/search?types=songs&limit=${clean ? 25 : LIMIT}&term=${encodeURIComponent(q!)}`,
    { headers: { Authorization: `Bearer ${await developerToken()}` } },
  );
  if (id && res.status === 404) return []; // no such song
  if (!res.ok) throw new Error(`Apple Music error ${res.status}`);
  const data = await res.json();
  // deno-lint-ignore no-explicit-any
  return ((id ? data.data : data.results?.songs?.data) ?? []).filter((s: any) => s.attributes).map((s: any) => ({
    id: `am:${s.id}`,
    title: s.attributes.name,
    artist: s.attributes.artistName,
    album: s.attributes.albumName ?? null,
    year: (s.attributes.releaseDate ?? "").slice(0, 4) || null,
    image: s.attributes.artwork?.url ? String(s.attributes.artwork.url).replace("{w}", "300").replace("{h}", "300") : null,
    preview: s.attributes.previews?.[0]?.url ?? null,
    explicit: !!s.attributes.contentRating, // "explicit" or "clean"; ordinary songs have none
  }));
}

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
    new Response(JSON.stringify(body), {
      status,
      headers: { ...cors, "Content-Type": "application/json" },
    });

  try {
    // { q } searches; { q, clean: true } leaves out explicit songs (kids' parties);
    // { id } looks up one song (used for previews).
    const { q, id, clean: wantClean } = await req.json();
    const clean = wantClean === true && id == null;
    const country = Deno.env.get("APPLE_COUNTRY") || "GB";
    let key: string;
    if (id != null) {
      if (!/^\d{1,15}$/.test(String(id))) return json({ error: "Bad id" }, 400);
      key = `${country}:id:${id}`;
    } else {
      if (typeof q !== "string" || !q.trim() || q.length > 120) {
        return json({ error: "Bad search" }, 400);
      }
      key = `${country}:${clean ? "clean:" : ""}${q.trim().toLowerCase()}`;
    }
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL) return json({ tracks: hit.tracks });

    const args = [country, id != null ? null : q.trim(), id != null ? String(id) : null, clean] as const;
    let tracks: { explicit: boolean }[];
    try {
      tracks = await viaItunes(...args);
    } catch (e) {
      console.warn(`iTunes search failed, using Apple Music: ${(e as Error).message}`);
      try {
        tracks = await viaAppleMusic(...args);
      } catch (e2) {
        return json({ error: String((e2 as Error).message ?? e2) }, 502);
      }
    }
    if (clean) tracks = tracks.filter((t) => !t.explicit).slice(0, LIMIT);
    if (cache.size > 2000) cache.clear();
    cache.set(key, { at: Date.now(), tracks });
    return json({ tracks });
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, 500);
  }
});
