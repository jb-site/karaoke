// Supabase Edge Function: searches Spotify for guests.
// It keeps the Spotify client secret on the server, so the website never sees it.
// Secrets to set in Supabase: SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET, optional SPOTIFY_MARKET (default GB).

const ALLOWED_ORIGINS = [
  "https://jb-site.github.io",
  "http://localhost:8000",
  "http://127.0.0.1:8000",
];

let cached: { token: string; expires: number } | null = null;

async function getToken(): Promise<string> {
  if (cached && Date.now() < cached.expires) return cached.token;
  const id = Deno.env.get("SPOTIFY_CLIENT_ID");
  const secret = Deno.env.get("SPOTIFY_CLIENT_SECRET");
  if (!id || !secret) throw new Error("Spotify secrets are not set");
  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: "Basic " + btoa(`${id}:${secret}`),
    },
    body: "grant_type=client_credentials",
  });
  if (!res.ok) throw new Error(`Spotify token error ${res.status}`);
  const data = await res.json();
  cached = { token: data.access_token, expires: Date.now() + (data.expires_in - 60) * 1000 };
  return cached.token;
}

// deno-lint-ignore no-explicit-any
function pickImage(images: any[]): string | null {
  if (!images?.length) return null;
  const sorted = [...images].sort((a, b) => (a.width ?? 0) - (b.width ?? 0));
  return (sorted.find((i) => (i.width ?? 0) >= 120) ?? sorted[sorted.length - 1]).url;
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
    new Response(JSON.stringify(body), {
      status,
      headers: { ...cors, "Content-Type": "application/json" },
    });

  try {
    const { q } = await req.json();
    if (typeof q !== "string" || !q.trim() || q.length > 120) {
      return json({ error: "Bad search" }, 400);
    }
    const market = Deno.env.get("SPOTIFY_MARKET") || "GB";
    const url = new URL("https://api.spotify.com/v1/search");
    url.searchParams.set("q", q.trim());
    url.searchParams.set("type", "track");
    url.searchParams.set("limit", "10");
    url.searchParams.set("market", market);

    let res = await fetch(url, { headers: { Authorization: `Bearer ${await getToken()}` } });
    if (res.status === 401) {
      cached = null;
      res = await fetch(url, { headers: { Authorization: `Bearer ${await getToken()}` } });
    }
    if (!res.ok) return json({ error: `Spotify error ${res.status}` }, 502);
    const data = await res.json();
    // deno-lint-ignore no-explicit-any
    const tracks = (data.tracks?.items ?? []).map((t: any) => ({
      id: t.id,
      title: t.name,
      // deno-lint-ignore no-explicit-any
      artist: (t.artists ?? []).map((a: any) => a.name).join(", "),
      album: t.album?.name ?? null,
      year: (t.album?.release_date ?? "").slice(0, 4) || null,
      image: pickImage(t.album?.images),
    }));
    return json({ tracks });
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, 500);
  }
});
