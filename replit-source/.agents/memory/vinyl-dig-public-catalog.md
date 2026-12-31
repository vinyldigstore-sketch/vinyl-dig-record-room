---
name: VINYL DIG public catalog
description: Source and access boundary for THE RECORD ROOM's public record catalog.
---

The user identified Supabase project `jogisbfsyjeqxduaebhy` as the current VINYL-DIG source of truth. Its public catalog is `public.records`; the user confirmed an anon/authenticated SELECT policy named `Public can view published records` that restricts reads to `is_published=true`. The confirmed catalog fields include `id`, `artist`, `album`, `genre`, `article_slug`, `article_url`, `cover_image_url`, `is_published`, `spotify_id`, and `spotify_type`. Do not assume a `release_year` column exists.

**Why:** the user explicitly specified the existing public-catalog source and policy and said no new table or RLS change is needed.

**How to apply:** use a public-key-only client for `records` reads across signed-in and signed-out states; anonymous catalog reads must never query `user_records` or `personal_records`. Keep private records behind the existing signed-in, user-scoped path.
