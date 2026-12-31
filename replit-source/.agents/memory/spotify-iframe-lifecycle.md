---
name: Spotify iframe lifecycle
description: Lifecycle behavior and error isolation for Spotify's embedded player in THE RECORD ROOM.
---

Spotify's iframe controller can replace or detach the DOM element passed to `createController`; do not assume the original mount node remains in the document or use it alone to confirm the iframe loaded. The controller callback can arrive after unmount, and provider teardown may run after the iframe has already removed its node.

When the iframe API enhancement is active, its layer is absolutely positioned and contributes no height to the player frame. Set the frame's explicit height to the same track/album height passed to the API; a `min-height` alone clips album embeds on mobile.

**Why:** a real preview interaction confirmed the official iframe loads while its original `data-testid` mount node is no longer queryable, and close/reopen plus record selection changes need to preserve the room.

**How to apply:** render the official embed URL as the durable player first. If adding iFrame API enhancements, keep them in a separate imperative mount inside a player-only error boundary; never pass a React-owned node to `createController`. Guard initialization, callbacks, and controller teardown, and retain the direct iframe when the API is unavailable or late.
