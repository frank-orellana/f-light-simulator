# Content releases and editor handoff

> **For agents.** Read only the section you need: releasing/drafts ("Release manager", "A race and its map's scenery"),
> data boundaries ("Ownership and data boundaries"), race drafts/objects ("Track drafts, the planner and race objects"),
> releasing a map ("Maps for players", "Releasing a map from Geodata"), their pictures ("Pictures of the maps"), downloads/offline ("Downloads and offline maps"),
> buildings/roads ("The map's own buildings", "Making and editing roads"), packaging ("Build selection and delivery").

Editors save work as often as needed. A release selects a reviewed snapshot. Packaging decides
which released bytes go into a build. A commit, a local release and a public deployment are
different actions. There is no production content service yet (Maps for players has the Test store).

## Release manager (Frank's choice, 2026-12-23)

**Geodata → Releases** is the release manager: check status, review dependencies and choose
offline builds there. Specialist editing stays in the builder and the place workflow. Today a
place is promoted in the place Release step, and scenery and course review open the builder; both
promote locally. Keep those links as review moves into Geodata, with the same validators and
revision checks.

To add: history and rollback in this catalogue. Record each snapshot's exact released dependency
set and build policy. Review a restore as a new release against current licences and budgets,
keep working drafts, and keep the previous snapshot available if validation or activation fails.
Desktop app updates have their own lifecycle.

## A race and its map's scenery (Frank's choice, 2026-12-23)

They are two things, each with its own draft and release. The builder and Geodata use the same
words for them: **Race**, **Map scenery**; where an object belongs, Map scenery or This race.

- The builder's second row shows both with their state (Unsaved changes, Draft, Released, Changed
  elsewhere) and two buttons for both. **Save draft** (Ctrl+S) saves whichever changed and names it.
- **Draft scenery / Released scenery** is the scenery being worked on: the view, Test fly and what
  a release starts from. It opens on the draft. The released one is only looked at; the draft,
  also when not saved, is kept. With no draft there is nothing to choose, and the first change starts one.
- **Release…** always opens the review: a tick for each part with a draft, what changes in the
  game, the checks, and what stays a draft. It saves unsaved changes first. The draft scenery ticks
  both parts, the released one only the race. A part that cannot go says why; the other still can.
- A race goes out on released scenery only: the one released with it, else the one the game has. It is
  checked on that. If it needs the draft, the review asks to tick both; if the draft would break
  it later, it warns. Releasing scenery checks every released race on the map, not their drafts.
- Something moved between the map and a race ties the two until both are released, or until it is
  moved back and saved. With another race open the scenery cannot go and the review leads to the
  tied one; that other race can still be released on its own.
- The Open list also has each map's scenery alone, with no race.

### Changed elsewhere

Other agents and other windows change the same files. Nothing is overwritten without a look:

- A draft keeps the released version it began from (`from`, beside its digest `base`). When the released
  one changes, the part says Changed elsewhere; it can still be saved, not released.
- **Compare…** shows both versions by thing (gates, start slots, settings, objects, roads). What one
  side changed is taken from it, what both changed asks for a choice, and Show looks at it on the map.
  Two new things that got the same id both stay. **Save merged draft** saves a draft that goes on
  from the released version compared with (`rebase` in ProjectChange). The game does not change.
- The same dialog opens when a save is refused because another window saved first, and for unsaved
  work restored after someone saved: there it compares with the saved version.
- The gate order is compared as a whole. A gate added by one side and an order chosen from the other
  leaves that gate out of the order; Checks names it.
- **Export** gives the race, or with a map's scenery open alone, that scenery as shown. **Import**
  takes either file. A scenery file replaces the draft scenery of its map, in one step to undo.

In code (builder): `src/merge.ts`, `src/CompareVersions.vue` (tests `test/merge.test.ts`); for the rest of
this section and the one above, `src/moves.ts` (ties, shared with the server), `src/release.ts` (what changes,
which scenery a race is checked on), `src/ReleaseReview.vue` and `parts` in `App.vue` (tests
`test/scopes.test.ts`, `test/release.test.ts`).

## Editor journey and design

Keep the compact builder toolbar, Geodata step panels and their tooltip patterns. Every new
control, option, status and disabled action needs explanatory text in EN and ES: what changes,
what stays local and how to unblock it. Accessible labels, keyboard focus and touch help. Keep
IDs, storage paths and dependency resolution out of the normal workflow. Preserve undo and warn
before losing unsaved edits.

1. Open the latest working copy, each part with its own state (above). Save draft (Ctrl+S) even
   during layout work. Never register a draft in game data, the public directory, the download
   index or the service worker. Compare revisions before writes; on conflict compare the versions
   (above), never overwrite silently.
2. Test Fly uses the current editor state, unsaved changes included, on the dev-only test path,
   kept out of records, ghosts and telemetry. Open: Show drafts (a preview mode) in the dev game.
   Test from another checkout with the builder's exact snapshot and dependencies, never its game
   server's latest draft.
3. Place an object with one choice, Map scenery or This race. Remember the last choice per
   project, show the active scope and allow bulk changes. A move between scopes is one undoable
   edit. Layer toggles (base, map objects, race objects, gates, line) affect the viewport only.
   Geodata's Edit scenery opens the builder at that place.
4. Review release opens a common page from either editor, filtered to the current item: type,
   place, released and draft revisions, destination, changes, dependencies, licence blockers,
   download delta and per-target totals. Map-only publication is allowed while a race stays
   unfinished. Require confirmation of the exact changed set, updates pulled in by dependencies
   included; never publish unrelated drafts silently. Rollback and archive are shown apart;
   archive hides discovery but keeps dependencies of existing releases.

## Ownership and data boundaries

- Geodata builds the base (imagery, terrain, generated buildings, trees and water). Its large
  outputs stay in F_LIGHT_DATA, never Git. Preserve place schema and index coordination,
  sources, credits, ODbL separation, shippable and bundleIn. Fictional bases use the same
  identity convention, including town. Terrain never depends on a course.
- Permanent scenery is an independently versioned overlay keyed by place. Town asphalt, kerbs,
  pits and bridges stay visible in training, free flight and all races. Never bake edits into
  regenerated tiles. Store stable object IDs, coordinate frame and vertical reference (absolute
  or ground-relative). Reproject through the place anchor on rebuild. Flag terrain, collision and
  missing anchor changes for revalidation. Imagery alone should not force a race revision. Use a
  compatible coordinate/geometry revision for base dependencies.
- A race references a place, required map scenery and optional private scenery. Gates, start
  slots and rules stay course data; race props load only for the active course. Compose objects
  once for rendering, collision, checker and start placement. Never mutate a cached base. On
  exit, switch or retry restore the right set. Replacing one of the map's buildings removes its
  mesh and its collider (The map's own buildings). Detail presets may simplify meshes
  independently of delivery, preserving competitive collision.
- Authored JSON stays in Git outside runtime imports until released. Saving locally does not sync
  machines: commit and pull draft files to share today. Later: a shared revision store for remote
  collaboration and large assets. The model editor writes live models: a save changes the
  content of every release that places the model. Isolate model drafts before sharing draft
  references. No automatic Git push from the editor.

## Release contract and migration

Typed keys (place, map scenery, race, race scenery, asset), content revision, required
dependency revisions, bytes, integrity digest, sources, credits, distribution eligibility and
bundleIn. Schema version is apart from content revision and competitive revision; change the
latter for gates, rules, start or collision changes that affect results, and keep boards for
cosmetic changes. Classify ambiguous changes in review. Existing tracks and Town scenery are
seeded from the checked-in files as the baseline. Rebuild generated outputs in one format
migration, with no parallel legacy readers.

Resolve the complete graph before mutation. Reject missing or incompatible versions, cycles,
duplicate keys, unlicensed dependencies, invalid tracks, unsupported targets and over-budget
bundles. Count shared assets once. Use Geodata's six targets and budgets. A bundled race includes
every offline requirement, and the reviewer sees inferred additions. Empty bundleIn means
download only unless another bundle needs it. Never infer permission from a target. Pin the
reviewed revisions, recheck on apply and publish all dependencies before atomically switching
one catalogue pointer. Keep previous immutable manifests for rollback. A failed upload or stale
review leaves the previous catalogue intact.

Development, staging and production have separate indexes; Geodata Online changes the dev index
only. Production needs authenticated upload to R2 and CDN delivery. Download missing
dependencies, verify before activation, cache by digest, allow offline pinning and evict only
unreferenced unpinned data. Show required size before download. Web bundling means offline
precache. Test cold install, interrupted download, cached update and offline restart.

## Work packages and acceptance tests

One change for each. Much of 1 to 6 is built (the sections below): check them before starting.

1. Builder storage and review. Exercise a new course, an incomplete circuit, edits to an
   existing course, stale tabs, reopen, Test Fly and explicit promotion in temporary folders.
2. Shared planner in core. Use real PlaceIndex entries and synthetic race dependencies.
   Exercise shared assets, cycles, blocked licences, version conflicts and target budgets.
3. Scenery runtime. Extend the map object data and test-run payload together. Test Town and
   a rebuilt real place across race A, race B, training and free flight. Benchmark and inspect.
4. Editor work: layer controls, scope selector, point editing, bulk moves, preview mode and the
   Geodata shortcut. Follow docs/RACING.md and apps/tools/geodata/design. Verify both languages
   and narrow screens.
5. Shared review page and local catalogue writer. Replace track-only promotion with the shared
   transaction. Reuse Geodata Release styling, source checklist and target picker. Add stale
   dependency and failed-write tests. Include model drafts and translated course names.
6. Game and packaging. Consume the same plan in places bundle, web precache and native builds.
   Add dev draft discovery and record isolation tests. Split downloadable assets out of static
   imports. Verify install and cache behavior on each target before enabling it.
7. Hosting and operations. Staged indexes, authenticated publish, rollback, archive, auditing
   and shared drafts. Test concurrent publication and rollback with cached clients.
8. From the local review: the public store for maps (Maps for players), production packaging.
   Keep the private preview payload out of the production catalogue, and replace the Test Fly URL
   with a snapshot endpoint for large maps.

## Track drafts, the planner and race objects

- **Track drafts.** Builder GET /builder-api/tracks lists working entries. PUT
  /builder-api/tracks/<id> needs X-Track-Revision (`new` to create) and saves {base, from, track}
  in content/drafts/tracks. POST on that path promotes the saved, strictly parsed track after a
  revision check. The local button confirms the course and map. Layout errors still block Test
  Fly. The game reads only packages/core/src/data/tracks and race/tracks.ts: commit those changes
  and the draft removal together to share the release. Git history is the only local rollback for
  committed releases.
- Keep different editor sessions on one builder server per checkout. Compare tokens are not a
  distributed lock; on a stale base use Compare… (Changed elsewhere). The server checks structure
  and revision tokens, the builder geometry before confirmation. The shared licence, full
  geometry, asset and distribution review is still needed before remote publication.
- Geodata Overview and map use the same working library as the builder
  (apps/tools/trackLibrary.ts); a draft supersedes the released entry by ID in editor views only.
  Reload the place after saving. Run Geodata and the builder from the same checkout to see the
  same files. A new track needs a place listed in the development index.
- **Planner.** Core contentPlan.ts resolves dependency order, pinned versions, missing downloads
  and per-target totals. placeItems maps Geodata slugs to place keys; contentBundlePlan reports
  inferred offline additions. resolveContent expects a trusted typed catalogue and verified
  installed revisions; callers must block on problems. A pure planner (delivery: Build selection
  and delivery). `node --test test/contentPlan.test.ts` in packages/core compares all six target
  plans.
- **Race-only props.** Choose a model and Place at centre: the camera target gives the ground
  position, the view the heading. Focus by the ID, move to a new target, remove or undo. RaceTrack.scenery uses the MapObjects schema of the same map,
  embedded in the course for now. Roads round-trip (Making and editing roads). raceMap composes
  from the base on flight entry; the game, viewport and core checker use it. Town's scenery stays
  permanent. Race objects are picked in the view like gates (selection type object): gizmos,
  groups, duplicate, and a panel for place, tilt and scale; edits are core addObject,
  updateObject, duplicateObject, moveItems and removeItems. A dragged object follows the mouse,
  and only the objects that changed are drawn again (`createMapObjects`), never the whole map.
  Save draft and Test Fly include them.
- The builder Checks panel uses editor checks; local release review also runs the core checker.
  Run it again on trusted data before remote publication.
- **Preview and layers.** The builder's Preview selector (Race, Free flight, Released course) and
  Layers are viewport state only. Released shows the released file under a draft (from the track
  library); any edit returns to Race. Permanent objects can be edited in Race or on a standalone
  map.
- **Geodata Releases page** (#/releases, or #/releases/<content key> for one item, what it needs
  and what needs it), linked from the builder and each place. GET /api/content builds it with
  contentCatalogue.ts: working places and tracks against apps/web/public/places/index.json and the
  game's hand-made maps. Filters: state, blocked, type, build and text; the build filter shows the
  offline targets after dependency resolution. Town's base ships everywhere; its scenery and
  courses can be selected independently.

## Map scenery and local review

- In Geodata open Scenery → Edit map scenery, or in the builder ?map=town&panel=scenery: this
  edits the map without a course. In a race the left Belongs to selector controls placement and
  listing; the right one changes the selected objects together. A free flight preview hides race
  objects; Released preview restores the live map objects. Test Fly includes the working map in
  the dev URL. Export: Changed elsewhere.
- The editor joins both sets of props in one history (src/scopes.ts). Only editor IDs are
  prefixed; on a name collision the moved object or road gets a suffix. A map draft stores {base,
  from, layer, paired} in content/drafts/maps by slug. The live files are
  packages/core/src/data/maps/<slug>/objects.json; Vite reads only promoted files. Existing Town
  roads and objects stay in their original file.
- The builder reads GET /builder-api/tracks/map/<slug>. PUT and POST take ProjectChange
  (trackFiles.ts) and the track revision header, and check the map token too. One server
  serializes writes. What leaves one side and comes to the other under its id ties the map draft
  to that race (`src/moves.ts`), compared with the released files at every save.
- Geodata's Release… opens the builder's review with that part ticked (`?review=race` or
  `scenery`). The review runs core race/check on the proposed course and on all other shipped
  courses of a changed map; it shows warnings and blocks errors. The server rechecks the saved
  tokens and the set of reviewed courses before writing. No GET or URL parameter publishes.
  Failed writes restore the previous files, tested in temporary folders (test/scopes.test.ts):
  local file rollback, not crash-safe production publication. A failed review needs a reload
  after external edits. The server still needs independent trusted geometry and licence checks.
- The review lists each course's errors and warnings: what is wrong, what to do, and Show, which
  leaves the review, opens that course and looks at the place (src/ReviewProblems.vue). A new code
  in core race/check.ts needs its text in both locales, or the type check fails.
- Use the same places directory (F_LIGHT_PLACES) and checkout for day-to-day work.

## Maps for players

Geodata's Release step, **Release to players**, into the store picked there: **Practice**, a folder of
this computer (`data/practice-store`), or **Test**, on Cloudflare R2 at `maps-test.frank-orellana.com`.
Test is connected since 2026-12-24. On it (2026-12-27): Marshfield v29, Boston v32, Lake Tahoe v23, Norwood v34,
MSLP v17, Washington v6 and Zurich v5, with all the scenery in reach of them, in packs; the Android test app reads it. The public store waits
for the LLC's account and domain: the address is built into each version of the game.

- `place/stores.ts` lists the stores; a store is `get`, `put` and `copy`, and says whether it `takesDrafts` (`releaseStore.ts`).
  `cacheControlOf` says how long each file may be cached.
- `place/r2Store.ts`: R2 over its S3 API, signed by `aws4fetch`. A busy store (429, 5xx) or a lost
  connection is tried again. The index is replaced with `If-Match`, so two releases cannot overwrite
  each other. A missing bucket is an error, not an empty store.
- `.bin` files are kept in Brotli (`Content-Encoding: br`): browsers unpack them, and Cloudflare does for whoever cannot.
  `get` gives them unpacked, so checksums are of the file itself. Cloudflare may keep a file a year: to change how one is
  sent, give it a new address (a new tile set or version); written over, players still get the old one.
- The key is in `~/.f-light/r2.json` (`F_LIGHT_R2` names another file), outside Git and shared by every
  copy of the repo. Never print it or ask for it in a chat. It is read on every use.
- Online stores can be changed only from the computer Geodata runs on: it answers the whole local network.
- `place/playerRelease.ts`: its header lists the store's files. Every file is read back and checked;
  `index.json` is written last, only over the one that was read. A release that stops can be run again.
- Geodata makes the changes to a store in a process of its own, one after another (`src/lanes.ts`, `src/laneWork.ts`), so it
  answers everyone during an upload; the request itself answers when all is up. If Geodata stops, so does the upload: run it again.
- A version's folder never changes. A number already used goes up, so a release can have a higher
  number than its build. **Undo** releases the earlier files under a new number, because the game only
  takes higher ones. **Take down** removes the map from the list; its files stay.
- Distant scenery goes to players in packs of neighbouring tiles, two by two (core `tilePacks.ts`; Frank, 2026-12-25), as each file
  asked for costs a request: `ground` (heights), `photo`, and `features` (buildings, trees, taxiways, streets, piers, water: what
  OpenStreetMap's licence lets anyone reuse, apart from what may one day be for some players only). A city's model stays a tile a pack.
  Boston and Marshfield: 1,760 tiles in 539 packs, 132 of them the city's; one view of Marshfield asks for 52 files, not 216, and a
  quarter more bytes. Two maps may share a pack at their edges: a release keeps the other's tiles in it.
- The packs are in numbered sets, `packs/<set>/`. A release puts up only the packs with something new or changed, as a set of
  their own; the others keep their address, so players do not download them again. The index names the newest set (`tiles`),
  and `packs/<set>.json` says which set each pack is in (core `packList.ts`). The game asks only for packs in that list; Geodata, in dev,
  has no list and is asked for each tile. Undo leaves the scenery as it is.
- Test has packs since 2026-12-26: a test app from before build 2072 shows no distant scenery there. Its old single tiles (`tiles/`) are
  still in the bucket, asked for by no newer app. First view of Norwood on the S21: 45 packs, 6.3 MB.
- A release takes every tile the game may ask for on a flight within the map's flying area (`worldReach_m`, and its city's), at Ultra
  (`place/flightTiles.ts`, from the same rule the game loads by), and builds those not there or in a format of
  before. A map never released before can take many minutes; the next time only what changed is built.
- Streamed buildings, taxiways and trees (cleared from roads and houses) are made with OpenStreetMap
  (Frank, 2026-12-24: use them). `packs/LICENCE.txt` (`place/osmLicence.ts`) goes to the store before
  any tile: the credit, the ODbL, and that anyone may reuse those tiles. A tile with no source, or that could not
  be built, is left out: the panel says how many. A photo whose own source does not answer stops the release
  instead (`tileToRelease`), as a coarser source's would go in its place: what was made is kept, so release again when it answers.
  So does one that its bridges and boats could not be taken out of. The test app is built all the same, without Boston's scenery packed, and says so.
- A city's own 3D model (`city`; on the Test store: Boston's, Washington's and Zurich's) goes with the maps in reach of it. A new city needs, before its first
  release: its source and licence in `osmLicence.ts` and in the list of maps' credits (`MapDataCredit.vue`).
- To fly it: `VITE_PLACES_BASE_URL` for the game's dev server, `places-dev/practice` or the test address.
- The game takes the online map only when its version is higher than its own copy's.
- The game reads tree tiles made by older `WORLD_TREE_RULES`; only Geodata builds them again. A map
  online keeps its old trees until it is released again.
- To do: a public store beside Test, and downloads of races (`content/<digest>.json`).

### Maps that are not released, in test builds

**Upload as draft**, under Release to players, puts the build in the store picked there for test builds alone. Players keep
what they have.

- Who sees it: builds that show drafts (`SHOW_DRAFTS`, `platform/devFeatures.ts`) and get their maps from that store: the Android
  and Windows test apps, the game's dev server, `pnpm preview --drafts` or `--dev`. The list of maps marks it **Draft**, and it
  stands in for the released map of the same name. A players' app has no developer features, whatever
  `F_LIGHT_DEV_FEATURES` says (`vite.config.ts`), and never asks for the list of drafts.
- To take it away: **Remove draft**. A release of the map ends its draft too. The files stay in the store, as a release's do.
- Drafts have a list of their own, `drafts.json` beside `index.json`, in the same format; each names its own set of
  distant scenery (`tiles`). A store without one, or one that does not answer, leaves the released maps as they are. Geodata serves
  both: `/places/index.json` has the published places, `/places/drafts.json` its other builds.
- **A store for players takes none**: `takesDrafts` has no default, so whoever adds a store must say it, and with `false`
  the store's own `put` and `copy` refuse `drafts.json` (`checkKey`), before any file of the map is sent.
- Refused as well: a map whose licence is not cleared (`release.shippable` in its `place.json`), because the Test store is
  open to anyone, and a build that players already have.
- A draft's number counts: its release gets that number or a higher one, so test builds take it.
- A draft that is kept offline stays on that device after it is removed, still marked Draft.
- Not covered: results, ghosts and telemetry of flights on a draft map count as on any other.

Connecting a store, as done for Test in Cloudflare:

1. R2, a bucket `f-light-maps-test`; in its settings, Custom Domains, `maps-test.frank-orellana.com`.
2. In its settings, CORS policy, so the game may read it from any address (the files are public):
   `[{ "AllowedOrigins": ["*"], "AllowedMethods": ["GET", "HEAD"], "MaxAgeSeconds": 86400 }]`
   Optional, for telemetry: a Response Header Transform Rule on the hostname, `Timing-Allow-Origin: *` (the CORS policy
   cannot add it). Without it the browser hides the store's first-byte times, what it had kept itself, and the
   size of files compressed on their way (`pnpm stats`, "size hidden"); the game works the same.
3. R2, Manage API tokens: a token with **Object Read & Write** for that bucket only. Copy its Access Key
   ID, Secret Access Key and S3 endpoint into `~/.f-light/r2.json`.
4. For the domain, a Cache Rule: hostname `maps-test.frank-orellana.com`, Eligible for cache, and both
   Edge TTL and Browser TTL from the origin's headers. Without it Cloudflare does not keep .json files.
5. `pnpm --filter geodata check-store` writes, reads, replaces and copies a small file, then downloads
   it from the address as the game would. It says which step fails.

## Releasing a map from Geodata

Putting a built place in the app, or taking it out (`geodata/src/place/sync.ts`), passes the same
build plan as a release from the builder, before anything is written:

- Every file must match its SHA-256 in `place.json`, and the licence must allow it.
- Every build target is planned with the new index and the released races and scenery. A plan that
  fails (a missing map, a size over budget) refuses the change.
- A map with released races or scenery cannot be taken out; the message names them.
- The index is written last. When a write fails, the old files and index are put back.
- Not covered: a builder release and a Geodata release in the same instant (two programs, no lock).

## Pictures of the maps

The list of maps, and wherever else the menu names a map, shows a picture of it: `apps/tools/geodata/previews/<slug>.webp`
(640x360), kept in Git with `views.json`, where each was taken from. They are no part of a build: a new one
builds nothing, gives no place another version and has nobody download a map again.

- **Take one, or all, anew**: `pnpm map-previews kbos`, `pnpm map-previews`. It opens the game at Ultra with the maps of the
  places server (`GEODATA_PORT` for another than 8790's), takes the picture, and puts it in the app too if the map
  is there. Look at it, then commit `previews/` and `apps/web/public/places/`. After a change to how the maps look
  (trees, buildings, light), take all.
- **Change a view**: try it with `pnpm shot --map kbos --preset ultra --eye x,y,z --look x,y,z`, then put `eye` and `look`
  in `views.json`; `fov` (degrees from top to bottom, 45.8) brings far things nearer, `season` is summer or
  autumn. Keep the horizon in the upper third, and what makes the place known in the middle: the menu also crops
  the picture to a wide strip. A map not in `views.json` is shown from behind and above its start: enough to begin with.
- **Give players a new one**: Release to players takes it along, also when nothing else changed. Only the pictures, of every
  map a store lists, drafts too: `pnpm map-previews --release practice` (or `test`, which is online).
- How it gets there (`place/previews.ts`): an index names a map's picture by its contents (`preview`:
  `previews/kbos-1f0c9a2e.webp`, beside the index), so its address never holds another. Geodata adds it as it serves its index.
  The game shows a packed map's from its own files, any other's from where the map comes from; a map kept for offline
  has it in its cache. With none, or none to be had, the menu draws one (`ui/mapArt.ts`), as for airports without a map of ours.

## Downloads and offline maps

Settings, General, **Downloads** lists the online maps flown on this device, the downloaded races
and the distant scenery. A map has **Keep offline** and **Remove**, a race Remove, the scenery
Clear. The map and race of a flight under way cannot be removed.

- `platform/placeFiles.ts`: one Cache per place version, `f-light-place:<slug>@<version>`. Flying
  a map keeps the files it asked for, and once the flight's own loading is over the rest of its manifest is fetched,
  one file at a time, each SHA-256 checked (`finishPlace`). It is then *whole*: ready offline, but it may go when
  space runs out. Keep offline does the same at once, and it never goes. An older whole version stays
  usable until the new one is whole.
- Without an answer from the places server the list has what is packed and every whole map; an incomplete one is not
  offered. With an answer, the server says which maps there are, and in which version (kept ones stay listed).
- A map that is not here and cannot be fetched is refused with its name (`NoPlace`, places.ts), never replaced by another
  map. A newer version that cannot be fetched gives way to the one that is here. Fly asks the server again first,
  for 4 s, as the connection may be back.
- Budget: 300 MB for maps not kept, least recently used out first (core `selectCacheEvictions`).
  Kept maps do not count. The browser is asked not to clear them (`storage.persist`); it may refuse.
- An update of the game or the app leaves the maps here: nothing ties them to a build, and the Android app's address stays
  the same. A new `PLACE_SCHEMA` or file format makes them unreadable until fetched again. Removing the app, clearing its
  data, or changing between a dev and a release build (`http` and `https`, capacitor.config.ts) starts empty.
- Whatever reads a place's own files must use `placeFetch`, not `fetch`, or it fails offline.
- World tiles (`render/worldFiles.ts`): what was seen is used offline; after 4 requests in a row without an answer
  no more are sent for 5 s. Past 1,500 files (packs of tiles) the oldest go, down to 1,000.
- Races and map scenery that a new release no longer lists are removed at start.
- Test, in the packaged Windows apps: `pnpm smoke desktop <exe> --test --offline=kdca,lszh` flies the first online, waits
  until the cached list of maps has run out (60 s), and flies it with the network cut off; the second must be refused.
- Not covered: distant scenery never flown over, and opening the website itself without a
  connection (no service worker, todo/platforms.md).

## The map's own buildings

Click a house, hangar or building of the map in the view: **Replace with a model…** or **Delete**
(also the Delete key), always on the map or only in this race. **Removed buildings**, under Objects,
lists them, with Put back. One undo step each.

- Kept in the objects file as `removed: [{ id, kind, position }]` (core `props.ts`), in a map's
  scenery or a race's. `position` is the middle of the footprint. No Geodata id is needed: the
  building whose footprint is over that point is the one, so it holds when a place is built again with
  its buildings in another order or a little moved.
- When a rebuilt place has no building there, the list says so ("not there now") and the release
  review counts them. A new building over the same point is taken away as well. The model that
  took the place keeps its height: after new terrain, use Onto the ground.
- `raceMap` marks them (`takeAway` in core `buildings.ts`, `Structure.removed`), so the drawing,
  collision, checker and heights to stand on agree. They stay in the list of structures: the others keep
  their colours, and the streamed buildings do not come in their place. `field.ts` (`setBuildings`)
  draws only the buildings again.
- Not yet: the streamed buildings beyond the map's own, and trees.

## Making and editing roads

**Roads**, in the builder's left panel, holds the map's roads and this race's. Make a road here
lays a short straight one where the camera looks, on the layer Belongs to (under Objects) is
set to. Choose a road to show its points in the view: click one, then drag its arrows. Yellow
lines show the new edges; the road is drawn again when let go. A point near the ground follows
it, one on a deck keeps its height. Center view returns to the point. Edit its world coordinates, absolute height, bank in degrees or width in metres.
Insert after splits a segment halfway, including the final segment of a loop.
After the end of an open road it carries on 15 m straight ahead. Loop joins the ends. Remove point
joins the neighbours. Invalid shapes leave the draft unchanged. Undo and redo work across
objects, gates and roads. Save draft before review. Road changes affect every course on
that map after release. Race-only roads are saved with the course.
**Move the whole road** makes a point's arrows and coordinates move every point with it; with
Turn (E), or Ctrl and drag, the road turns about that point. Moved level, points near the
ground follow it and decks keep their height. Objects beside the road (kerbs) stay behind.
**Belongs to**, for the road picked, moves it between the map and this race, as for objects:
the two are then released together.

**Stands on** (the panel of a picked gate or object) lists the ground and every deck, road and
roof at that spot, lowest first, and puts its base on the one chosen (core `editor/levels.ts`).
Placing and Move here still use the ground: place first, then choose the level.

**Moving over slopes.** What stands on a surface follows it as it is dragged or its East or
North is typed: up a ramp, over a bump, and down when it leaves a deck's side. It climbs steps up
to 0.35 m, so it goes onto a road but not onto a wall. Raise it with the green arrow and it keeps
its height. It stays upright unless laid down: **Lay on slope** tilts an object to the surface
(kerbs, tyre walls, parked vehicles), and from then on it keeps to the slope as it moves or turns.
Gates, poles, trees and buildings are best left upright. Nothing is saved for this: an object
tilted as the slope under it is counts as laid on it. So over flat ground it becomes upright, and
has to be laid again on the next slope. What stands on another object does not yet ride along
with it over a slope. The town map has mounds and hollows to try this on, south of the kart
circuit (`bumps` in core `town.ts`).

## Build selection and delivery

In Geodata → Releases choose Builds beside a released course or scenery layer, check the builds
that should carry it, then Save builds. The checkboxes show direct requests; the Offline in
column shows the result after dependencies (a map still bundled after clearing its targets is
required by a race). A draft over a release changes no shipped bytes. Saving writes
content/targets.json for the next build; it neither publishes drafts nor changes installed games.
Existing choices include every target; new entries take the released place's bundleIn until
changed. An empty list requests no local copy, but a required dependency still travels with its
parent, places too.

- apps/tools/delivery.ts builds from the promoted track registry, map files and released
  places index. It rejects stale settings writes, invalid models, missing bases and blocked
  distribution. The local promotion transaction checks each build plan and restores files
  on failure. Content versions are digest-derived identifiers, not schema or leaderboard
  versions. Full SHA-256 digests pin payloads. File sizes cover serialized data, not already
  shared model code. All plans include the base map and any permanent layer required by a
  selected course. Run pnpm places bundle --target android to inspect them.
- One part of a built place can be made anew alone: `pnpm places build <ID> --only=mountains` or `--only=skyline`, with
  `--out=<repo>/apps/web/public/places` for the bundled copy. It counts the place's version up and brings place.json and index.json up to
  date. Do the same in the places folder that is published, or the next sync brings the place back without it.
  The game takes the copy with the higher version: a map rebuilt in one folder alone may not show at all (2026-12-31: Marshfield 21 beside
  the bundled 22). Build the bundled copy, copy its files over the shared folder's, and look at a picture of the game.
  The build leaves `tiles/` in the bundled folder: delete it.
- Models are assets (2026-12-23). Each model file that a released map layer or a race's scenery
  places is a payload, asset:<model id>, required by it. So the planner counts it once, a
  build carries the models of its own maps and races, and a download brings the ones it lacks.
  They have no targets of their own. The rest of the library is in no build: core props.ts
  starts with the road kinds alone and addModels takes in what loads. Tools and tests import
  model/models.ts, which adds every model. Tool code run by a Vite config must import core by
  path, not as @f-light/core: that would be a second, empty catalogue. The dev server lists
  every model, for Test Fly. writeContent also removes from the build the glTF files of aircraft the game
  does not offer, and of props no released content places. A prop has such files only with
  pieces from outside, and while a map or race uses it they stay in every build. Before
  releasing one that is download only, make them payloads too.
- Vite emits content/index.json and the selected content/<digest>.json files. The game
  uses race/catalog.ts instead of importing the source registry into the JavaScript bundle.
  Town is a base map. resolveMap attaches the released scenery, and the builder attaches
  its working layer independently. Code using the core base directly must supply overlays.
  Vite dev serves every release. Web and bench use web targets. Preview and offline desktop
  use desktop targets. Android uses android. The Android and desktop packaging steps verify
  file contents and trim places using the same graph. iOS, Quest and Steam have target
  planning only until their build pipelines exist. No web service worker precache yet.
- The app reads the local index and local courses before mounting. In Race, an optional
  course has a download action when a remote place origin is configured. The displayed
  size covers course and required scenery JSON. Geodata serves current promoted data at
  /places/content/<digest>.json. Dev preview proxies it through places-dev. Downloaded and
  cached payloads require digest verification, hence a secure browser context. Cache Storage
  is best effort, namespaced flight-content-v1; places have their own cache (Downloads and
  offline maps). In ordinary flight optional scenery can be absent when offline.
- No CDN for races and scenery yet (maps: Maps for players). Keep required content selected for
  offline builds; Android and offline desktop have an empty remote base. To test optional files
  locally use a preview build with a running, matching Geodata checkout, which serves only
  current digests. Production needs immutable storage for old digests, authenticated
  publication, catalogue updates and rollback before distributing updates.
- Regression coverage in apps/web/test/delivery.test.ts exercises a reduced temporary build,
  missing optional files, corruption, cache reuse after reload, shared dependencies and stale
  target changes. Use an isolated targets file or test fixture for these checks. A Chromium
  test also fetched an omitted Town course and layer from Geodata and reloaded them from
  browser cache with its server blocked.
