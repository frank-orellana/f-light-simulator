# apps/tools/geodata

Builds real places (terrain, imagery, trees, buildings) for the game and runs the places UI
(Vue, `src/ui`; its design in `design/`). Details: README.md here ("Quick start", "Web UI
workflow", "Directory layout") and docs/POI_MANIFEST.md for `place.json`.

- UI words: `src/i18n/locales/en.ts` and `es.ts`. Type-check with `pnpm build` (UI and server).
- Code only in Git: downloads, caches, `index.sqlite` and built places live in `data/` (or
  `F_LIGHT_DATA`), never committed.
- `previews/` (committed): the maps' pictures in the game's menu and where each is taken from (`pnpm map-previews`;
  docs/CONTENT_RELEASES.md, "Pictures of the maps").
- Licences matter: keep ODbL (OpenStreetMap) data apart from public-domain and CC BY sources,
  and never bundle non-commercial or unverified sources (../../../docs/todo/geodata.md,
  "Decisions & constraints").
- Bump `schema` in `place.json` (`PLACE_SCHEMA` in core `place.ts`, which `src/place/manifest.ts`
  takes) when the format changes.
- Open work: ../../../docs/todo/geodata.md. Terrain: ../../../docs/TERRAIN.md.
