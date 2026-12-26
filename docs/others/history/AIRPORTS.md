# History: docs/AIRPORTS.md

Moved out of docs/AIRPORTS.md on 2026-12-26. Not default reading.

## What to do first

1. **Washington.** Built 2026-12-25 (`kdca`, not published); what it taught is under its entry.
2. **Zurich.** The first country-wide model. What reads it serves Geneva too, and any other Swiss field.
3. **Haneda.** The most points. Its reader serves the rest of Japan's model, some 210 towns.
4. **Buildings out of an unmarked scan** (fit C). Built 2026-12-26 at San Francisco ("Out of an unmarked scan", below): the other
   airports of fit C in the United States need an address and a box each.

## Comments from content releases

By the agent that releases maps to players (copy 2), 2026-12-25, after releasing five maps with all their scenery and trying
our own sources at some of these places. The list and its data stand; I would change the order of the work.

**The order I recommend**

1. **Done 2026-12-25: releases to players carry `city` tiles**, Boston's first. Each new city adds its credit, in the store's
   notice and in the game (CONTENT_RELEASES.md, Maps for players): Boston's was public domain and most here are not.
2. **Washington**, as above.
3. **San Francisco with the step for unmarked scans, before Zurich and Haneda.** That step opens 11 airports here, all the
   American data is in the public domain, and our photos and heights work there today. Chicago can prove the scan half on the way.
4. **Zurich**, which brings Geneva and the Swiss sights.
5. **Haneda later than its points say:** a new format, textures we do not use, and a denser city than Boston.
6. **New York, Hong Kong and Los Angeles** when cheap phones hold 30 frames a second over Boston. The Blackview does 27 downtown
   and 25 on the flight, on Medium (PERFORMANCE.md).

**What a map weighs** (every tile in reach at Ultra, 2026-12-25)

| Map | Its own folder | Streamed scenery |
|---|---|---|
| MSLP, Marshfield, Lake Tahoe, Norwood | 4 to 8 MB | 17, 21, 42 and 44 MB |
| Boston | 9 MB | 48 MB, and 94 MB more for the city's model |

So count on 50 to 150 MB for each city here. A flight downloads only what it passes.

**Photos: having a source is not having its tiles.** The builder streams a photo only from a source with a tile address
(`{z}/{x}/{y}`). Those are the United States, Massachusetts, Switzerland, France, Spain (its terms allow tools only, says our list), Japan, Austria, Flanders and Poland (did
not answer today). The Netherlands, New Zealand, Berlin, Bavaria, Denmark and New South Wales have none yet, so Schiphol,
Queenstown, Wellington, Berlin, Munich, Copenhagen and Sydney would get 10 m satellite photos. Add that to their fit.

**Open points answered**

- **Honolulu:** `us-naip` does serve Hawaii: sharp at Diamond Head.
- **Haneda:** `jp-gsi-seamlessphoto` is sharp at the terminals (z17) and needs no new source, only its terms settled in our list.
- **Innsbruck:** Austria's tiles (`at-basemap-orthofoto`) have the photo's year printed across them, seen at Hallstatt. Use Tyrol's own.
- **Queenstown** is not yet "the easiest": it needs a tile address for New Zealand's photos first.

**For every new airport:** `startSpace.test.ts` fails if a tree reaches over a start. Release to the Test store and fly it in the
Android test app before calling it done (CONTENT_RELEASES.md, Maps for players).



## How it was checked (2026-12-25)

- **Measured by us:** the American scans (density and classes), the years and sharpness of the American photos (NAIP), except Hawaii.
- **Asked at the airport itself:** the models of Switzerland, the Netherlands and Japan; the scans of Switzerland and Vancouver;
  photos of Switzerland, the Netherlands, Japan and Hong Kong (one picture each was served); New Zealand's lists.
- **Licence read at its own source or in the national catalogue:** Washington, Japan, New York's code (a copy), Hong Kong, Hesse,
  Berlin and Hamburg (buildings), New Zealand, São Paulo.
- **From search results or our own list of sources only:** the rest.
- **Not done:** no model was drawn, no terminal compared with a photo. None of this is legal advice; read the terms again before a
  release, and keep a copy.

