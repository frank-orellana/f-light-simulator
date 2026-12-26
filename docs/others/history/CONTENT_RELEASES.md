# History: docs/CONTENT_RELEASES.md

Moved out of docs/CONTENT_RELEASES.md on 2026-12-26. Not default reading. The two dated logs as they were; their facts now stand, condensed, in "Track drafts, the planner and race objects" and "Map scenery and local review".

## Implementation log, 2026-12-22

Builder GET /builder-api/tracks lists working entries. PUT /builder-api/tracks/<id> requires
X-Track-Revision (new for creation) and saves {base, from, track} in content/drafts/tracks.
POST on that path promotes the saved, strictly parsed track after a revision check. The local
button confirms the course and map. Layout errors still block Test Fly. The game reads only
packages/core/src/data/tracks and race/tracks.ts. Commit those changes and the draft removal
together to share the release. Git history is the only local rollback for committed releases.
Keep different editor sessions on one builder server per checkout. Compare tokens are not
a distributed lock. On a stale base use Compare… (Changed elsewhere, above).
The server checks structure and revision tokens. The builder checks geometry before confirmation. The shared licence, full geometry,
asset and distribution review is still required before introducing remote publication.

Geodata Overview and map now use the same working library (apps/tools/trackLibrary.ts)
as the builder. The draft supersedes the released entry by ID in editor views only. Reload
the place after saving. Run Geodata and the builder from the same checkout to see the same
files. New track here still needs a place listed in the development index.

Core contentPlan.ts resolves dependency order, pinned versions, missing downloads and
per-target totals. placeItems maps Geodata slugs to place keys. contentBundlePlan reports
inferred offline additions. resolveContent expects a trusted typed catalogue and verified
installed revisions. Callers must block on problems. This is a pure planner. Delivery integration is described below. Run
node --test test/contentPlan.test.ts from packages/core to compare all six target plans.

Race-only props are now editable in the builder. Choose a model and Place at centre. The
camera target supplies the ground position and the view supplies heading. Focus via the ID,
move to a new target, remove or undo. Save draft and Test Fly include these objects.
RaceTrack.scenery uses the MapObjects schema for that same map, embedded in the course for
now. Roads round-trip but have no point editor yet. raceMap composes from the base on flight
entry. The game, viewport and core checker use this function. Existing Town scenery stays
permanent.
Race-only objects are picked in the view like gates (selection type object): gizmos, groups,
duplicate, and a panel for place, tilt and scale. The edits are core addObject, updateObject,
duplicateObject, moveItems and removeItems. A dragged object moves with the
mouse: only the objects that changed are drawn again (`createMapObjects`), never the whole map.
The builder Checks panel still uses editor checks. Local release review also runs the core checker.
Repeat it on trusted data before remote publication. Large scenery will need a snapshot endpoint
instead of the current Test Fly URL.

The builder's Preview selector (Race, Free flight, Released course) and Layers are viewport
state only. Released uses live from the track library, the released file under a draft. Any edit
returns to Race. Permanent objects can be edited in Race or on a standalone map. Preview mode in the dev game
(Show drafts) is still open.

Geodata has a Releases page (#/releases, or #/releases/<content key> for one item, what it needs
and what needs it), linked from the builder and each place. GET /api/content builds it with
contentCatalogue.ts: working places and tracks against apps/web/public/places/index.json and the
game's hand-made maps. Filters: state, blocked, type, build and text.
The build filter shows the effective offline targets after dependency resolution.
Town's base ships everywhere. Its scenery and courses can be selected independently.

## Permanent scenery and local review, 2026-12-22

- In Geodata open Scenery → Edit map scenery, or in the builder use ?map=town&panel=scenery.
  This edits the map without creating a course. In a race the left Belongs to selector
  controls placement and listing. The right selector changes the selected objects together.
  A free flight preview hides race objects. Released preview restores the live map objects.
  Test Fly includes the working map in the dev URL. Export: see Changed elsewhere.
- The editor joins both sets of props in one history (src/scopes.ts). Only editor IDs are
  prefixed. On a name collision the moved object or road gets a suffix. A map draft stores {base, from, layer, paired} in content/drafts/maps
  by slug. The live files are packages/core/src/data/maps/<slug>/objects.json. Vite reads
  only promoted files. Existing Town roads and objects stay in their original file.
- The builder reads GET /builder-api/tracks/map/<slug>. PUT and POST now take ProjectChange
  (trackFiles.ts) and the track revision header. They check the map token too. One server
  serializes writes. What leaves one side and comes to the other under its id ties the map
  draft to that race (`src/moves.ts`), compared with the released files at every save.
- Geodata's Release… opens the builder's review with that part ticked (`?review=race` or
  `scenery`). The review runs core
  race/check on the proposed course and all other shipped courses on a changed map. Review
  displays warnings and blocks errors. The server rechecks the saved tokens and the set of
  reviewed courses before writing. No GET or URL parameter publishes. Failed writes restore
  the previous files, tested in temporary folders (test/scopes.test.ts). This is local file
  rollback, not crash-safe production publication. The review lists each course's errors and
  warnings: what is wrong, what to do, and Show, which leaves the review, opens that course and
  looks at the place (src/ReviewProblems.vue; a new code in core race/check.ts needs its text
  in both locales, or the type check fails). A failed review requires reload after
  external edits. The server still needs independent trusted geometry and licence checks.
- Tested the catalogue with the real env-0 builds through F_LIGHT_PLACES, injecting the
  resulting rows into the env-2 page. Five older builds were flagged. No rebuild or release
  was performed. Configure the same places directory and checkout for day-to-day work.
- Next handoffs: the public store for maps (Maps for players, below), production packaging. Keep the
  private preview payload out of the production catalogue and replace the URL for large maps.

