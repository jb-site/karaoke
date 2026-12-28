# Karaoke Night

A shared karaoke playlist. guests open a link, enter their name, search Apple Music and add songs.
Everyone sees who picked each song. The host turns the list into a Spotify playlist with one tap.

- **Site:** static files on GitHub Pages (`index.html`, `app.js`, `style.css`, `config.js`)
- **Shared list:** Supabase database with live updates (`supabase/schema.sql`)
- **Search:** guests search Apple Music via `supabase/functions/apple-search` (Apple's free iTunes Search API, no key; the Apple Music API takes over when iTunes refuses). Each song is matched to Spotify via `supabase/functions/spotify-search`, which keeps the Spotify secret off the website. Song titles link to Apple Music.
- **Playlist:** the host logs in to Spotify in the browser (PKCE, no secret) and the app creates or updates a private playlist

- **Apple Music:** `supabase/functions/apple-music` keeps one playlist per party in the owner's Apple Music library (MusicKit). New songs are added as they come in; songs added to that playlist on the iPad are pulled back into the list (as "Apple Music"; anyone can then pick who added each one). Apple can't reorder or remove tracks, so **Make a fresh playlist** builds a new one in the current order. Secrets: `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` (whole .p8). Migration 013.
- **Need ideas?:** the **Apple Sing** tab lets guests browse Apple Music's own karaoke ("Sing") playlists and add songs from them; the ones shown are `SING_PLAYLISTS` in `supabase/functions/apple-ideas`. **Like tonight's songs** suggests half from `ideas.js` (our hand-tagged list) and half from top songs by artists similar to those on the list. Same Apple secrets; developer token only.
- **Kids:** people can be ticked as **Kid** in their profile or in Manage users (`people.kid`, migration 018). "Who are you?" shows adults first on the adults' side and kids first on the kids' side, with a button to see the others. New names typed on the kids' side are ticked for them.
- **Kids' parties:** tick **Kids' party** when starting one (`parties.kids`, migration 017). Search leaves out songs Apple marks as explicit (and the "clean" versions of them), ideas come only from the hand-picked list in `kids.js`, and guests get simpler screens. The party link opens those screens directly; The plain address asks Adults or Kids; `?kids` is a front page with only kids' parties, `?adults` the main one. The owner gets the full page; `&view=kids` or `&view=full` switches. Explicit songs added in Apple Music go straight to **Deleted**.

- **Test events and people:** any party or person with a word starting "test" in the name is hidden from everyone but the owner (and party links say "Party not found"). In **Manage users**, **Try as** shows the site as a test person, with guest powers only; **Switch** goes back. Hidden on the site, not locked in the database. Test people get their own colours and avatars, so guests' choices aren't used up (migration 019).

- **Reusing a playlist:** a new party can start with the songs from an old one, picked on the new party form or with **Reuse this playlist** under a party's list (host only). Songs keep who added them, who sings them and their order, and start unsung with no scores. Deleted songs, and songs Apple Music played that nobody chose, are left out. The old party isn't changed and the new one gets its own Apple playlist. A kids' party can only reuse a kids' party. Migration 020.

## How it works

1. Open the site and start a party. You get a guest link and a private host link.
2. Share the guest link. Guests add songs with their name.
3. Guests can delete songs they added or are singing; the host can delete any. Deleted songs sit in a collapsed **Deleted** section where anyone can restore them. With the host link you press **Create Spotify playlist**. Press it again later to update it.
4. The playlist description lists who requested each song.
5. After **Start the night** (Apple Music panel), songs that play in the owner's Apple Music account move to **Played**, under the playlist, latest first. Ones that aren't on the playlist are added there too, whichever device played them. The site checks every 30 seconds while a party page is open; **Get latest played** checks straight away. **+ Playlist** moves one of those to the songs still to sing. Apple gives no play times, so songs skipped after a few seconds count as played too.
6. The **Next up** tab shows whose turn is next, large enough to read across a room. One turn each: people who haven't sung yet, then whoever sang longest ago (`turnsFor` in `nextup.js`). The host can move singers, sit them out, or spin for who's next. Each singer brings a song: their next one on the playlist, one from a spin, or one the host picks. The host can also pick a song that's already been sung: it goes on the list again as its own row (`sing_again`, migration 023), so the first singer and score stay. The next three are cards in a row; under them a table has everyone's singer and song, and the host can change either. Changes are kept in `parties.next_plan` (migration 022) and the songs go to the front of Taking turns. The site can't reorder an Apple playlist, so its order has to be set by hand in the Music app. Songs taken out of the playlist there aren't offered as someone's next (`apple-order` edge function, read every 15 seconds). Add `#next` to a party link to open straight on this tab. It keeps the screen awake where the browser allows.
7. Once a song is marked as sung, a **Scores** tab appears. There, anyone who didn't sing it can rate it from Ouch to Legend (1 to 5), and **Sung by** can be changed to one person or several. The scoreboard shows the best performer (average of their songs) and best performance, ranks both, and tapping a row shows the spread of scores. Migration 016.

## Setup

### Spotify
App at developer.spotify.com with redirect URI `https://jb-site.github.io/karaoke/` and Web API enabled.
Spotify dev mode needs Premium and allows 5 logged-in users; only the host logs in.

### Supabase (free)
1. Create a project at supabase.com.
2. **SQL Editor → New query**: paste `supabase/schema.sql`, click **Run**.
3. **Edge Functions → Deploy a new function → Via editor**: name it `spotify-search`, paste
   `supabase/functions/spotify-search/index.ts`, deploy. In the function's settings turn **off**
   "Verify JWT" (the site uses a publishable key, which isn't a JWT).
4. **Edge Functions → Secrets**: add `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET`
   (optional `SPOTIFY_MARKET`, default `GB`).
5. **Project Settings → API Keys**: copy the Project URL and the publishable key into `config.js`.

Free Supabase projects pause after a week with no use. Open the dashboard and click Restore before a party if so.

### GitHub Pages
Repo `jb-site/karaoke` (public). **Settings → Pages → Deploy from a branch → main / (root)**.

## Local testing
`python3 -m http.server 8000` and open http://127.0.0.1:8000 (the few lines of text at the top are for GitHub Pages and don't show on the live site). Spotify login only works on the real URL
unless you add `http://127.0.0.1:8000/` as a second redirect URI and change `REDIRECT_URI` in `config.js`.
