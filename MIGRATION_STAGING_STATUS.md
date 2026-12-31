# THE RECORD ROOM — GitHub migration staging report

Date: 2026-12-31

## Source archive inspected and imported
- Archive: `record-room-source-2026-12-31.zip`
- SHA-256: `473c6960c38f4366aadd85a7d15f55a25107f8ef71f1f095927ddebc6301caaf`
- ZIP integrity check: passed
- Files imported under `replit-source/`: 244
- Uncompressed size: 1,730,802 bytes
- Source import workflow: https://github.com/vinyldigstore-sketch/vinyl-dig-record-room/actions/runs/52869714402
- Source import result: success.

## Staging verification — completed
- Workflow: https://github.com/vinyldigstore-sketch/vinyl-dig-record-room/actions/runs/52869980821
- Result: success.
- Locked dependency installation: passed (pnpm 10.34.11; 525 packages installed).
- Auth handoff tests: passed, 7/7.
- Workspace TypeScript checks: passed (libraries, 3d-game, api-server, mockup-sandbox, scripts).
- Production Vite build for `@workspace/3d-game`: passed; 669 modules transformed.
- Build emitted a chunk-size warning: `vendor-three` is 752.37 kB minified, above the 500 kB warning threshold. This is a warning, not a build failure.
- No deployment step was included or run.

## Safety boundary
- All migration and verification work described here is on `staging/record-room-replit-source-2026-12-31`.
- Replit production was not changed or redeployed.
- GitHub `main` and GitHub Pages publishing settings were not changed.
- No public deployment or cutover has occurred.

## Remaining review before any deployment
1. Review GitHub Pages base-path and hosting requirements separately from Replit runtime configuration.
2. Review Supabase and Spotify redirect URI / environment-variable requirements.
3. Review the large Three.js bundle and mobile performance implications.
4. Perform browser-level functional checks in a non-production preview, including auth handoff, room loading, media controls, and mobile layout.
5. Do not change production or public publishing until separately approved.

## Deployment configuration review — 2026-12-31
- Existing `.github/workflows/deploy-pages-main.yml` runs only on pushes to `main` (or manual dispatch) and uploads the repository root directly. It does not install dependencies or build `replit-source/artifacts/3d-game`.
- The imported Vite app is rooted at `replit-source/artifacts/3d-game`; its build output is `dist/public`. A future Pages workflow would need to build this directory and publish that output, rather than the repository root.
- Vite requires `PORT` and `BASE_PATH`. The verification build used `BASE_PATH=/`, so a GitHub project-site path such as `/vinyl-dig-record-room/` has not yet been verified.
- The app requires `VITE_SUPABASE_URL` and either `VITE_SUPABASE_ANON_KEY` or `VITE_SUPABASE_PUBLISHABLE_KEY` at build time for Supabase functionality. No production values were copied into this report or added to Git.
- Spotify callback code explicitly accepts Replit preview and the existing Replit production hostname, and constructs `/spotify/callback`. GitHub Pages is not currently an accepted Spotify redirect host. Spotify Dashboard configuration and any GitHub Pages callback design therefore remain unresolved; do not switch hosting before this is addressed.
- The Supabase magic-link handoff route is based on Vite `BASE_URL`; its GitHub Pages subpath behavior needs a dedicated build/route smoke test.
- No browser-level visual or interaction test has yet been run. The successful Actions run proves install, auth unit tests, typechecks, and Vite build only.
- No Pages deployment workflow, Pages settings, main branch, or Replit production deployment was changed during this review.

## GitHub Pages subpath build verification — passed
- Workflow run: https://github.com/vinyldigstore-sketch/vinyl-dig-record-room/actions/runs/52870431182
- Result: success.
- Built with `BASE_PATH=/vinyl-dig-record-room/`.
- Locked dependencies installed successfully (525 packages).
- Production Vite build succeeded (669 modules transformed).
- Generated `dist/public/index.html` verified to reference assets under `/vinyl-dig-record-room/assets/`; no root-relative `/assets/` script path was found.
- This was a build and output-path check only. No browser preview, route fallback, authentication round-trip, or actual GitHub Pages deployment was performed.
- The Three.js bundle warning remains: `vendor-three` is 752.37 kB minified (192.72 kB gzip).
