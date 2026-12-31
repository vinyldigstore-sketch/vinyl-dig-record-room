---
name: TypeScript source verification
description: Testing TypeScript exports directly in the Vite workspace.
---

Node 24's native TypeScript type stripping does not resolve extensionless local imports in the app's TypeScript modules. Vite's `ssrLoadModule` resolves these source imports when direct pure-function verification is needed.

**Why:** The app's browser-oriented TypeScript source uses extensionless imports, while Node's native loader expects resolvable file extensions.

**How to apply:** Run the check from the artifact package context, load the Vite config with the artifact's `PORT` and `BASE_PATH`, then call `server.ssrLoadModule` for the source module and close the Vite server afterward.
