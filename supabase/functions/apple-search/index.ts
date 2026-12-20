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
    // { q } searches; { id } looks up one song (used for previews).
    const { q, id } = await req.json();
    const country = Deno.env.get("APPLE_COUNTRY") || "GB";
    let url: URL;
    let key: string;
    if (id != null) {
      if (!/^\d{1,15}$/.test(String(id))) return json({ error: "Bad id" }, 400);
      key = `${country}:id:${id}`;
      url = new URL("https://itunes.apple.com/lookup");
      url.searchParams.set("id", String(id));
    } else {
      if (typeof q !== "string" || !q.trim() || q.length > 120) {
        return json({ error: "Bad search" }, 400);
      }
      key = `${country}:${q.trim().toLowerCase()}`;
      url = new URL("https://itunes.apple.com/search");
      url.searchParams.set("term", q.trim());
      url.searchParams.set("media", "music");
      url.searchParams.set("entity", "song");
      url.searchParams.set("limit", "10");
    }
    url.searchParams.set("country", country);
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL) return json({ tracks: hit.tracks });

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
      preview: t.previewUrl ?? null, // 30-second clip from Apple, free
    }));
    if (cache.size > 2000) cache.clear();
    cache.set(key, { at: Date.now(), tracks });
    return json({ tracks });
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, 500);
  }
});
