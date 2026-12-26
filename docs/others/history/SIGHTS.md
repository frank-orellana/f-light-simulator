# History: docs/SIGHTS.md

Moved out of docs/SIGHTS.md on 2026-12-26. Not default reading.

## Comments from content releases

By the agent that releases maps to players (copy 2), 2026-12-25, after releasing five maps with all their scenery and trying
our own heights and photos at some of these places. The list is good for choosing where. I disagree on what is cheap and on "Ship".

**Where I would begin**

1. **Grand Canyon.** Right first, and the cheapest: heights and photos work today, no buildings or licences to settle.
2. **Hoover Dam.** Small, so good for drones and RC: flown from the ground they stay within 1.5 km. One model by hand (the photo has the dam lying flat).
3. **Mont Blanc and Chamonix, before the Matterhorn:** its photos stream today and our heights are nearly right (below).
4. **Golden Gate**, together with San Francisco's airport and its scan step (AIRPORTS.md); the bridge by hand.
5. **Yosemite**, once steep rock is drawn better (below). Then the Matterhorn, once the Swiss heights are read.

Leave Manhattan, Paris, Tokyo and Hong Kong until cheap phones hold 30 frames a second over Boston; downtown it is 27 now.
Mix sizes: most of the top 30 are 10 km or more, made for full-size aircraft. Drones, RC and races want the small ones, such as
Mont-Saint-Michel, Neuschwanstein, Carcassonne and Kinderdijk.

**"Terrain and photos only" is not free**

- **Heights come from one source, not those in the table.** The builder reads only the world's Terrain Tiles
  (`world-terrain-tiles-aws`). The codes 3DEP1, sALTI, LHD, NZ1 and the rest each need a reader. What we get today, highest point:

  | Peak | Ours, m | Real, m | |
  |---|---|---|---|
  | Half Dome, Grand Teton | 2696, 4196 | 2694, 4199 | Right |
  | Mitre Peak, Aoraki, Zugspitze | 1676, 3740, 2956 | 1683, 3724, 2962 | Good |
  | Mont Blanc, Fuji | 4790, 3760 | 4806, 3776 | Good |
  | Eiger | 3916 | 3967 | 51 m cut off |
  | Matterhorn | 4354 | 4478 | 124 m cut off |
  | Tre Cime | 2820 | 2999 | 179 m cut off: no towers left |

- **Sheer walls smear.** A photo from above has almost nothing of a wall: El Capitan's 900 m are a strip a few pixels wide. It
  hurts Yosemite, Zion, Verdon, Étretat, Moher and Milford Sound most. Rock drawn by slope would help them all: one piece of
  work in the game, worth more than any single place here.
- **Falls, arches and overhangs** are not in any height grid: Niagara, Arches and Étretat need models by hand.
- **Pits:** the finest heights (zooms 14 and 15) have false holes, down to 32 km deep: at Rio, Hong Kong, Cape Town, Iguazu, Halong, the
  Cliffs of Moher, Auyán-tepui and in Boston's harbour. The builder fills them from zoom 13, which has none at the ten places measured
  (2026-12-25, `elevation.ts` `fillHoles`); real cliffs stay as they are. A ground tile made before that keeps its hole until built again.
- **Photos** stream only from sources with a tile address: see AIRPORTS.md, "Comments". Not yet: the Netherlands, New Zealand,
  Germany, Denmark, Finland, Luxembourg, Quebec, New South Wales. Hallstatt's tiles have the year printed across them.
- **A place without an airport** starts at its own point, facing north, on ground nobody levelled. Each needs a start chosen by hand.

**"Ship" should go: every place ships the same way**

- The 15 MB is for a place's own folder, which is 4 to 9 MB at the five built. All the scenery in reach is 17 to 48 MB, so no
  whole place fits, and none has to: it streams from the store, as now.
- All 58 "bundled" ones would be some 350 MB of folders; Android has 150 MB for places and the web 50. Pack a handful chosen for
  their looks, and list the rest online. Whether its sources may be passed on is what each row must say.
- **OpenStreetMap no longer waits for the ODbL read:** it was read on 2026-12-24 and its tiles go to players with the licence beside
  them (CONTENT_RELEASES.md, Maps for players). Only keep it out of the `city` layer. A lawyer's look is still to come.
- 100 places are some 3 GB in the store, by today's maps. Work, not space, is the limit: release a few, well.

## What changed after the second check

The first draft left some licences and coverage open. Read again on 2026-12-25, with AIRPORTS.md:

- **Up:** Manhattan (18 to 4: the city's model may be used with credit, by city law, AIRPORTS.md #7), San Francisco
  (19 to 5: city outlines PDDL), Barcelona (31 to 11) and Montserrat (54 to 32: Catalonia's own scan and 10 cm photos,
  CC BY 4.0, avoid Spain's tool-only national photos), Hallstatt (32 to 19: Upper Austria's terrain CC BY 3.0),
  Innsbruck (33 to 20: Tyrol 0.5 m heights and 20 cm photos CC BY 4.0), Mount Fuji (37 to 24) and Tokyo (52 to 27: GSI
  photos under Public Data Licence 1.0, PLATEAU CC BY), Hong Kong (38 to 25: the government's 3D models are free with
  credit; its photos are not), Dolomites (59 to 40: South Tyrol's 0.5 m terrain is CC0), Prague (72 to 48: ČÚZK data is
  CC BY 4.0 since 2023), Chicago (74 to 49: its scan marks buildings, as Logan's), Cliffs of Moher (85 to 66: Irish lidar
  CC BY 4.0).
- **Down:** Nā Pali (11 to 38): Kauaʻi has no island-wide lidar yet, only a 2013 coastal survey.
- **In:** Grand Teton and Jackson Hole (33, a 23 points a m² scan, AIRPORTS.md "left out"), Nice, the Riviera and Monaco
  (42), Wellington (59, AIRPORTS.md #22). **Out:** Bora Bora, the Faroe Islands, Wadi Rum.
- **Settled, rank unchanged:** Washington's city model CC BY 4.0; Helsinki's buildings CC BY 4.0 (boxes only); AHN CC0;
  BD TOPO Licence Ouverte 2.0 with heights; Veneto's maps IODL 2.0 but its photos view-only; Cape Town's scans and models
  are sold; Sydney's state 3D buildings name no licence; Hawaii's photos come from NOAA.

