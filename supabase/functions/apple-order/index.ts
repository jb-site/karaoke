// Supabase Edge Function: the order a party's Apple Music playlist is in right now, for Next up.
// Follows songs moved or deleted in the Music app. Read-only, and separate from apple-music so
// that syncing never depends on it. verify_jwt off, like the others.
//
// POST { party } -> { connected, playlist, tracks, removed }
//   tracks: catalogue ids in playlist order. removed: were in it, since deleted in the Music app.
//
// No secrets of its own: the developer token comes from apple-music's "token" action.

import { createClient } from "jsr:@supabase/supabase-js@2";

const ALLOWED_ORIGINS = ["https://jb-site.github.io", "http://localhost:8000", "http://127.0.0.1:8000"];
const URL_BASE = Deno.env.get("SUPABASE_URL")!;
const db = createClient(URL_BASE, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

let devToken: { token: string; at: number } | null = null;
async function developerToken() {
  if (devToken && Date.now() - devToken.at < 3600_000) return devToken.token;
  const res = await fetch(`${URL_BASE}/functions/v1/apple-music`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "token" }),
  });
  const { token } = await res.json();
  if (!token) throw new Error("No developer token");
  devToken = { token, at: Date.now() };
  return token as string;
}

async function playlistTracks(playlist: string, userToken: string) {
  const headers = { Authorization: `Bearer ${await developerToken()}`, "Music-User-Token": userToken };
  const out: string[] = [];
  for (let offset = 0; offset < 2000; offset += 100) {
    const res = await fetch(`https://api.music.apple.com/v1/me/library/playlists/${playlist}/tracks?limit=100&offset=${offset}`, { headers });
    if (res.status === 404 && offset === 0) return out; // empty or deleted
    if (!res.ok) throw new Error(`Apple said ${res.status}`);
    const page = await res.json();
    for (const t of page?.data ?? []) {
      const pp = t.attributes?.playParams ?? {};
      const id = pp.catalogId ?? pp.purchasedId ?? (/^\d+$/.test(t.id) ? t.id : null);
      if (id) out.push(String(id));
    }
    if (!page?.next) break;
  }
  return out;
}

// Several screens can ask at once, so an answer is shared for a few seconds.
const cache = new Map<string, { at: number; body: unknown }>();

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "";
  const cors = {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
  try {
    const { party } = await req.json();
    if (typeof party !== "string" || !/^[a-z0-9]{1,16}$/.test(party)) return json({ error: "Bad party" }, 400);
    const [{ data: row }, { data: auth }] = await Promise.all([
      db.from("parties").select("apple_playlist_id").eq("id", party).maybeSingle(),
      db.from("apple_auth").select("user_token").eq("id", 1).maybeSingle(),
    ]);
    const playlist = row?.apple_playlist_id as string | undefined;
    if (!playlist) return json({ connected: !!auth, playlist: null, tracks: [], removed: [] });
    if (!auth) return json({ connected: false });
    const hit = cache.get(playlist);
    if (hit && Date.now() - hit.at < 8000) return json(hit.body);
    const [tracks, known] = await Promise.all([
      playlistTracks(playlist, auth.user_token),
      db.from("apple_playlist_items").select("catalog_id").eq("party_id", party).eq("playlist_id", playlist),
    ]);
    if (known.error) throw known.error;
    const here = new Set(tracks);
    const removed = [...new Set((known.data ?? []).map((r) => r.catalog_id as string))].filter((id) => !here.has(id));
    const body = { connected: true, playlist, tracks, removed };
    cache.set(playlist, { at: Date.now(), body });
    return json(body);
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, 500);
  }
});
