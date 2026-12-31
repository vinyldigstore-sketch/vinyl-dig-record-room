---
name: Spotify streaming boundaries
description: Product and security boundaries for Spotify OAuth and browser streaming in THE RECORD ROOM.
---

Keep Spotify OAuth state and tokens separate from Supabase authentication and its data; do not send Spotify tokens to Supabase or unrelated services. Never put a Spotify Client Secret in browser code. A mounted record rotates only while actual playback is confirmed; pause, stop, end, error, and logout stop rotation. Do not infer playback from account connection alone. A direct Spotify iframe that provides no playback events cannot be treated as synchronized. Keep streaming UI clearly personal/non-commercial and do not imply that commercial streaming use is allowed.

Never automatically attach a Spotify catalog search result to a record. Use its article embed first, then a validated saved link; when neither exists, offer Spotify search and require explicit user selection of a confident catalog match.

**Why:** The user first asked for rotation whenever a record is mounted, then explicitly replaced that behavior with rotation synchronized to actual Spotify or Apple Music playback.

**How to apply:** Keep the record mounted independently of playback, but animate only the disc while a supported player reports active playback. Treat an iframe without usable playback events as unknown, not playing. Preserve PKCE and official-provider fallbacks.

**Why:** The user asked to remove the visible Spotify usage-conditions section while keeping the underlying usage limitations unchanged.

**Why:** The user requires Spotify matches to remain user-confirmed so similar titles or artists are not incorrectly linked to collection records.

Keep the normal Spotify panel compact: show connection state, connect/logout, device readiness, track selection, and playback controls; hide Redirect URI/dashboard setup and OAuth implementation details. Keep auth configuration internal and errors brief.

**Why:** The user requested a simpler public panel while preserving Spotify connection and playback behavior.

**How to apply:** Do not render Redirect URI values or copy controls in the public panel. Keep required OAuth logic and settings unchanged.
