---
name: VINYL DIG project boundary
description: Scope boundary for the VINYL DIG Record Room prototype.
---

THE RECORD ROOM remains an independent app. It may use the shared VINYL-DIG Supabase Auth session to read only the signed-in user's `user_records`, matching published `records`, and `personal_records` rows whose `user_id` matches the signed-in user. Never write/delete Supabase rows or change schema/RLS from THE RECORD ROOM. The normal member UI should show only simple login/logout, sync outcome/count, and brief user-facing errors; keep UUID and technical Supabase diagnostics out of the public view. The local player starts silent and supports only user-selected files; do not add synthesized demo audio. Official Spotify and Apple Music embeds may be used, but external audio must not drive the turntable animation. Do not modify MY RECORD COLLECTION, VIRTUAL RECORD ROOM, WordPress, or the separate existing 3D ROOM.

**Why:** the user authorized read-only, session-scoped collection sync and official music embeds in THE RECORD ROOM, required a minimal public member panel and silence until a local file is selected, and required the other sites and Supabase configuration to remain untouched.

**How to apply:** keep integration changes inside THE RECORD ROOM, use only the existing public Supabase client and active user's UUID as the read filter for both `user_records` and `personal_records`, and leave all other site code, database policies, and audio/visual sync untouched.

**Why:** the user explicitly authorized MY ROOM to read each signed-in user's own `personal_records` and requested refresh while the room remains open.

**How to apply:** keep personal record access read-only, filter the query by the current Supabase session user ID, discard any returned row with a different `user_id`, clear the user's records on logout, and refresh without adding service-role credentials or write access to MY ROOM.
