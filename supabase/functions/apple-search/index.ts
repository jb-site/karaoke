// Supabase Edge Function: searches the Apple Music catalogue for guests.
// Uses Apple's free iTunes Search API (no key). Results are cached briefly,
// because Apple allows only about 20 searches a minute.
// Optional secret: APPLE_COUNTRY (default GB).

const ALLOWED_ORIGINS = [
  "https://jb-site.github.io",
  "http://localhost:8000",
  "http://127.0.0.1:8000",
];

const cache = new Map<string, { at: number; tracks: unknown[] }>();
const TTL = 6 * 60 * 60 * 1000;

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
    new Response(JSON.stringify(body), {
      status,
      headers: { ...cors, "Content-Type": "application/json" },
    });

  try {
    const { q } = await req.json();
    if (typeof q !== "string" || !q.trim() || q.length > 120) {
      return json({ error: "Bad search" }, 400);
    }
    const country = Deno.env.get("APPLE_COUNTRY") || "GB";
    const key = `${country}:${q.trim().toLowerCase()}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL) return json({ tracks: hit.tracks });

    const url = new URL("https://itunes.apple.com/search");
    url.searchParams.set("term", q.trim());
    url.searchParams.set("media", "music");
    url.searchParams.set("entity", "song");
    url.searchParams.set("limit", "10");
    url.searchParams.set("country", country);
    const res = await fetch(url);
    if (!res.ok) return json({ error: `Apple error ${res.status}` }, 502);
    const data = await res.json();
    // deno-lint-ignore no-explicit-any
    const tracks = (data.results ?? []).filter((t: any) => t.kind === "song" && t.trackId).map((t: any) => ({
      id: `am:${t.trackId}`,
      title: t.trackName,
      artist: t.artistName,
      album: t.collectionName ?? null,
      year: (t.releaseDate ?? "").slice(0, 4) || null,
      image: t.artworkUrl100 ? String(t.artworkUrl100).replace("100x100bb", "300x300bb") : null,
    }));
    if (cache.size > 2000) cache.clear();
    cache.set(key, { at: Date.now(), tracks });
    return json({ tracks });
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, 500);
  }
});
