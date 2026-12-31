---
name: WordPress article Spotify embeds
description: Safe way to read Spotify embeds from VINYL DIG's public WordPress articles.
---

For the tested public article, browser `fetch` of the page HTML was blocked by CORS, while `https://vinyldigstore.com/wp-json/wp/v2/posts?slug=...&_fields=slug,content` returned public article content with CORS allowed. Its rendered content contained one official Spotify album iframe.

**Why:** article pages are meant for navigation, not cross-origin JavaScript access; the public WordPress REST API is the supported machine-readable path and avoids requiring a server relay for this site.

**How to apply:** obtain `article_url` and `article_slug` only from published Supabase `records`, restrict requests to the fixed VINYL DIG WordPress host and REST route, omit credentials, verify redirect origin/content type/body limits, and parse Spotify URLs from `content.rendered` without executing HTML or scripts. Recheck CORS and endpoint behavior if the WordPress host or API changes.
