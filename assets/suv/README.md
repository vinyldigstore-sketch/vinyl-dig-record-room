# SUV roundabout assets

Upload the two GLB files from the supplied `character_1anims(1).zip` here:

- `character.glb` — rigged driver model; includes the `Drive SUV` animation.
- `character_suv_driver.glb` — fitted SUV prop; includes the matching `Drive SUV` animation.

Keep both models' transforms aligned: the source README states that they share the same origin and that their matching clips should be played together. Source convention: +Y up, character faces +Z, GLB units are metres.

The source ZIP also contains `character.params.json`, `character.rig.json`, `README.txt`, and `LICENSE.txt`. Preserve those source files with the model assets if the complete export is archived.

The public/main branch is intentionally unchanged. Do not merge this branch until both GLB files are present and the model, animation, scale, and full roundabout loop have been verified in the browser.

The source license file describes the character assets as CC0, but its listed animation examples do not explicitly name `Drive SUV`; verify the animation's separate terms before public distribution.
