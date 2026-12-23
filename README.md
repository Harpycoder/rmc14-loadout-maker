# RMC14 Loadout Maker

Build and share marine loadouts for RMC14. This unofficial browser tool covers 23 squad and shipboard roles aboard the USS Almayer. Equip gear, pack containers, and make a pickup checklist before a round.

## Make a loadout

1. Choose an **Almayer role**. Select **Load starting gear** for spawn equipment plus confirmed standard vendor gear, or **Spawn gear only** to start with what the role spawns with.
2. Open an equipment slot to swap gear. Open a container and select an empty cell to add items. Drag items to reorder them, or focus one and use Alt+Left or Alt+Right.
3. Open the **Checklist** to see where to get each item. Use **Edit pickups** to change sources, add directions, or hide a pickup.
4. Use **Loadouts → Save as** to keep a build in this browser. Share it with a link or an RMC1 code, or export a PNG gear card.

The editor supports weapon attachments, headset keys, webbing, and short item labels. Use **Split one** to label a single item in a stack. PNG gear cards hide pill bottle contents by default.

Gear, storage rules, and pickup sources are based on a pinned RMC14 snapshot. Confirm conditional pickups, access, and live stock in game. Some storage behavior depends on the running game, and the catalog focuses on the USS Almayer.

## Run locally

Use Node.js 22 to match CI. The repository includes the generated catalog and sprites.

~~~sh
npm ci
npm run dev
~~~

Run the same checks used by GitHub Actions before opening a pull request.

~~~sh
npm test
npm run build
npx playwright install chromium
npm run test:browser
~~~

The browser tests serve the production build from a project subpath and write desktop and mobile screenshots to `test-results/`. To use a local Chrome install, set the `CHROME_PATH` environment variable. Use `npm run preview` to open the production build locally.

## Maintainer notes

**GitHub Pages.** The workflow runs checks on pull requests. To publish this project or a fork, select **GitHub Actions** under **Settings → Pages → Build and deployment → Source**. A successful default-branch push or manual run from the default branch deploys when Pages is configured. [Pages workflow](.github/workflows/pages.yml)

**Catalog updates.** The importer uses the revision pinned in [scripts/scope.mjs](scripts/scope.mjs). The current snapshot is based on [RMC14 commit f22090d](https://github.com/RMC-14/RMC-14/tree/f22090d4726aa4af08c01ab0b646089f12cf28f1).

~~~sh
# Download and import the pinned archive (requires curl and tar).
npm run catalog

# Import a local RMC14 checkout and record its actual HEAD.
npm run catalog -- --checkout /path/to/RMC-14

# Download and import another revision for review.
npm run catalog -- --revision FULL_40_CHARACTER_COMMIT
~~~

For an extracted archive, supply both `--checkout` and its exact `--revision`. When updating the pin, review the generated catalog, sprites, credits, and diagnostics, update affected assertions, and run both test suites. [Import diagnostics](public/data/diagnostics.json)

## Credits

- Inventory and vendor sprites come from RMC14. Per-sprite authorship and licensing ship with the app and are embedded in exported PNGs. [Sprite credits](public/data/credits.json)
- Empty slot artwork comes from the RMC14 Default HUD and is credited to Goonstation, PixelTK, and YoungThugSS14 under CC BY-NC-SA 3.0.
- Lobby backgrounds are *Fly the Friendly Skies* and *Move Out* by tobinator and *Posters* by Dispenserg0inup. [Upstream credits](https://github.com/RMC-14/RMC-14/blob/f22090d4726aa4af08c01ab0b646089f12cf28f1/Resources/Textures/_RMC14/Lobby/attributions.yml) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- Fonts are distributed under the SIL Open Font License. [Barlow Condensed](public/licenses/Barlow-Condensed.txt) · [IBM Plex Mono](public/licenses/IBM-Plex-Mono.txt)
