# The next major airports

**For agents:** which major airports to build after Boston (KBOS): 25, searched worldwide, in order (asked by Frank,
2026-12-25). Read "The list" and "Order of work", then your airport's entry; "Fit" says what our tools lack for it. Settle
what the entry calls open, above all licences, before building. Work items: [todo/geodata.md](todo/geodata.md). Sights away
from airports: [SIGHTS.md](SIGHTS.md).

## What Boston has

The measure for the others.

- **Airport:** a laser scan of 15 points a m² (2021) in which buildings are marked; `pnpm --filter geodata scan-buildings logan` makes the
  terminals of it.
- **City:** its own open model of every building and bridge, with real roofs, in the public domain; `bostonModels.ts` reads
  it, `cityTiles.ts` puts it in the tiles.
- **Ground:** aerial photos in the public domain.

## The list

Points: data 0-5 (× 3), surroundings 0-5 (× 2), importance 0-5 (× 1), so 30 at most. Data 4 and up is similar to Boston's or
better. Surroundings and importance are a judgement. Fit is explained below; it is not in the points, but decides where to begin.

| # | Airport | Points | Data | Around | Imp. | Fit | Licence |
|---|---|---|---|---|---|---|---|
| 1 | Tokyo Haneda (RJTT) | 28.5 | 4.5 | 5 | 5 | B | Clear |
| 2 | Washington National (KDCA) | 27.5 | 4.5 | 5 | 4 | A | Clear |
| 3 | Zurich (LSZH) | 27 | 5 | 4 | 4 | B | Clear |
| 4 | San Francisco (KSFO) | 27 | 4 | 5 | 5 | C | Clear |
| 5 | Amsterdam Schiphol (EHAM) | 26 | 5 | 3 | 5 | B | Clear |
| 6 | Geneva (LSGG) | 26 | 5 | 4 | 3 | B | Clear |
| 7 | New York, LaGuardia and Kennedy (KLGA, KJFK) | 25.5 | 3.5 | 5 | 5 | C | Clear by the city's law |
| 8 | Hong Kong (VHHH) | 25.5 | 3.5 | 5 | 5 | B | Models clear, photos not |
| 9 | Frankfurt (EDDF) | 24.5 | 4.5 | 3 | 5 | B | Clear |
| 10 | Las Vegas (KLAS) | 24.5 | 3.5 | 5 | 4 | C | Clear |
| 11 | Seattle, Boeing Field and Sea-Tac (KBFI, KSEA) | 24.5 | 3.5 | 5 | 4 | C | Clear |
| 12 | Honolulu (PHNL) | 24.5 | 3.5 | 5 | 4 | C | Clear |
| 13 | Vancouver (CYVR) | 24.5 | 3.5 | 5 | 4 | C | City clear, province to read |
| 14 | Chicago, Midway and O'Hare (KMDW, KORD) | 24 | 4 | 4 | 4 | A- | Clear |
| 15 | Sydney (YSSY) | 24 | 3 | 5 | 5 | C | Clear |
| 16 | Los Angeles (KLAX) | 23.5 | 3.5 | 4 | 5 | C | Clear |
| 17 | Nice (LFMN) | 23.5 | 3.5 | 5 | 3 | C | Clear |
| 18 | Berlin (EDDB) | 23.5 | 4.5 | 3 | 4 | B | City clear, airport's state to read |
| 19 | Munich (EDDM) | 23.5 | 4.5 | 3 | 4 | B | Photos clear, buildings to read |
| 20 | Queenstown (NZQN) | 22.5 | 3.5 | 5 | 2 | D | Clear |
| 21 | Innsbruck (LOWI) | 22.5 | 3.5 | 5 | 2 | D | Clear |
| 22 | Wellington (NZWN) | 22.5 | 3.5 | 5 | 2 | D | Clear |
| 23 | Barcelona (LEBL) | 22.5 | 3.5 | 4 | 4 | C | Clear |
| 24 | Hamburg (EDDH) | 22.5 | 4.5 | 3 | 3 | B | Buildings clear, photos to read |
| 25 | Copenhagen (EKCH) | 22.5 | 3.5 | 4 | 4 | C | Photos clear, scan to read |

## Order of work

The list's order, as changed by the agent that releases maps (copy 2, 2026-12-25), after releasing five maps and trying our
sources at some of these places:

1. **Washington:** built (`kdca`, not published); open items under its entry.
2. **San Francisco, with the step for unmarked scans:** built 2026-12-26 ("Out of an unmarked scan", below). It opens the 11
   airports of fit C here; American data is public domain and our photos and heights work there. The other American ones of
   fit C need an address and a box each. Chicago can prove the marked-scan half (fit A-) on the way.
3. **Zurich:** begun. The first country-wide model; its reader serves Geneva, any other Swiss field and the Swiss sights.
4. **Haneda, later than its points say:** a new format, textures we do not use, and a denser city than Boston. Its reader
   serves the rest of Japan's model, some 210 towns.
5. **New York, Hong Kong and Los Angeles** when the kPad holds its targets over Boston (DECISIONS.md, Target device; numbers:
   PERFORMANCE.md).

Each new city in a release needs its credit first, in the store's notice and in the game (CONTENT_RELEASES.md, Maps for
players): Boston's was public domain, most here are not. **For every new airport:** `startSpace.test.ts` fails if a tree
reaches over a start. Release to the Test store and fly it in the Android test app before calling it done.

**What a map weighs** (every tile in reach at Ultra, 2026-12-25)

| Map | Its own folder | Streamed scenery |
|---|---|---|
| MSLP, Marshfield, Lake Tahoe, Norwood | 4 to 8 MB | 17, 21, 42 and 44 MB |
| Boston | 9 MB | 48 MB, and 94 MB more for the city's model |

So count on 50 to 150 MB for each city here. A flight downloads only what it passes.

## Fit with our tools

What works at any airport on Earth today, with nothing new: runways, streets, taxiways with their signs, parked airliners,
trees by region, terrain and plain buildings with heights (OpenStreetMap), all streamed. So every place here can be flown at now;
this is about making it look like itself.

| Fit | Meaning | What is missing |
|---|---|---|
| A | The scan marks its buildings; an American scan, as Logan's | A plan in `scans/`: an area and, for terminals and garages, a few outlines (seven at Washington; the rest go by size) |
| B | A model of the buildings with roofs, in a format we do not read | A reader that gives `Solid` (`place/solid.ts`): from there on `encodeCityTile` and the game are the same |
| C | A scan that does not mark buildings, or not known to | Nothing for an American scan: "Out of an unmarked scan", below. Elsewhere the list of its files |
| D | Heights of the surface as a grid, not points | The same step, from a grid: `scannedRoofs.ts` already begins from one. Coarser roofs (0.5 to 1 m) |

What stands in the way, by piece of work:

- **A city** is now a reader that gives its buildings one by one (`CityReader`, `place/cityTiles.ts`), a line in `CITY_SOURCES`
  (`place/cities.ts`) and its bounds in core `CITIES`. Boston's is 180 lines, Washington's 50, Switzerland's 110.
- **Decks that a city lacks** (`place/cityDecks.ts`; `withDecks` in `place/cities.ts`, one for each city with a scan that marks decks): each tile takes the marked
  decks (17) of its newest scan where neither the city's model, nor a plan below, nor the library has one. Less than 5 m over one of ours is the same deck, and a strip of under
  9 m beside ours is its edge. Where a deck meets ours it comes to its height over 25 m, and goes on a metre under it; one that is 1.5 m off is another road and keeps its own.
  At its end it goes on over the scan's road, up to 40 m, while our ground dips under that (`ontoGround`): our ground is too coarse for an abutment.
  It has the same underside, sides and piers as a plan's, and half the triangles.
- **What a scan marks is not the whole deck** (`wholeDecks` in `cityDecks.ts`): of SFO's AirTrain the scan marks the middle of the beam alone, of some ramps only the end. So what stands
  unmarked goes with a marked deck if it goes on from it at its height (1.2 m; 8 % steep at most), is built (no tree), 3 m or more over the ground, and under 24 m wide: wider is a roof beside the road.
  A mark counts at the height of its own points (`deck` in `scanSeen.ts`), as a roof's eaves or another road can be over them in the same metre.
- **Roads over each other:** one that is 5 m or more over another and 4 m wide is a deck of its own, not something that stands on the lower one; the lower goes on under it at its height, where the scan is blind.
  Left out: a lower road under a deck wider than 12 m, a deck of which the scan marks nothing within its tile.
- **A scan marks some terraces of houses as decks too:** a house found in a scan goes for such a deck only if more than half of it is over the deck (a quarter for our own bridges: it is their pier).
  A plan is for what this can't do: a scan without marks, a lower deck, piers at their real places.
- **Bridges** come from a scan too (`place/scannedDecks.ts`, a plan with `bridges`): the decks that it marks (17) or, where it marks
  none, the highest points inside an open map's outlines of bridges (`unmarked`, `outlines`). There the cars are among the points, and
  what stands close together would be a lump on the deck: the road is looked for twice (`clearDecks`), the second time in all the points 5 m or more over the ground and the water (lower ones are a lorry's or a sign's under it), so also those seen through a truss, without the few that are lower than what is round them (girders' feet, gaps between ties); a bridge that has more steps then, as a narrow footbridge with nets, keeps the first look. One that is mostly the water itself is newer than the scan, and is left out. A truss itself is a model over the scan's deck (`longBridgeSwingSpan`). Two plans that meet: a marked scan leaves out the other's
  outlines and the strips along them (`leaveOut`). Undersides and piers are made by
  rule. A bridge with arches, towers or cables is a model of the library, and the scan and the city's own model leave out its part
  ([MODELS.md](MODELS.md), "A model as a building of a map"). A good scan shows towers, cables and arches from the side and the front, to be read off to a few dm
  while the model is made. `piers` in a plan says where they stand, by place, for the deck over them only. A scan stops at its state's border: Virginia's has half of each Potomac bridge.
  Of a road under another a scan has at most the edge: the plan gives its line, heights and width (`lower`), read off that edge
  (`scans/tobin.json`: Boston's model ends at the city line, in the middle of the Tobin). `skip` leaves out, by outline, a bridge that
  another source has.
- **Under bridges** the game takes a top without an underside for a roof, solid down to the water: an open model that leaves out what is
  not seen from above (the lower sides of a truss's struts) makes walls of air to crash in. (Of a bridge a side that leans out by a hair
  counts as an underside, and gaps up to 5 cm between undersides as none, but not inside something closed: a roof over the point and an underside below it.) So every bridge of a source gets what it lacks when a
  tile is made (`otherSides`, `place/decks.ts`), and `check-bridges` asks the game's own code (core `CitySolids`) under each m² of deck:
  "solid air", or "no top" for a deck that one falls through, with its place and heights; and "leg ends" for a pier or tower of a bridge at the sea's height that stops
  2 m or more over the ground or the water (10 m tall or more, 3 m² or more; no deck, and no beam between two legs). The legs of Boston's bridges go on down by 5 m as the tile is made (`legsDown`), as the city's model ends some over our ground. Room under 2 m, piers, abutments and what stands
  between walls are no faults, nor is the edge of a plate whose side leans in by a hair, nor a brace that ends inside a closed post. A landmark's parts, which have one place in the tile, count as one: all are looked under, and only what one sees out of is air.
  `build-place` and `city-tiles` end with it. The terrain tiles must be in the
  same data folder: without them the ground counts as 0 m, and legs that stand on land are reported. It only warns: a fault is the source's, a map with one is better
  than none, and some may be false alarms.
- **Where a bridge meets the land** (core `deckRoads.ts`, `render/streetRibbons.ts`; the game does it as it draws, for a deck from any source, and no tile holds any of it:
  streets are OpenStreetMap's, and its licence may not come into the city tiles). A street marked as a bridge goes on over the deck under it, at the deck's height and in the
  streets' own asphalt, and so does a street that goes on from its end; one that passes below stays on the ground. The map cuts a bridge into pieces: they are joined first, and the whole
  line takes the way over the decks that costs least (`COST`), so that it changes to no other level and finds a deck that only begins up to 5 m beside it. Between two decks that go on at one
  height (a hole in the scan, or a lower deck that no scan saw under a higher one) the road goes straight over, as a strip 1.2 m thick that what passes under it stays free of: up to 80 m on a bridge, 25 m elsewhere (`SPAN`). Where the deck ends over our ground, a bank takes the road
  down: 8 % steep, else 15 %, within 45 m; it begins no wider than the deck and widens to the street on the way. The library's bridges have their road drawn, which the game knows by its colour (`hasRoad`; a new model's colour goes there, and a test asks for it), and the ground at their ends is made level with it (`banks` in `place/libraryBridges.ts`): they get neither. Railways, footbridges and a bridge whose street our data lacks get neither.
  `pnpm places check-bridges ends CITY` measures it, worst first: the gap in the drawn road and the step between deck and ground, by the old way and now. What it still
  lists has a deck or an embankment missing in the source. Ends with a gap over 2 m, and with no bank down over 1 m, 2027-01-02: Washington 12 and 26 of 732, Boston 19 and 52 of 1252, San Francisco 17 and 44 of 776.
- **A bridge at its true height** (`place/bridgeHeights.ts`, `pnpm --filter geodata scan-bridge-heights`): all of it moves with its deck, a lower
  deck and the trusses too; only what stands on the ground or in the water is stretched. Triangles over 60 m long are cut where the
  deck would else be more than 0.3 m off the scan.
- **`scanBuildings.ts` reads American scans (EPT)** and takes only points marked 6 (building) and 2 (ground) for buildings. Other countries give
  LAZ files by sheet: the points are read alike, the list of files is not.
- **Out of an unmarked scan** (2026-12-26, `place/unmarkedRoofs.ts`): roofs are found from the points alone, without outlines. A roof stops
  the light, where leaves let some through; it is smooth; it is wider than a mast; and most of it is a wide middle, where a parked
  plane is mostly body and wings. Over 12 m high, where no plane is, machines may cut a roof into narrow pieces: one counts if 15% of it
  is as even as only what is built is (0.1 m; a tree's crown has hardly any), or if it is over 30 m high and 250 m² large; and an end full
  of machines goes with the roof that it touches if it stops three quarters of the light (cypresses stop less). Tried where the scan's own marks tell how right it is (by 0.5 m cells, 2027-01-01): of
  Boston's old town 98.5% is found and 98% of what is found is right; of Logan 97% and 99%, parked airliners left out. Boston's scan is of a season without leaves:
  under evergreen trees it is not measured. **A second witness** (`place/roofWitness.ts`) looks at what only these rules for tall and ragged roofs let in and no
  outline knows: it goes if an aerial's near infrared is that of leaves (`greenAt` of the city in `scanCities.ts`: NAIP by year, public domain), or if the scan has
  no ground round it, in an area larger than a yard, which is water: a ship. What an outline knows goes only if nearly all round it is such water: a crane on a quay. Containers and cranes on land pass. The open map may not be that witness: nothing of it comes into the city layer
  (docs/DECISIONS.md). For an airport: `"unmarked": true` in its plan in `scans/`. For a whole city
  (`place/scanModels.ts`): a line in `place/scanCities.ts`, a box in core `CITIES`, and what its walls are like; its tiles are then
  measured when asked for, about a minute or two each, or beforehand with `pnpm --filter geodata city-tiles KSFO`. A free map of outlines is
  worth having there: with it every house has its own straight walls, and one height out of the scan if it is smaller than 400 m². Without
  one only what is larger than 400 m² is taken: of small houses among trees the scan makes lumps, and the open map has them.
- **A model out of a scan may have only part of a building,** yet it hides the open map's. What it leaves bare then stays as a box as high as the open map says
  (core `restsOf`), if that is at least 400 m² and a quarter of the building, and the building 9 to 40 m high: four fifths of that is built by San Francisco's scan.
  Only where the city is `scanned` in core `CITIES`: most of what Boston's or Washington's own models leave bare are courtyards and the feet of towers.
  There the open map's tile gets boxes of its own where the scan has a building standing and the model none (geodata `place/mapHeights.ts`).
- **A scan may be older than a building,** so what it says of the open map's buildings only adds (`place/mapHeights.ts`): one that the map knows no height of (OpenFreeMap
  then says 5 m) gets the scan's if that is higher. None is made lower or taken away, and a height that the map knows stays.
- **A city's own model stands at its heights from the sea** (`place/seaHeights.ts`; `CityPart.zero`: how high its 0 is), not with its lowest corner on the
  ground at its middle, which made buildings on slopes up to 45 m too high. Washington's and Boston's do; Zurich's does not yet.
- **A scan may stop at its county's border:** San Francisco's has the city, another one the airport. A plan can name both.
- **Coordinates:** Massachusetts State Plane is known (`statePlane.ts`); an ArcGIS server gives degrees when asked (`outSR=4326`), so
  Washington needed nothing. Swiss LV95 is known (`swissCoordinates.ts`, to a few cm of swisstopo's own service). Needed: Dutch
  RD, UTM (Germany, New Zealand has its own), degrees (Japan).
- **Formats:** OBJ and ArcGIS multipatch are read (`place/multipatch.ts`; faces that point any way are turned out), and CityGML LoD2
  (`place/cityGml.ts`, for Zurich; Germany's is not tried). Needed: CityJSON (Netherlands), 3D Tiles or CityGML
  (Japan), glTF (Hong Kong).
- **Walls:** Boston's and Washington's records say what walls are made of (`place/wallRecords.ts`: the finish by parcel, and the parcel under a building). Washington's name each building of a parcel without saying which, so a finish counts
  when half of them share it (the Mall's museums were all brick by one record), and large ones known to be wrong are in `KNOWN` (`washingtonRecords.ts`). They have no word for
  glass: a tall building recorded since 1980 without a wall is mostly that, and what has no record and is large is stone. San Francisco's say only the year: no glass before 1955,
  boards up to 1915. Look at a few known buildings before trusting a record. Elsewhere `bySize()` (`place/cityWalls.ts`) guesses by height and area, in American
  bricks: each region needs its own colours (`swissWalls()` has pale plaster). Roof colours come from the photo, anywhere.
- **Photo textures** (Haneda, Hong Kong, Hamburg) have no room in a city tile, on purpose: shape and colour only, for speed.
  Use them to pick each wall's colour.
- **Photos:** `defaultSources.ts` has the United States, Switzerland, the Netherlands, France, Spain, Austria, New Zealand, Berlin,
  Bavaria, Denmark (needs a key) and New South Wales (by hand). To add: Japan's PLATEAU photos, Hesse, Hamburg, Catalonia,
  Vancouver. `jp-gsi-seamlessphoto` still says "check": its terms are read now, see Haneda.
  **Having a source is not having its tiles:** the builder streams a photo only from a source with a tile address
  (`{z}/{x}/{y}`): the United States, Massachusetts, Switzerland, France, Spain (its terms allow tools only, says our list),
  Japan, Austria, Flanders and Poland (did not answer on 2026-12-25). The Netherlands, New Zealand, Berlin, Bavaria, Denmark
  and New South Wales have none yet, so Schiphol, Queenstown, Wellington, Berlin, Munich, Copenhagen and Sydney would get 10 m
  satellite photos.
- **Licences in the tiles:** all of this can sit in the `city` layer, apart from OpenStreetMap's (ODbL). Outlines for fit C must
  then not come from OpenStreetMap, or the layer falls under its licence. The American national outlines (USA Structures) have
  some 300 at Washington's and San Francisco's airports; their terms are still to be read.
- **Releases to players carry `city` tiles**; each city needs its credit first (CONTENT_RELEASES.md).

### Which American scans mark buildings

Three blocks of points at each place, 2026-12-25. Density: all returns, a square of up to 800 m.

| Place | Points a m² | Year | Buildings marked |
|---|---|---|---|
| Boston Logan | 15 | 2021 | Yes |
| Washington National | 37 | 2022 | Yes |
| Chicago: Midway, O'Hare, the Loop | 16, 12, - | 2017 | Yes |
| San Francisco: airport, downtown | 27, 152 | 2023 | No |
| Las Vegas | 19 and 17 | 2022 and 2016 | No |
| Seattle: Boeing Field, Sea-Tac, downtown | 10, 11, - | 2021 | No |
| Honolulu: airport, Waikiki | 29, - | 2020 | No |
| New York: LaGuardia, Kennedy, Manhattan | 8, 4, - | 2017, by the city's records | No |
| Los Angeles | 15 | 2023 | No |

## Airport by airport

"Sights" are those that the data named there covers, or that need only terrain and photos.

### 1. Tokyo Haneda (RJTT)
- **Data:** the national city model PLATEAU, 2025: buildings with roofs and photo textures round the terminals (26 tiles, 18 MB).
  The rest of the city partly has plain blocks only. Its aerial photos (2023) are there at the terminals, about 0.5 m a pixel.
- **Licence:** the site's own rules allow commercial use and state that the data may be used under CC BY 4.0. The other national
  photos (GSI): Public Data Licence 1.0, with credit and a note of changes; parts owned by others are excepted.
- **Fit:** B, 3D Tiles or CityGML.
- **Photos:** `jp-gsi-seamlessphoto` is sharp at the terminals (z17); no new source needed, only its terms settled in our list.
- **Sights:** the bay and its bridges, the port, runways on piles, central Tokyo with the same model.
- **Open:** how much of the bay front has roofs.

### 2. Washington National (KDCA)
- **Built** 2026-12-25: `pnpm places build KDCA`, `scans/national.json`, `place/washingtonModels.ts`. Not published yet.
- **Data:** scan of 2022, buildings marked: the airport, Crystal City. The city's 3D model of **2013** (103,073 buildings, real
  roofs, the monuments too), and its photo of 2025, 8 cm, which also has the airport's east half. Round it the national photo.
- **Not used:** the city's 3D buildings of 2024 are only outlines pulled up to one height (the Capitol has no dome). What was
  built after 2013 comes from OpenStreetMap, as anywhere: the game draws it where the city's model has nothing. Where the model still has a lower building,
  that one stays: `us-dc-roofs-2024` in defaultSources.ts counts them; those of 2024 would do for these.
- **Licence:** scan and national photo public domain; the model and the city's photo CC BY 4.0, credited in the game.
- **Sights:** the Mall, the Capitol, the monuments and museums; the river approach.
- **Bridges, the Pentagon and Rosslyn** (2026-12-25): `scans/pentagon.json`, `rosslyn.json` (large buildings only: `least`), and
  `virginia-bridges.json`, `washington-bridges.json` for some 260 parts of bridges and viaducts, 35,000 triangles.
- **Open:** walls of what the assessor has no record of (stone if large, though some is new and of glass, as 1999 K Street); the ribs of Terminal 2's vaults come out jagged; the airport's photo is soft (1.9 m a pixel): the national service has
  0.3 m (USGSNAIPPlus), but took 20 to 60 s a request that day; Planetary Computer has the same flights as tiles (SIGHTS.md, "Choosing a photo's year").
- **Learnt for the others:** look at a model before counting on it: a "3D buildings" layer may be blocks. A district needs no
  outlines at all for its buildings. A finer scan can be read to a coarser level (`depth`): 0.6 GB, not 3.

### 3. Zurich (LSZH)
- **Begun** 2026-12-25: `pnpm places build LSZH --world`, `place/swissModels.ts`. Not published yet. Any Swiss field needs only its
  box in core `CITIES`, a line in `cities.ts` and the photo's box in `onDemandTiles.ts`.
- **Data:** the national buildings, the airport's sheets in the 2025 edition, with roofs and overhangs. National scan, 2024. 10 cm
  photos, seen to be there at the airport.
- **Licence:** open, commercial use with credit to swisstopo.
- **Fit:** B, CityGML.
- **Sights:** the city and its old town, the lake, wooded hills, the first Alps, all in the same model.
- **Learnt:** no scan is needed: the model has the terminals, the midfield pier with its passenger bridges and the tower, each with
  its kind (open roof, tank, church, under the ground). A sheet of the city unpacks to over 1 GB: what is used is kept
  short beside it. Every ledge is modelled: `fine` (0.5 m) halves the triangles and brought the old town from 40 to 60 fps on the
  RTX 2060. The first visit is slow (minutes): nothing of Switzerland was made before.
- **Bridges:** from the national scan (`scans/zurich-bridges.json`, `zurich-airport-bridges.json`): it marks them, and `depth` 2 asks for
  19 MB a km². **Ground:** the usual heights are 30 m ones from space here, and swelled up under the bridges; the country's own
  2 m grid is used instead, for all of Switzerland. The city is beyond the map's own ground, where its photo is 1.6 m a pixel.
- **Open:** walls by kind and size only; the terminals' glass and names of stands not
  compared with photos; phones and laptops not tried.

### 4. San Francisco (KSFO)
- **Built** 2026-12-30: `pnpm places build KSFO --world`, `scans/san-francisco-airport.json`, `place/scanCities.ts`. Not published yet;
  a draft in the test store.
- **Data:** the best scans found, both of 2023: `CA_SanFrancisco_1_B23` for the city, `CA_CaliforniaGaps_3_B23` for the airport and what is
  round it. Photos of 2024, 60 cm. The city's outlines (2010). No open model with roofs.
- **Licence:** scan and photos public domain; outlines PDDL.
- **Sights:** the bay, both great bridges, Alcatraz, the hills, downtown. Bridges need care: a scan has their decks, not what is under.
- **Bridges:** the Golden Gate, with its arch over Fort Point, and the whole Bay Bridge, out of the scans. What stands under a bridge is one with it
  for a scan's eye, and was left out with it: the fort has a plan of its own that looks at nothing over 24 m (`below`). The Bay Bridge's eastern half needs `CA_AlamedaCo_2_2021` too, which also
  has Oakland and its airport: public domain.
- **Elevated roads**, the AirTrain's track too: by the same rule as every city's ("Decks that a city lacks", above).
- **The tunnel:** between the Bay Bridge's halves the road goes through Yerba Buena Island's tunnel (core `tunnels.ts`), which can be flown through: the upper deck's half of it, 170 m long, 20 m
  wide and 10 m high.
- **Open:** the tunnel's lower deck; walls by size and year only; the airport's own towers and
  names not compared with photos; phones and laptops not tried.

### 5. Amsterdam Schiphol (EHAM)
- **Data:** the national model 3DBAG, roofs from scans, asked at the airport: 78 buildings, up to 2024. National photos of 5 to 8 cm
  and scan.
- **Licence:** CC BY 4.0, model and photos.
- **Fit:** B, CityJSON.
- **Sights:** the canal ring, the port, polders, bulb fields, the coast. Flat.
- **Open:** the two largest terminal buildings come without usable roof heights: from the scan.

### 6. Geneva (LSGG)
- **Data:** as Zurich; the airport's own sheet is of 2020, later years come in national files.
- **Licence:** as Zurich.
- **Fit:** B, nothing more once Zurich is done.
- **Sights:** the lake and its fountain, the city, the Jura, Mont Blanc on the horizon.
- **Open:** France begins at the fence: its side needs the French scan or plain buildings.

### 7. New York, LaGuardia and Kennedy (KLGA, KJFK)
- **Data:** the city's 3D model of every building of 2014, some 100 landmarks in more detail. Scan of 2017. Photos of 2024, 60 cm.
- **Licence:** the model's page names none, which had stopped us. The city's administrative code, § 23-502 d, says public data
  sets are to be had without licence requirement or restrictions on use; the city may ask that source, version and changes are
  named. So: usable with credit. The text was read in a copy, not in the official code. A line to the city's GIS office
  (Gis-support@oti.nyc.gov) before a release is still wise.
- **Fit:** B for the city (CityGML), C for the airports.
- **Sights:** Manhattan, the bridges, the harbour and the Statue, in the city's model. New Jersey's side is not in it.
- **Open:** LaGuardia's terminals were rebuilt after both: by hand from photos, as Logan's Terminal E. So many towers need the
  speed work of downtown Boston first.

### 8. Hong Kong (VHHH)
- **Data:** the government's 3D map of the whole territory (complete since 2025), buildings, bridges and flyovers, textured or not,
  as glTF; national terrain. Photos are served at the airport.
- **Licence:** models: free, also commercial, with credit. Photos: the map service asks for the department's logo on the map, so
  not for us as it stands.
- **Fit:** B, glTF.
- **Sights:** the harbour and its towers, steep green islands, the long sea bridge, the old Kai Tak approach.
- **Open:** whether the model has the terminals (its download was not tried), and photos of the ground: Sentinel-2 until then.

### 9. Frankfurt (EDDF)
- **Data:** the state's buildings with roofs, 20 cm photos.
- **Licence:** buildings dl-de/by 2.0 (credit), photos dl-de/zero 2.0 (none needed).
- **Fit:** B, CityGML: one reader for all of Germany.
- **Sights:** Germany's one real skyline, the Main, forest up to the fence, the Taunus hills.
- **Open:** the models of large halls are often flat: compare with the terminals.

### 10. Las Vegas (KLAS)
- **Data:** two scans (2022, 2016). Photos of 2024, 60 cm.
- **Licence:** public domain.
- **Fit:** C.
- **Sights:** the Strip beside the runways, the desert, red mountains; the dam and the lake by terrain and photos.
- **Open:** towers, the great wheel and the sphere want work by hand. Trade dress of the hotels: shapes, no names or signs.

### 11. Seattle, Boeing Field and Sea-Tac (KBFI, KSEA)
- **Data:** one scan for both airports and downtown (2021). Photos of 2023, 60 cm.
- **Licence:** public domain.
- **Fit:** C.
- **Sights:** downtown and its tower, Puget Sound, lakes with floatplanes, Mount Rainier.
- **Open:** no city model found.

### 12. Honolulu (PHNL)
- **Data:** scan of 2020, airport and Waikiki. National photos of 2021 to 2023, from NOAA rather than our usual source.
- **Licence:** public domain.
- **Fit:** C.
- **Sights:** Waikiki, Diamond Head, Pearl Harbor, reefs, green cliffs.
- **Open:** nothing on photos: `us-naip` serves Hawaii (checked 2026-12-25).

### 13. Vancouver (CYVR)
- **Data:** the province's scan at the airport, 2024, 8 points a m². The city's own scan and photos, 2022.
- **Licence:** the city's: Open Government Licence. The province's: to be read.
- **Fit:** C. The airport's points mark ground and water, not buildings.
- **Sights:** mountains behind downtown, the sea, islands, a floatplane harbour.
- **Open:** photos of the airport itself, which lies outside the city.

### 14. Chicago, Midway and O'Hare (KMDW, KORD)
- **Data:** scan of 2017, buildings marked, at both airports and downtown. Photos of 2025; 30 cm in 2023.
- **Licence:** public domain.
- **Fit:** A-: as Logan for the airports, and the same for the city, which has no model of its own.
- **Sights:** the lakefront and its towers, the river, Midway's runways among houses.
- **Open:** towers from a scan alone: walls are seen badly from above. The scan is nine years old.

### 15. Sydney (YSSY)
- **Data:** the state's point clouds and aerial photos.
- **Licence:** CC BY (3.0 or 4.0, by record). The state's 3D buildings name no licence: not for us.
- **Fit:** C.
- **Sights:** the harbour, the bridge and the opera house (both by hand), beaches, Botany Bay round the runways.
- **Open:** density and year of the scan. Both come by request on a web page, not by address.

### 16. Los Angeles (KLAX)
- **Data:** scan of 2023, airport and downtown. Photos of 2024, 60 cm.
- **Licence:** public domain.
- **Fit:** C.
- **Sights:** beaches and piers, the hills, downtown, a dozen smaller airports.
- **Open:** a very large city to draw: speed first.

### 17. Nice (LFMN)
- **Data:** the national scan and 20 cm photos.
- **Licence:** Licence Ouverte 2.0, commercial use with credit.
- **Fit:** C. The French classes include buildings; not looked at here.
- **Sights:** runways in the sea, the Riviera, Monaco beyond, the Alps behind.
- **Open:** the scan at the airport could not be opened from here.

### 18. Berlin (EDDB)
- **Data:** the city's buildings with roofs; 20 cm photos that include the airport.
- **Licence:** both dl-de/zero 2.0. The airport's buildings are Brandenburg's: to be read. The city's textured mesh is closed.
- **Fit:** B, as Frankfurt.
- **Sights:** the old Tempelhof field in the city, the television tower, the river and lakes.
- **Open:** Brandenburg's terms and whether its model has the new terminal.

### 19. Munich (EDDM)
- **Data:** the state's buildings with roofs, 20 cm photos.
- **Licence:** photos CC BY 4.0; the buildings come from the same open pages, their own terms not read.
- **Fit:** B, as Frankfurt.
- **Sights:** the city 30 km off, lakes, the Alps on the horizon.
- **Open:** little to see near the airport itself.

### 20. Queenstown (NZQN)
- **Data:** surface and ground heights at 1 m (2021), photos of 10 cm (2021 and 2026).
- **Licence:** CC BY 4.0.
- **Fit:** D. Few buildings, so terrain and photos do most of it.
- **Sights:** the best valley approach here: a lake between sharp peaks.
- **Open:** a tile address for New Zealand's photos first; then the easiest of all to make look good.

### 21. Innsbruck (LOWI)
- **Data:** surface and ground heights at 0.5 m, photos of 20 cm.
- **Licence:** CC BY 4.0, "Datenquelle: Land Tirol - data.tirol.gv.at".
- **Fit:** D.
- **Photos:** Tyrol's own: Austria's tiles (`at-basemap-orthofoto`) have the photo's year printed across them (seen at Hallstatt).
- **Sights:** a runway in a narrow valley, the old town, the ski jump.
- **Open:** no model of the city found.

### 22. Wellington (NZWN)
- **Data:** surface and ground heights at 1 m (2019-20), photos of 7.5 cm (2021).
- **Licence:** CC BY 4.0.
- **Fit:** D.
- **Sights:** a runway between two bays, houses on steep hills, the harbour.
- **Open:** a model of the city was not looked for.

### 23. Barcelona (LEBL)
- **Data:** Catalonia's scan, 8 points a m² or more, and 10 cm photos of towns.
- **Licence:** CC BY 4.0.
- **Fit:** C.
- **Sights:** the great street grid, the basilica (by hand), the port, beaches, the hills.
- **Open:** whether the 10 cm photos have the airport, and the scan's classes.

### 24. Hamburg (EDDH)
- **Data:** the city's buildings with roofs, and a finer, textured set for part of them. The airport lies in the city.
- **Licence:** dl-de/by 2.0.
- **Fit:** B, as Frankfurt.
- **Sights:** the port and its cranes, the concert hall on the river, canals and warehouses.
- **Open:** the photos' terms, and where the finer set reaches.

### 25. Copenhagen (EKCH)
- **Data:** the national scan and spring photos.
- **Licence:** photos: free for any use. Scan: said to be the same, not read.
- **Fit:** C.
- **Sights:** the bridge and tunnel to Sweden, the harbour, church spires, wind turbines in the sea.
- **Open:** a key is needed for downloads; the Swedish side has no open recent photos.

## Looked at and left out

The world was searched, and the list still leans to the countries that give their data away. In South America, Africa, the Middle
East and South-East Asia nothing found so far is both good enough and clearly free to ship:

| Place | What there is | Why not now |
|---|---|---|
| São Paulo Congonhas | Scan of 10 points a m² (2017, 2020) | Published under a software licence (GPL 3.0), unclear for a map. Ask the city |
| Rio de Janeiro | Scan of 8 points a m² (2019), outlines with heights | No download or terms found. The best surroundings of any missing here: worth asking |
| Buenos Aires | Building heights by the city, CC BY 2.5 | No scan or roofs looked for |
| Mexico City, Santiago, Bogotá | Mexico's terms allow reuse with credit | No open scan of the cities found |
| Cape Town | Scans of 2021 and 2023, outlines | Scans and 3D models are on the city's price list |
| Singapore | Only public housing as open blocks | The national model can be viewed, not downloaded |
| Taipei | National 3D buildings | Partly sold; no clear terms for the buildings |
| Seoul, Dubai, Istanbul | - | Nothing open found in one search |
| Lisbon | National scan of 10 points a m² (2024), CC BY 4.0 | Next in line: no recent open photos found |
| Fukuoka, Osaka Itami, Naha | The same model as Haneda, with roofs and textures | Next in line once Haneda's reader is there |
| Melbourne | Outlines CC BY 4.0, a state-wide 3D model | Two different licences stated; not followed up |
| Luxembourg | Textured model, photos, all CC0 or open | Good data, little known |
| Vienna, Warsaw, Prague, Helsinki, Tallinn | Buildings with roofs, open | Good second row after Germany's reader. Vienna's airport lies outside its model; Warsaw's roofs unsure |
| Toronto Island, Auckland | Blocks kept up to date; 1 m heights and 7.5 cm photos | Good, less to see |
| Madrid, Málaga, Palma, Tenerife | National scan of 5 points a m² | Thinner than Barcelona's; terms of the points not read |
| Philadelphia | Textured model of 2015 | No licence found; thin scan |
| London | National scan and heights, open | No open aerial photos of the city |
| Denver, San Diego, Miami | Photos | Thin scan; none found at the airport; not in the index |
| Oslo, Tromsø, Stockholm | Open heights | Recent photos are not open |
| Iceland | - | No open scan of the towns found |
| Jackson Hole | 23 points a m² (2022), the Tetons | Not a major airport: a fine small map |

## How it was checked (2026-12-25)

Measured by us: the American scans and photos (not Hawaii's). Asked at the source: the Swiss, Dutch and Japanese models, the Swiss and
Vancouver scans, the Swiss, Dutch, Japanese and Hong Kong photos, New Zealand's lists. Licences read at their source:
Washington, Japan, New York's code (a copy), Hong Kong, Hesse, Berlin and Hamburg (buildings), New Zealand, São Paulo; the rest
from search results or our list of sources only. No model was drawn, no terminal compared with a photo. None of this is legal
advice: read the terms again before a release, and keep a copy.

Sources:
[USGS scans](https://github.com/hobuinc/usgs-lidar) ·
[PLATEAU rules](https://www.mlit.go.jp/plateau/site-policy/) ·
[Ota ward, with Haneda](https://www.geospatial.jp/ckan/dataset/plateau-13111-ota-ku-2023) ·
[GSI rules](https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html) ·
[Washington's buildings](https://www.arcgis.com/home/item.html?id=6e4d654b86f043f799e63c04a3f190ca) ·
[Swiss buildings](https://www.swisstopo.admin.ch/en/landscape-model-swissbuildings3d-3-0-beta) ·
[Dutch buildings](https://3d.bk.tudelft.nl/projects/3dbag/) ·
[San Francisco's outlines](https://catalog.data.gov/dataset/building-footprints-04ba1) ·
[New York's model](https://data.cityofnewyork.us/d/tnru-abg2) ·
[New York's law, a copy](https://nyc-laws.readthedocs.io/en/latest/nycadmincode/t23/c05/) ·
[New York's scan](https://catalog.data.gov/dataset/topobathymetric-lidar-data-2017) ·
[Hong Kong's models](https://data.gov.hk/en-data/dataset/hk-landsd-openmap-3d-visualisation-map-individualised-models) ·
[its terms](https://portal.csdi.gov.hk/csdi-webpage/doc/TNC?lang=en) ·
[its photos](https://portal.csdi.gov.hk/csdi-webpage/apidoc/ImageryMapAPI) ·
[German catalogue](https://www.govdata.de/) ·
[Hawaii's photos](https://coast.noaa.gov/htdata/raster7/imagery/HI_NAIP_2021_9668) ·
[British Columbia's scans](https://lidar.gov.bc.ca) ·
[Vancouver's scan](https://opendata.vancouver.ca/explore/dataset/lidar-2022/) ·
[New South Wales' points](https://data.nsw.gov.au/data/dataset/nsw-foundation-spatial-data-framework-elevation-and-depth-point-cloud) ·
[New Zealand's heights](https://nz-elevation.s3-ap-southeast-2.amazonaws.com/catalog.json) and
[photos](https://nz-imagery.s3-ap-southeast-2.amazonaws.com/catalog.json) ·
[Tyrol](https://tirol.gv.at/data/nutzungsbedingungen) ·
[Catalonia's scan](https://www.icgc.cat/en/Geoinformation-and-Maps/Data-and-products/Elevations/Territorial-elevations/Territorial-LiDAR) and
[photos](https://www.icgc.cat/en/Geoinformation-and-Maps/Data-and-products/Image/Local-orthophoto) ·
[São Paulo's scan](https://registry.opendata.aws/pmsp-lidar/) ·
[Portugal's scan](https://www.dgterritorio.gov.pt/sites/default/files/ficheiros-artigos/Apresentacoes/2025/5-Webinar_LiDAR_15jul2025.pdf) ·
[open city models](https://github.com/OloOcki/awesome-citygml)
