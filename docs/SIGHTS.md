# Sights to fly at

**For agents:** 100 places to build after Boston for their sights, not their airports, worldwide, in order (asked by Frank,
2026-12-25). Its pair for airports is [AIRPORTS.md](AIRPORTS.md); where the two meet, the same data and readers serve both
("Shared with AIRPORTS.md"). Read "The list", "Order of work" and "Terrain and photos only is not free", then your place's
row and its source codes. Settle what "Catch" or "Open" names, above all licences, before building. Work items:
[todo/geodata.md](todo/geodata.md). Frank has the same table as a Claude Doc; agents work from this file.

## The list

Points: data, importance and surroundings, 1 to 5 each (D·I·S), 15 at most. Ranked by the total; data breaks ties, then
importance. Data 5: open photos under 1 m, lidar heights and buildings (or none needed), all able to ship. Data 3: open
heights, 10 m satellite photos. Data 1 to 2: little beyond the world's 30 m heights. Importance and surroundings are a
judgement. Airports are left out unless the airfield is the sight: Courchevel, Gibraltar, Lukla, and Jackson Hole, which
lies inside the park. Places already built (Boston, Marshfield, Plymouth, the kart track, the town strip) are left out.

- **Area:** S about 4 km square, M about 10 km, L about 25 km or a long strip.
- **Ship:** B bundle (every source can ship, fits the 15 MB web and phone cap); B+S bundle a small core, stream the rest;
  W bundle on Windows and Steam only (over 15 MB); S stream only (too large, or a source that cannot ship yet).
  Sizes are estimates from the cap and the 4,096-tile trial limit, not builds. Out of date: every place streams the same
  way ("Shipping", below); read the column as whether its sources may be passed on.
- **Elevation, Photos, Buildings:** source codes, explained under "Sources". "none needed" means terrain and photos
  carry the place. "hand model" means a dam, arch, tower or windmill that no data source draws well.
- **Catch:** what to settle first. "Real" marks rules for real drones or aircraft there (park bans, prohibited areas):
  they do not limit the game, but matter for missions and marketing.

58 of the 100 can be bundled (35 whole, 14 as a core, 9 on Windows only); 42 stream. 39 use OpenStreetMap buildings,
which stay streamed and apart (ODbL). 36 depend on Sentinel-2 photos (10 m) for their main ground. Left out after a second
check (2026-12-25): Bora Bora, the Faroe Islands, Wadi Rum.

| # | Place | Country | Why fly it | D·I·S | Area | Ship | Elevation | Photos | Buildings | Catch |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Grand Canyon, South Rim and Colorado River | US-AZ | Mile-deep canyon, river at the bottom, rim villages | 5·5·5 | L | W | US 10 m grid, 3DEP1 where steep | NAIP 2019 | none needed | Built, below. Real park bans drones; game only |
| 2 | Matterhorn and Zermatt | CH | Iconic peak, glaciers, car-free village | 5·5·5 | M | B+S | sALTI | SWI | sB3D | Credit swisstopo on screen |
| 3 | Yosemite Valley | US-CA | Granite walls, El Capitan, Half Dome, waterfalls | 5·5·5 | M | B | 3DEP1 | NAIP | OSM | Park drone ban (real world) |
| 4 | Manhattan and New York Harbor | US-NY | Skyline, Statue of Liberty, bridges, rivers | 5·5·5 | M | S | 3DEP1 | NAIP | NYC3D | City model free with credit by city law; heavy city |
| 5 | Golden Gate Bridge and San Francisco Bay | US-CA | Bridge, Alcatraz, hills, fog-belt coast | 5·5·5 | M | B+S | 3DEP1 | NAIP | SF outlines + scan | City outlines PDDL; roofs from the scan (built, AIRPORTS.md) |
| 6 | Jungfrau region and Lauterbrunnen valley | CH | Eiger, Mönch, Jungfrau, 72 waterfalls valley | 5·5·5 | M | B+S | sALTI | SWI | sB3D | Credit swisstopo |
| 7 | Mont Blanc and Chamonix valley | FR | Highest Alps peak, Aiguille du Midi, glaciers | 5·5·5 | L | W | LHD | BDO | BDT | LiDAR HD gaps in restricted zones |
| 8 | Amsterdam historic centre | NL | Canal rings, low flat city, harbour | 5·5·4 | M | B | AHN | PDOK | 3DBAG | 3DBAG credit wording is fixed |
| 9 | Paris centre, Eiffel Tower to Notre-Dame | FR | Seine, Eiffel Tower, dense skyline | 5·5·4 | M | S | LHD | BDO | BDT | Central Paris is restricted airspace (real) |
| 10 | Mont-Saint-Michel and its bay | FR | Tidal island abbey, sand flats | 5·5·4 | S | B | LHD | BDO | BDT | None found |
| 11 | Barcelona, Sagrada Família and Montjuïc | ES | Beach city between hills and sea | 5·5·4 | M | B+S | ICGC | ICGC 10 cm | Scan / OSM | Catalonia data CC BY 4.0; basilica by hand |
| 12 | Lake Lucerne and Mount Pilatus | CH | Lake fjords, steepest cogwheel railway, old town | 5·4·5 | L | B+S | sALTI | SWI | sB3D | None found |
| 13 | Zion Canyon | US-UT | Narrow red canyon, Angels Landing | 5·4·5 | M | B | 3DEP1 | NAIP | OSM | Park drone ban (real world) |
| 14 | Milford Sound, Fiordland | NZ | Fiord walls, Mitre Peak, waterfalls | 5·4·5 | M | B | NZ1 | LINZ | none needed | Credit LINZ CC BY |
| 15 | Queenstown and the Remarkables | NZ | Lake town between ski peaks | 5·4·5 | M | B | NZ1 | LINZ | OSM | None found |
| 16 | Aoraki / Mount Cook | NZ | NZ's highest peak, Tasman Glacier | 5·4·5 | L | W | NZ1 | LINZ | none needed | None found |
| 17 | Neuschwanstein Castle and Alpsee | DE-BY | Fairy-tale castle above lakes | 5·4·5 | S | B | DGM1-BY | DOP-BY | LoD2-BY | Credit Bayerische Vermessungsverwaltung |
| 18 | Zugspitze and Garmisch-Partenkirchen | DE-BY / AT | Germany's highest peak, Eibsee | 5·4·5 | M | B | DGM1-BY + AT-ALS | DOP-BY + bmap | LoD2-BY | Austrian side under separate CC BY |
| 19 | Hallstatt and the Dachstein | AT | Lake village under limestone walls | 5·4·5 | M | B | OOE-DGM | bmap | OSM | Upper Austria terrain CC BY 3.0 |
| 20 | Innsbruck and the Nordkette | AT | Alpine city with peaks straight above | 5·4·5 | M | B | TIRIS 0.5 m | Tirol 20 cm | OSM | CC BY 4.0, credit Land Tirol |
| 21 | Courchevel altiport and Trois Vallées | FR | Sloped mountain runway in a ski resort | 5·4·5 | M | B | LHD | BDO | BDT | Airport exception; runway from OurAirports |
| 22 | Monument Valley | US-AZ / UT | Sandstone buttes on open desert | 4·5·5 | L | W | US 10 m grid, 3DEP1 where steep | NAIP 2011 | none needed | Built, below. Navajo Nation park rules (real world) |
| 23 | Sydney Harbour, Opera House and Bridge | AU-NSW | Harbour, bridge, Opera House, beaches | 4·5·5 | M | B+S | NSW points | NSW | OSM | State 3D buildings name no licence; bridge and Opera House by hand |
| 24 | Mount Fuji and Lake Kawaguchi | JP | Perfect volcano cone over lakes | 4·5·5 | L | S | GSI5 | GSI | PLATEAU / OSM | GSI photos PDL 1.0 with credit; Survey Act note open |
| 25 | Hong Kong Victoria Harbour | HK | Peak above the harbour skyline | 4·5·5 | M | S | GLO30 (+ HK DTM) | S2 | HK3D | Models free with credit; photos need a logo, so S2 |
| 26 | Washington DC National Mall | US-DC | Capitol, monuments, Potomac | 5·5·3 | M | B | 3DEP1 | DC photo 2025 | DC3D | Begun (below); P-56 (real) |
| 27 | Tokyo, Shinjuku to Tokyo Tower | JP | Dense megacity skyline, bay | 5·5·3 | M | S | GSI5 | GSI + PLATEAU | PLATEAU | CC BY; same reader as Haneda |
| 28 | Hoover Dam and Black Canyon | US-NV / AZ | Dam, bypass bridge, canyon river | 5·4·4 | S | B | 3DEP1 | NAIP | hand model | Built, not published (below) |
| 29 | Horseshoe Bend and Lake Powell | US-AZ | River loop, Glen Canyon Dam | 5·4·4 | M | B | 3DEP1 | NAIP | none needed | None found |
| 30 | Verdon Gorge | FR | 700 m deep turquoise canyon | 5·3·5 | M | B | LHD | BDO | none needed | None found |
| 31 | Bonifacio and the Corsican south coast | FR | Town on white cliffs over the sea | 5·3·5 | M | B | LHD | BDO | BDT | LiDAR HD Corsica coverage to check |
| 32 | Montserrat mountain and monastery | ES | Serrated rock massif with a monastery | 5·3·5 | S | B | ICGC | ICGC | OSM | Catalonia data CC BY 4.0 |
| 33 | Grand Teton and Jackson Hole | US-WY | Jagged range over a valley and lakes | 5·3·5 | L | W | 3DEP1 (23 pts/m²) | NAIP | none needed | Airport sits inside the park; terrain does the work |
| 34 | Arches and Canyonlands, Moab | US-UT | Arches, mesas, Colorado River | 5·3·5 | L | W | 3DEP1 | NAIP | none needed | Arches need hand models |
| 35 | Mount Rainier | US-WA | Glaciated volcano over forests | 5·3·5 | L | W | 3DEP1 | NAIP | none needed | None found |
| 36 | Big Sur and Bixby Bridge | US-CA | Coast road on cliffs | 5·3·5 | L | W | 3DEP1 | NAIP | none needed | None found |
| 37 | Niagara Falls | US-NY / CA-ON | Horseshoe Falls, gorge, two cities | 4·5·4 | S | B | 3DEP1 + HRDEM | NAIP + CA-OGL | OSM | Canadian side mixes two licences |
| 38 | Nā Pali Coast, Kauaʻi | US-HI | Sea cliffs, valleys, waterfalls | 4·4·5 | M | B | NOAA 2013 coast + 3DEP 10 m | NAIP (NOAA) | none needed | No island-wide lidar on Kauaʻi yet |
| 39 | Teide National Park, Tenerife | ES | Volcano above clouds, lava fields | 4·4·5 | L | W | CNIG | PNOA | none needed | PNOA download method |
| 40 | Dolomites, Tre Cime di Lavaredo | IT | Three famous rock towers | 4·4·5 | M | S | BZ 0.5 m | S2 (BZ photos to check) | none needed | South Tyrol terrain CC0; its photos and the Veneto side not cleared |
| 41 | Vancouver, Stanley Park and the North Shore | CA-BC | City between ocean and mountains | 4·4·5 | M | B+S | Vancouver scan | Vancouver 2022 | OSM | City data OGL; North Shore is the province's, to read |
| 42 | Nice, the Riviera and Monaco | FR / MC | Coast road, Monaco harbour, Alps behind | 4·4·5 | M | B+S | LHD | BDO | BDT / OSM | Monaco itself not in French data |
| 43 | Denali | US-AK | North America's highest peak | 4·4·5 | L | S | IfSAR 5 m (3DEP) | S2 / NAIP (check) | none needed | NAIP coverage of Alaska limited |
| 44 | Berlin Mitte | DE-BE | Reichstag, Brandenburg Gate, TV tower | 5·4·3 | M | B | DGM1-BE | DOP-BE | LoD2-BE | Restricted airspace over government (real) |
| 45 | Cologne Cathedral and the Rhine | DE-NW | Gothic cathedral, river bridges | 5·4·3 | S | B | DGM1-NW | DOP-NW | LoD2-NW | None found |
| 46 | Copenhagen harbour | DK | Harbour, Nyhavn, Little Mermaid | 5·4·3 | M | B | DHM-DK | DK-ortho | DK-bldg | Needs free API key |
| 47 | Rotterdam skyline and port | NL | Erasmus Bridge, Europe's largest port | 5·4·3 | M | B | AHN | PDOK | 3DBAG | None found |
| 48 | Prague old town and castle | CZ | River city, castle, bridges | 5·4·3 | M | B+S | CZ-DMR | CZ-ortho | CZ roofs / OSM | ČÚZK open data CC BY 4.0 since 2023 |
| 49 | Chicago Loop and lakefront | US-IL | Skyscrapers on Lake Michigan | 5·4·3 | M | B+S | 3DEP1 | NAIP | Scan (marked) | Scan marks buildings, as Logan; 2017 data |
| 50 | Kennedy Space Center and Cape Canaveral | US-FL | Launch pads, vehicle assembly building | 5·4·3 | M | B | 3DEP1 | NAIP | hand models | Restricted airspace (real) |
| 51 | Helsinki waterfront and Suomenlinna | FI | Sea fortress islands, cathedral | 5·3·4 | M | B | NLS2 | NLS | HEL3D | Helsinki 3D CC BY 4.0, boxes only; NLS key needed |
| 52 | Luxembourg City old town and gorge | LU | Fortress city over a deep river gorge | 5·3·4 | S | B | LU-LiDAR | LU | OSM | None found |
| 53 | Étretat cliffs | FR | Chalk arches on the Channel | 5·3·4 | S | B | LHD | BDO | BDT | None found |
| 54 | Quebec City old town and Montmorency Falls | CA-QC | Walled city above the St Lawrence | 5·3·4 | M | B | QC-LiDAR | QC | OSM | None found |
| 55 | Florida Keys and Seven Mile Bridge | US-FL | Island chain, long bridges, clear water | 5·3·4 | L | S | 3DEP1 | NAIP | OSM | Long corridor, split into tiles |
| 56 | Mount Rushmore and the Black Hills | US-SD | Carved presidents, granite hills | 5·3·4 | M | B | 3DEP1 | NAIP | none needed | Carving needs lidar or a hand model |
| 57 | Mount St. Helens | US-WA | Blown-out volcano crater | 5·3·4 | M | B | 3DEP1 | NAIP | none needed | None found |
| 58 | Diamond Head and Waikiki | US-HI | Crater beside a beach city | 5·3·4 | M | B+S | 3DEP1 | NAIP (NOAA) | OSM / scan | Hawaii photos come from NOAA, not our NAIP source |
| 59 | Wellington harbour and hills | NZ | Harbour city on steep hills, Cook Strait winds | 5·2·5 | M | B | NZ1 | LINZ 7.5 cm | OSM | Runway between two bays (in AIRPORTS.md) |
| 60 | Seattle waterfront and Space Needle | US-WA | Skyline, Puget Sound, ferries | 4·4·4 | M | B+S | 3DEP1 | NAIP | OSM / scan | Scan does not mark buildings; no city model |
| 61 | Tatra Mountains and Morskie Oko | PL / SK | Granite peaks and glacial lakes | 4·3·5 | M | B | NMT-PL | GUGiK | none needed | Slovak side not covered |
| 62 | Venice and its lagoon | IT | Canal city on water, islands | 3·5·4 | M | S | GLO30 | S2 / OAM | OSM | Veneto maps IODL 2.0; its photos view-only |
| 63 | London, Thames from Westminster to Tower Bridge | GB-ENG | Parliament, Tower Bridge, river bends | 3·5·4 | M | S | EA1 | EA (patchy) + S2 | OS / OSM | APGB photos not open; restricted airspace (real) |
| 64 | Gibraltar Rock and airport | GI / ES | Runway crossing a road under the Rock | 3·4·5 | S | S | GLO30 | PNOA + S2 | OSM | Airport exception; no open Gibraltar photos |
| 65 | Lake Como | IT | Long alpine lake, villas | 3·4·5 | L | S | GLO30 | S2 | OSM | Lombardy licenses per dataset, CC BY or NC-ND |
| 66 | Cliffs of Moher | IE | 200 m sea cliffs | 3·4·5 | S | S | IE-LiDAR (check) | S2 | none needed | Irish lidar CC BY 4.0; tiles at the cliffs not confirmed |
| 67 | Lofoten islands, Reine | NO | Peaks rising from the sea, fishing villages | 3·4·5 | L | S | KHN | S2 | OSM | Norway photos restricted (source table) |
| 68 | Geirangerfjord | NO | Fjord, waterfalls, hairpin road | 3·4·5 | L | S | KHN | S2 | none needed | Norway photos restricted |
| 69 | Banff, Lake Louise and Moraine Lake | CA-AB | Turquoise lakes under the Rockies | 3·4·5 | L | S | HRDEM | S2 | none needed | HRDEM coverage to check |
| 70 | Santorini caldera | GR | Cliff villages on a flooded volcano | 2·5·5 | M | S | GLO30 | S2 | OSM | Weak open data |
| 71 | Rio de Janeiro, Sugarloaf and Christ the Redeemer | BR | Granite peaks, beaches, city | 2·5·5 | L | S | GLO30 | S2 | OSM | City has a 2019 scan with no terms: worth asking |
| 72 | Machu Picchu and the Urubamba valley | PE | Inca city on a ridge | 2·5·5 | M | S | GLO30 | S2 | OSM | Real-world drone ban; weak open data |
| 73 | Cape Town and Table Mountain | ZA | Flat-topped mountain over a harbour | 2·5·5 | L | S | GLO30 | S2 | OSM | City scans and models are sold, not open |
| 74 | Khumbu valley, Lukla to Everest view | NP | World's highest peaks; Lukla's steep airstrip | 2·5·5 | L | S | HMA8 / GLO30 | S2 | none needed | Airport exception; HMA DEM coverage to check |
| 75 | Kinderdijk windmills | NL | 19 windmills along polder canals | 5·3·3 | S | B | AHN | PDOK | 3DBAG | Windmills need hand models |
| 76 | Bruges historic centre | BE-VLG | Medieval canals and belfry | 5·3·3 | S | B | DHMV | BE-VLG | GRB3D | GRB 3D terms to check |
| 77 | Carcassonne citadel | FR | Walled medieval city | 5·3·3 | S | B | LHD | BDO | BDT | Towers need hand models |
| 78 | Las Vegas Strip | US-NV | Casino skyline in the desert | 4·4·3 | M | B+S | 3DEP1 | NAIP | OSM / scan | Hotel shapes only, no names or signs |
| 79 | Edinburgh Castle and Arthur's Seat | GB-SCO | Castle rock, old town, volcano hill | 3·4·4 | M | S | SRSP | S2 | OS / OSM | Scottish lidar coverage partial |
| 80 | Kyoto, Arashiyama to Kiyomizu-dera | JP | Temples, bamboo hills, river | 3·4·4 | M | S | GSI5 | GSI (check) | OSM | Survey Act review |
| 81 | Lake District, Scafell Pike and Derwentwater | GB-ENG | England's highest fells and lakes | 3·3·5 | L | S | EA1 | S2 | none needed | Open photo coverage patchy |
| 82 | Isle of Skye, Storr and Quiraing | GB-SCO | Basalt pinnacles and landslip cliffs | 3·3·5 | L | S | SRSP | S2 | none needed | Scottish lidar coverage partial |
| 83 | Skógafoss and Eyjafjallajökull | IS | Waterfall under a glacier volcano | 3·3·5 | M | S | ArcticDEM | S2 | none needed | Icelandic photo terms to check |
| 84 | Jökulsárlón glacier lagoon | IS | Icebergs drifting to the sea | 3·3·5 | M | S | ArcticDEM | S2 | none needed | Icelandic photo terms to check |
| 85 | Amalfi Coast | IT | Villages stacked on sea cliffs | 2·4·5 | L | S | GLO30 | S2 | OSM | Weak open data |
| 86 | Cinque Terre | IT | Five cliff villages, terraced hills | 2·4·5 | M | S | GLO30 | S2 | OSM | Liguria open data to check |
| 87 | Mount Etna | IT | Active volcano over Sicily | 2·4·5 | L | S | GLO30 | S2 | none needed | Weak open photos |
| 88 | Meteora monasteries | GR | Monasteries on rock pillars | 2·4·5 | S | S | GLO30 | S2 | OSM | Weak open data |
| 89 | Halong Bay | VN | Limestone islands in emerald water | 2·4·5 | L | S | GLO30 | S2 | none needed | Weak open data |
| 90 | Iguazu Falls | AR / BR | 275 falls along a horseshoe | 2·4·5 | M | S | GLO30 | S2 | none needed | Weak open data |
| 91 | Torres del Paine | CL | Granite towers, glacial lakes | 2·4·5 | L | S | GLO30 | S2 | none needed | Weak open data |
| 92 | Victoria Falls | ZM / ZW | Mile-wide falls and gorge | 2·4·5 | M | S | GLO30 | S2 | none needed | Weak open data |
| 93 | Cappadocia, Göreme | TR | Rock chimneys, balloon flights | 2·4·5 | M | S | GLO30 | S2 | OSM | Weak open data |
| 94 | Whitsundays and Whitehaven Beach | AU-QLD | Islands, swirl beach, reef | 2·4·5 | L | S | ELVIS | S2 (QLD check) | none needed | QLD imagery terms to check |
| 95 | Toronto, CN Tower and the Islands | CA-ON | Tower, lakefront, island airport nearby | 3·4·3 | M | S | HRDEM | ON (check) | TOR3D / OSM | Ontario imagery licence marked check |
| 96 | Seven Sisters and Beachy Head | GB-ENG | White chalk cliffs | 3·3·4 | M | B+S | EA1 | EA (patchy) + S2 | none needed | Open photo coverage patchy |
| 97 | Rome historic centre | IT | Colosseum, Vatican, Tiber | 2·5·3 | M | S | GLO30 | S2 | OSM | Restricted airspace (real); weak open photos |
| 98 | Pyramids of Giza | EG | Pyramids and Sphinx at the desert edge | 2·5·3 | S | S | GLO30 | S2 | hand models | Real-world drone permits; weak open data |
| 99 | Dubai, Burj Khalifa and Palm Jumeirah | AE | Tallest tower, man-made islands | 2·5·3 | L | S | GLO30 | S2 | OSM / Overture | Weak open data; buildings ODbL |
| 100 | Uluru-Kata Tjuta | AU-NT | Sandstone monolith in the desert | 2·4·4 | M | S | ELVIS (check) | S2 | none needed | Cultural restrictions on images (real) |

## Order of work

By the agent that releases maps (copy 2, 2026-12-25), after releasing five maps and trying our heights and photos at some of
these places:

1. **Grand Canyon** (built 2026-12-29, below). The cheapest: heights and photos only. The photo's year had to be chosen first.
2. **Monument Valley** (built 2026-12-29, below). Cheaper still: mostly flat desert.
3. **Hoover Dam** (built 2026-12-31, not published, below). Small, so good for drones and RC (flown from the ground they stay within 1.5 km).
4. **Mont Blanc and Chamonix, before the Matterhorn:** its photos stream today and our heights are nearly right (below).
5. **Golden Gate**, with San Francisco's airport and its scan step (AIRPORTS.md); the bridge by hand.
6. **Yosemite**: steep rock is drawn better now (below). Then the Matterhorn (the Swiss 2 m heights are read now).

Leave Manhattan, Paris, Tokyo and Hong Kong until the kPad holds its targets over Boston (DECISIONS.md, Target device). Mix
sizes: most of the top 30 are 10 km or more, made for full-size aircraft; drones, RC and races want small ones, such as
Mont-Saint-Michel, Neuschwanstein, Carcassonne and Kinderdijk.

## The National Mall

Begun 2026-12-26 (Frank's report 1226-VCYSM), not published: `pnpm places build national-mall`, settings in
`place-settings/national-mall.json`; pictures and speed by `pnpm shot` and `pnpm bench` with `--map national-mall`.

- **Ground:** the city's photo of 2025 along the Mall at 0.5 m a pixel, packaged; wider round it, streamed. The terrain is as fine as an
  airport's under packaged photos of zoom 17 and more, its shape kept (`closeGround` in `plan.ts`: any place without an airport), in circles along each such area:
  one round the whole Mall was mostly ground beside it, and 66,000 of 246,000 triangles.
- **From another map:** Washington National names the same strip as an area of sharp ground (`detailPolygons` in `place-settings/kdca.json`), streamed:
  the same photo and buildings wherever the flight starts; only the finer terrain and the sun at ten are the Mall's own map's.
- **Buildings:** the city's model of 2013, as at Washington National (AIRPORTS.md). A landmark that it has as a box, and the World War II Memorial, which it leaves out, are models of the library in its stead,
  measured from the laser scan of 2014: change them in the model editor. `washingtonLandmarks.ts` says where each stands (docs/MODELS.md, "A model as a building of a map"). Such a part may name its own
  shape for far away (`far`; what it is made of needs a top, or it is not solid), show whole on every graphics level (`whole`), and clear the open map's buildings beside it (`clears`).
- **The Lincoln Memorial** has its stairs in two flights with a landing 5 m deep between them, step by step, the urns, the plaza's low steps and hedges, fluted columns,
  wreaths, garlands and a crest: 10,400 triangles near by, 240 far away. Inside are three chambers under a ceiling at 18.3 m,
  parted by two rows of four fluted Ionic columns, 15.24 m high (the National Park Service's published count and sizes). No sun reaches
  them, and upright faces in the shade all look alike, so the flutes' and scrolls' dark sides are parts of the darker stone. Its plan and heights are the scan's, to 0.3 m; a photo of Frank's was for reference only, not in the repo.
- **The Jefferson Memorial** (6,200 and 180): the round steps, 54 columns, the portico, the dome, the room open on four sides with the statue in it, the front steps and the
  wall round the lawn, from the same scan. **The Washington Monument** (1,000 and 90): its two stones (the step in colour 45.7 m up is real), eight windows, fifty flags, of the published sizes,
  and the lodge on 15th Street, the small house on the lawn east of it.
- **The Capitol** (10,500 and 380): the dome with its ring of columns, drum and lantern, the two small domes, the wings with their porticoes, the stairs on the east, and the west
  terrace with the great stairs down to the Mall. **The White House** (7,500 and 130): both porticoes, the bow with its curved stairs, the colonnades and the two wings. The East Wing
  stands though it was taken down in October 2025: the photo of the ground is older. The South Lawn is open where the photo shows
  grass, fence to house (`featureAreas.treeless`); trees still hide the Oval Office from the garden.
- **The World War II Memorial** (12,800 and 180): 56 pillars with wreaths, the ramps, two pavilions with eagles, the Freedom Wall between its waterfalls, the entrance from 17th Street.
  The height of its flagpoles, 24 m, is a guess. The settings keep trees off it (`featureAreas.treeless`).
- **The museums:** the Castle, Air and Space, American History, the National Gallery's West Building, the Hirshhorn, African American History, Arts and Industries and others are
  the Tiltshift library's (SOURCES.md, "A landmark into a city"). Made by hand, as the library's are wrong in shape: **Natural History** (its dome 27 m wide, not 42, and 15 m farther south;
  brown tile on stepped stone, slate roofs), the **National Archives** (columns on all four sides under a block without windows) and the **National Gallery's East Building** (bare marble, sharp towers,
  glass pyramids in the plaza). Known faults of the library's Castle: its highest tower is 4 m too low, its end wings some metres too high.
- **Water:** OpenStreetMap's outlines (`waterSource` in the settings), which lie within a metre of the photo's pools; the game draws the shore
  where they are. The hydrography of the USGS, in cells of 5 m, left a soft edge and a strip of the photo's green water. Ponds and fountains narrower than 8 m stay the photo's.
- **Parts made by hand:** a part's corners must not lie just below its own ground point: the game takes those down to its foundation (1.2 m), so it is counted from its lowest
  ground. One part on another ends a hair below it, or it is hollow to fly into. A part made whole may be lower than 2 m, and as large as another.
- **Level ground under one:** the elevation grid smears a terrace out over what is beside it. The landmarks name their level ground (`LANDMARK_GROUND` in `washingtonLandmarks.ts`; `Levelled` in `terrain.ts`),
  and every place's terrain file is built with it, and the world's tiles of zoom 14 and 15 (`levelled.ts` has all of it).
- **Starts:** no runway, so full-size airplanes start flying over the Potomac; the Tourer on floats on the river; the others on lawns
  and at the foot of the Lincoln Memorial (core `starts.ts`).
- **Sun:** at ten in the morning, by the place's own `sunHour` (8 to 16; every other map has noon): the Lincoln Memorial looks east, and at noon its front
  is in the shade. The photo was taken at about 10:45; at that hour the front is duller.
- **Shadows in the photo:** the Monument's own, 169 m high and in another direction than the game's, is lifted out of the photo as the tiles are made
  (`photoShadows.ts` in the geodata tool: its outline from the Monument's size, the colours measured beside it). The trees' stay: bare branches, ragged and drawn over by
  the branches themselves, have no outline to lift, and most lie under the game's trees.
- **Cost** (Medium): 170,000 to 295,000 triangles in 67 to 116 draws, against 202,000 in 42 downtown in Boston. At the Monument, the most: trees 135,000 in 55 draws,
  ground 62,000 in 4, world photos' ground 39,000 in 12, buildings 45,000. The six made by hand are 44,000 with all of them near by, 1,150 far away. 10.5 MB packaged.
  Quest 3's browser (Medium, 1280×670, not VR), before and after the Capitol, White House and WWII Memorial were made by hand: 4.3 → 4.6 ms a picture right in front
  of the Capitol, 6.9 → 6.6 at the White House, the same at the WWII Memorial (6.0) and from the air (5.7). On phones: PERFORMANCE.md, "National Mall".
- **Open:** the paths. The photo shows the works at the Lincoln Memorial of 2025.

## The Grand Canyon

Built 2026-12-29, not published: `pnpm places build grand-canyon`, settings in `place-settings/grand-canyon.json`; pictures by `pnpm shot`,
scenes `canyonRim`, `canyonFromAir`, `canyonRiver` and `canyonFlight` of `pnpm bench`, with `--map grand-canyon`. Heights and photo only.

- **Area:** 14.3 km square, its middle on the Tonto platform between rim and river (36.088, -112.100), so that all of it is worth flying over: the South Rim from
  Hopi Point to Yaki Point, both rim trails, Plateau Point, the river from both sides of Phantom Ranch, and O'Neill Butte, Zoroaster, Cheops and Isis.
- **Start:** on the rim north-west of Shoshone Point, 9 m from its trail (OpenStreetMap; the spot itself has no name: 36.05489, -112.07492), looking north-east along the canyon and its temples.
  The ground hides nothing lower than 21° below the pilot's eye and 14° below the camera behind the airplane. It is level for 4 m, then falls away: the RC trainer
  is in the air after 4 m at full throttle (1 m lower than it stood), 8 m at half (6 m lower). A parked RC airplane stays: it moves 0.2 m in 3 minutes in the trainer mode, 0.6 m in acro.
  That is rare on the rim, and a metre or two decides it: airplanes have no parking brake, so on 1° they creep until the slope takes them. Found by calculation over the finest ground, with the flight model standing for 3 minutes at
  each spot: it stays, room to take off, no trees, and the ground in front hiding as little of the canyon as possible; the best of four viewpoints were then compared in pictures. The finer ground and the trees' square follow the pilot, so after moving a start build with
  `--only=ground,terrain,features`, and check it again on the new ground. A start decides the first view: from eyes 1.7 m up, ten metres further back the flat ground hides
  all the depth. Other starts: Boat Beach on the river, Plateau Point 390 m above it, and in the air over the rim for full-size airplanes (no runway).
  On the first two (a slope of 3 to 6 %) the airplane stands across the slope, where its wheels grip: it stays too (0.1 m in 17 s with the brakes off).
- **The origin's height is 2,400 m,** not the ground's at the origin (about 1,000): the distant mountains are looked for, and fade, from the origin's height, so
  from down there the North Rim hung in the air as an upside-down strip (TERRAIN.md, "Distant mountains"). Built with 2,218 m, the rim's, it is too low over it and is not drawn. The game's height readout still starts at 0.
- **Heights** (US 10 m grid; the 1 m heights moved the tops by 3 ft or less), ours against published ones; no false pits:

  | Place | Ours | Published |
  |---|---|---|
  | Phantom Ranch | 776 m | 776 m |
  | Cheops Pyramid | 5,401 ft | 5,401 ft |
  | O'Neill Butte | 6,069 ft | 6,071 ft |
  | Zoroaster Temple | 7,115 ft | 7,123 ft |
  | Isis Temple | 6,973 ft (grid 6,997) | 7,006 ft |
  | Bright Angel trailhead | 2,084 m, 2,091 within 100 m | 2,093 m |
  | South Kaibab trailhead | 2,195 m, 2,205 within 100 m | 2,213 m |

  Published: the [National Park Service](https://www.nps.gov/grca/planyourvisit/trail-distances.htm) for trailheads and ranch, Wikipedia for the tops. A top is the highest within 100 m.
- **Photo:** NAIP of 2019, the only year without black shadows on the walls ("Choosing a photo's year"). A wall keeps the photo's
  detail, and its shape comes from the 1 m heights ("Sheer walls smear"). Thin rock layers on an upright wall are in neither: it is fluted, not banded.
- **Trees:** the land cover's, dense on the rim, cottonwoods at Boat Beach; none on slopes over 45°, a rule for every place (`steep.ts`);
  15,000 of the place's own, within 800 m of the start (`treeReach_m`), and beyond them the world's thinner forest. The usual 2,500 m
  made 115,000, and from the air as much again to draw as all the rest (PERFORMANCE.md, "A place's own forest, seen from the air"). None on the strip in front of the start (`featureAreas.treeless`). **Water:** the USGS's river outline.
- **Sun:** at eleven, near the hour of the photo.
- **Cost:** 4.2 MB packaged, 23 files. Ground of 726,000 triangles (the Mall: 246,000): rough ground cannot be simplified. Keep packaged photos of zoom 17 and more small in such a place, as each gets
  ground 4 m apart and a ring of 8 m: with four of up to 1.2 km it was 1,459,000 triangles and 12 MB and looked the same. The wider sharp photos are streamed.
  Measured with the start still at Hopi Point and 850,000 triangles of ground, drawn from the rim, the river and in flight: 562,000, 407,000 and 431,000 triangles on Medium. The kPad does 47, 60 and 51 fps on Medium, the S21 Ultra 100, 102 and 87 on High.
- **Not included:** the airport, KGCN, is 15 km south of the middle, outside the square: it would be a map of its own, or this one moved off the river.

## Monument Valley

Built 2026-12-29, not published: `pnpm places build monument-valley`, settings in `place-settings/monument-valley.json`; scenes `valleyMittens`, `valleyFromAir`,
`valleyWestMitten` and `valleyFlight` of `pnpm bench`, with `--map monument-valley`. Heights and photo only.

- **Area:** 14.3 km square, its middle at the foot of West Mitten (37.0, -110.095): both Mittens, Merrick Butte, the visitor centre, Sentinel, Mitchell and Eagle Mesa, Brighams Tomb,
  Castle Rock, John Ford's Point, Rain God Mesa and Spearhead. Outside it, to the south: the Totem Pole and Hunts Mesa.
- **Start:** the visitor centre's rim, with West Mitten, East Mitten and Merrick Butte side by side, the view of the postcards. The RC trainer is off the ground after 6 m, at full or half throttle.
  Other starts: John Ford's Point (16 m at full throttle, 20 m at half; the car park beside it slopes, and an airplane left alone there rolls away), and in the air to the west
  for full-size airplanes (no runway).
- **The origin's height is 1,550 m,** the lowest ground round the starts, though the ground at the origin is higher and the visitor centre is at 1,712 m. The distant mountains,
  which made the canyon's origin high, stand well from here. The game's height readout still starts at 0.
- **Heights** (US 10 m grid; the 1 m heights moved the tops by 6 ft or less), ours (the highest within 100 m) against [published ones](https://en.wikipedia.org/wiki/List_of_rock_formations_in_Monument_Valley), in feet; no false pits:

  | Place | Ours | Published |
  |---|---|---|
  | West Mitten Butte | 6,152 | 6,176 |
  | East Mitten Butte | 6,210 | 6,226 |
  | Merrick Butte | 6,204 | 6,206 |
  | Sentinel Mesa | 6,461 | 6,463 |
  | Mitchell Mesa | 6,585 | 6,586 |
  | Eagle Mesa | 6,592 | 6,595 |
  | Brighams Tomb | 6,721 | 6,729 |
  | Castle Rock | 6,482 | 6,534 (its published point is beside the top) |
  | Rain God Mesa | 5,927 | 5,921 |

- **Photo:** NAIP of 2011 (Utah), the least shadow on the buttes of the years flown. It ends just south of the square, and Arizona's of 2017 goes on, redder: from the air a straight line
  across the desert 7 km south of the middle. The walls are steeper than the canyon's: near ones are
  streaks down the rock, in the photo's colours. South of the state line (37.0) nobody has published 1 m heights: the Mittens and Merrick Butte keep the 10 m ones' smooth shape.
- **Trees:** the land cover's 7,373, scattered junipers. **Water:** none; the USGS outline's one pond, dry in the photo, is taken out (`sceneryFixes`).
- **Roads:** the valley's drive is a dirt road, drawn as asphalt on Medium and up: our streets have no surface (todo/maps.md).
- **Sun:** at three in the afternoon, from behind the start's right shoulder.
- **Cost:** 2.5 MB packaged, 21 files; ground of 304,000 triangles, flat desert being simplified well. Drawn from the start: 130,000 triangles in 46 draws on Medium,
  a quarter of the canyon's. The kPad does 57-60 fps on Medium, the S21 Ultra 116-120 on High.
- **Not included:** Goulding's airstrip, [UT25](https://airnav.com/airport/UT25) (4,000 ft of asphalt), 2.3 km outside the square to the west. To have it, move the square 3 km west, which loses
  Spearhead and the eastern edge, and build its runway.

## Alcatraz

In San Francisco's city tiles since 2026-12-31. The scan makes a plain block of the cellhouse and misses the lighthouse and the towers, so those are models of the library: `alcatrazCellhouse` (with the
lighthouse and the walls of the warden's burnt house), `alcatrazWaterTower`, `alcatrazGuardTower` (by the dock) and `alcatrazChimney` (of the powerhouse). Their places, sizes and heights are measured from the
USGS's scan of 2023 (`CA_SanFrancisco_1_B23`); windows, cornices and bracing are drawn by eye. The library of Tiltshift has no Alcatraz. Where they stand: geodata `place/alcatraz.ts`, which also takes out the scan's
cellhouse. Barracks, workshops and powerhouse stay the scan's, the small houses the open map's. Start there: `alcatraz` in core `starts.ts`, on the parade ground.

## The Golden Gate's ends

The bridge (`goldenGateBridge`) ends at its pylons; what joins it to US 101 are models of the library too, since 2026-12-31. The library of Tiltshift has only the bridge and Fort Point.

- **The two viaducts** are rows of `LIBRARY_BRIDGES` in the bridge's own axes: `goldenGateSouthApproach` (224 m, curving to the plaza; with it the overpass of US 101 south of the plaza, which the heights fill in)
  and `goldenGateNorthApproach` (506 m: the anchorage, the viaduct and a last 80 m on a bank between walls, as the game's ground lies up to 5 m under the road there). They take the place of all the scan had of both.
- **The plaza** (`goldenGateTollPlaza`: canopy, booths, offices, Round House and the road itself) and **the visitors' buildings** on the lower plaza (`goldenGateWelcomeCenter`) stand on the ground: geodata
  `place/tollPlaza.ts`, which also takes out the scan's and the open map's buildings there. The road is a slab 15 to 70 cm over the ground, near by only: from further off the photo has it. No barrier stands in the middle of the bridge or its viaducts, as one does in truth: aircraft start there.
- **Where the road meets the ground,** at US 101 and on the north bank, `banks` of those rows level it to the road's height: the heights stood half a metre under it at one, and over its east edge at the other. A `spot` in core `cityModels.ts` must hold each such place at z14 or finer: the world's ground is otherwise drawn and flown at z13, with a height each 30 m, which misses a bank of 12 m.
- **The lanes' dashes** on the bridge itself are not in its shape: the game draws them on the roads of the material `lanes` (`render/facades.ts`: lanes of 3.2 m, a dash every 15 m), with no triangle and no draw; as plates they cost 6,700 triangles. The yellow line, and the dashes on the two viaducts, are parts of the models.
- **Measured** from the USGS's scan of 2023 (`CA_SanFrancisco_1_B23`): lines, heights, outlines, roofs. **By eye,** from photos not in the repo: colours, windows, booths, signs, lamps, the viaducts' legs and bracing.
- **Triangles,** near by and far away: south 5,260 and 288, north 9,064 and 456, plaza 5,856 and 424, visitors' buildings 516 and 120.

## Hoover Dam

Built 2026-12-31 (43 s), not published: `pnpm places build hoover-dam`, settings in `place-settings/hoover-dam.json`; scenes `damFromAir`, `damFace`, `damCarPark` and `damFlight` of `pnpm bench`, with `--map hoover-dam`.

- **The dam** is `hooverDam` of the model library, with its powerhouse, intake towers and visitor centre: measured from the USGS's 1 m heights and the photo, its height, crest and base as
  [Reclamation](https://www.usbr.gov/projects/index.php?id=122) gives them. About 7,200 triangles near by, 400 far away. The two spillways are only in the photo. The bypass bridge (Mike O'Callaghan-Pat Tillman) over the river below is a model of the library too (`tillmanBridge`): its line, its ends and where its columns stand are measured from the same photo and heights, the arch's span (323 m) and rise (84.5 m) are [Structurae's](https://structurae.net/en/structures/mike-o-callaghan-pat-tillman-memorial-bridge); how thick its ribs and columns are is judged by eye. 8,196 triangles near by, 920 far away.
- **Where it stands,** and the ground under it: geodata `place/hooverDam.ts`. The 10 m heights smear the dam over the canyon, up to 25 m in front of its face, so discs of ground set the river
  (197 m over the sea) and the lake (330 m, as measured), and the rock behind the face is cut in one curved slope (`HOOVER_FACE`, `Fan` in `place/terrain.ts`) that evens out into
  the canyon's sides over 20 m, as the discs under the powerhouse do over 18 m: over less than some three squares of the ground (4 m), the edge along the dam is a saw's. The crest's ends have the ground just under the road (`HOOVER_CUTS`). Its model's height 0 is the river.
- **The bypass's ends:** the 10 m heights cut the banks away under them, so `HOOVER_GROUND` levels a bank at each end and the roadway runs on into it.
- **Water:** the USGS outline of the lake covers the dam and is the lake when full (372 m), 42 m over the day its ground was measured. A `dry` area in the settings keeps the dam dry;
  the slopes over the lake dry by the rule for any reservoir ([TERRAIN.md](TERRAIN.md), `place/lakeShore.ts`): 0.86 km² here. Farther than 2.5 km the streamed water tiles still have the full outline.
- **Starts:** the car park over the dam on Arizona's side; the powerhouse's roof at the dam's foot; on Lake Mead for seaplanes; in the air over the lake for full-size airplanes (no runway).
- **Photo:** NAIP of 2023, Arizona (30 cm), the least shadow in the canyon of the years flown. The basemap changes flights along the state line, right over the dam. 1.5 km west of it
  Nevada's of 2022 goes on, in Arizona's colours (geodata `place/photoFlights.ts`). The sharp areas are at zoom 18 (0.48 m a pixel), all that a photo of 30 cm gives: 19 there changes nothing, as the build
  keeps no more than the photo has. What is soft on a steep slope is that photo, taken from above, drawn out down it; the rock pattern (`groundDetail.ts`) covers it up close.

## Choosing a photo's year

Our national source for the US (`us-naip`, the USGS basemap) shows one flight, whichever is newest there. In steep country the hour of that flight
decides everything: the tiles' builder lightens a wall in shadow from the ground round it (geodata `place/photoWalls.ts`),
and the shadow at its foot, up to 60 m out, but not a longer one, and where all is dark for 200 m the wall is too. So look at the years before building, at the place's darkest wall.

- **Where:** Microsoft's [Planetary Computer](https://planetarycomputer.microsoft.com/dataset/naip) serves each NAIP year as map tiles, free and without a key.
  The USGS's own image service has them too, but answered with errors or after 20 to 60 s.
- **How:** a source in `defaultSources.ts` says which flight it is in its address, `.../mosaic/{naip:az-2019}/tiles/...` (`us-az-naip-2019` is the pattern). The service wants a saved
  search there, and ends each after a day, so geodata registers it when a photo is needed (`place/savedSearch.ts`), keeps its id in the build cache (`photo-searches/`) and registers it
  anew shortly before its end or when it is refused (HTTP 410). Nothing to do by hand. If that fails, it says so once and waits 10 minutes.
- **A photo that fell back:** while a source does not answer, the next one (the basemap) is used. For a place's own sharp photos `pnpm places build` stops instead, and says which source: the place stays as it was and what was downloaded is kept, so build again when it answers
  (a source that has no photo there, a 404, is no fault: the next one fills in). For the world round it, the build ends the step with how many photos lack which source: build again.
  The server logs each, and does not keep it, so it is made again the next time it is asked for.
- **To look at a year first,** POST its search to `https://planetarycomputer.microsoft.com/api/data/v1/mosaic/register`; it answers with a `searchid`:

  ```json
  {"filter-lang":"cql2-json","collections":["naip"],"filter":{"op":"and","args":[
    {"op":"=","args":[{"property":"collection"},"naip"]},
    {"op":"=","args":[{"property":"naip:year"},"2019"]},
    {"op":"=","args":[{"property":"naip:state"},"az"]}]}}
  ```

  Its tiles are `.../mosaic/<searchid>/tiles/WebMercatorQuad/{z}/{x}/{y}@1x.jpg?collection=naip&assets=image&asset_bidx=image%7C1,2,3`. Open a few at
  zoom 13 to 15 for each year, then add the chosen one to `defaultSources.ts`, name it in the place's `imagerySourceId`, and
  give its box in `onDemandTiles.ts`, or the streamed ground round the place comes from the other flight.
- **Across a state line,** where each state was flown in another year, one is often bluer or paler: an edge across the land. Give each flight a source of its own, and
  measure the second's colours against the first's where both show the same ground, for states overlap by a mile or more: `pnpm places match-photos FIRST SECOND --box south,north,west,east`.
  Its numbers go in `FOLLOWED` (geodata `place/photoFlights.ts`); a place then names the first only (the Hoover Dam). Where the two look alike, one source does: name both,
  `{naip:ut-2011,az-2017}`: the first lies on top, the other goes on where it ends (Monument Valley). They go from the oldest to the newest year, or the other way, as the search can only be sorted by year.
- **Sharper than the basemap:** `us-naip` has no more than 1.9 m a pixel (its last own zoom is 16, drawn in 512 px tiles from z15 on); the flights themselves have 0.6 m.
  For a place that one flies close to, find the basemap's own flight here, so that no edge shows where it changes (San Francisco: 2020), and use it past z15 only
  (`onDemandTiles.ts`, `SF_BBOX`). In a city, such a place is a `spot` of it in core `cityModels.ts`: where, how far round, and the finest zoom.
  Keep it small: each sharp tile in view is a draw of its own. A ring of 2.5 km at z15 round the whole Golden Gate took the kPad on High from 48.8 to 44.2 fps and 100 MB more;
  0.9 km round the toll plaza alone costs nothing looking north and 1.7 fps and 20 MB looking down at it (2026-12-31). Measure with a scene that looks at the spot (`tollPlaza`).
- **Slow:** 2 to 8 s a tile, one at a time, so a first build takes a quarter of an hour or more; tiles are kept in the shared cache, and later builds take them from there.
- **Terms: fit for trying, not settled for publishing.** NAIP itself is public domain. The service's [terms](https://planetarycomputer.microsoft.com/terms) (of
  January 2023, read 2026-12-29) say nothing about keeping or passing on tiles made from such data, neither allowing nor forbidding it. They do say: "Previews are provided solely for
  evaluation and testing", "not meant for production use (though such use is not prohibited)", and that Microsoft may "change or discontinue Previews" without notice. They also
  point to Microsoft's general terms, not read. Only our builds ask it, never the game.
- **To publish, take the same flight from its origin,** whose terms are clear; either needs a small reader, as both give whole GeoTIFF or JPEG 2000 files, not map tiles:
  - The USGS ([National Map, EarthExplorer](https://www.usgs.gov/centers/eros/science/usgs-eros-archive-aerial-photography-national-agriculture-imagery-program-naip)): free, public domain; EarthExplorer
    wants a free account for bulk downloads. Not checked: which years it still has for a place.
  - [NAIP on AWS](https://registry.opendata.aws/naip/): 2010 to 2023, "Public Domain with Attribution", ready-made colour files (`naip-visualization`). "Requester Pays": it needs an AWS account
    with a card, and the traffic is billed to us; a place is a dozen or so files, so likely cents (not measured).

## Terrain and photos only is not free

- **Heights come from few sources, not those in the table.** The builder reads the world's Terrain Tiles
  (`world-terrain-tiles-aws`), and since 2026-12-25 Switzerland's 2 m and the United States' 10 m grids, with 3DEP1's 1 m on steep ground (TERRAIN.md). The
  other codes (3DEP1 on level ground, LHD, NZ1 and the rest) each need a reader. Highest points from Terrain Tiles alone, 2026-12-25:

  | Peak | Ours, m | Real, m | |
  |---|---|---|---|
  | Half Dome, Grand Teton | 2696, 4196 | 2694, 4199 | Right |
  | Mitre Peak, Aoraki, Zugspitze | 1676, 3740, 2956 | 1683, 3724, 2962 | Good |
  | Mont Blanc, Fuji | 4790, 3760 | 4806, 3776 | Good |
  | Eiger | 3916 | 3967 | 51 m cut off |
  | Matterhorn | 4354 | 4478 | 124 m cut off |
  | Tre Cime | 2820 | 2999 | 179 m cut off: no towers left |

- **Sheer walls smear.** A photo from above has almost nothing of a wall: El Capitan's 900 m are a strip a few pixels wide.
  It hurts Yosemite, Zion, Verdon, Étretat, Moher and Milford Sound most. The photo tiles are lifted there
  out of the shadow to the light of the ground round it, with their own detail but without the sky's blue (`photoWalls.ts`): not yet looked at in any of these.
- **Falls, arches and overhangs** are in no height grid: Niagara, Arches and Étretat need models by hand.
- **Pits:** the finest heights (zooms 14 and 15) have false holes, down to 32 km deep (Rio, Hong Kong, Cape Town, Iguazu,
  Halong, the Cliffs of Moher, Auyán-tepui, Boston's harbour). The builder fills them from zoom 13 (`elevation.ts`
  `fillHoles`); real cliffs stay. A ground tile made before that keeps its hole until built again.
- **Photos** stream only from sources with a tile address (AIRPORTS.md, Fit with our tools, Photos). Not yet: the
  Netherlands, New Zealand, Germany, Denmark, Finland, Luxembourg, Quebec, New South Wales. Hallstatt's tiles have the year
  printed across them.
- **A place without an airport** starts at its own point, facing north, on ground nobody levelled: each needs a start chosen
  by hand.

**Shipping:** every place ships the same way.
- The 15 MB is for a place's own folder (4 to 9 MB at the five built). All the scenery in reach is 17 to 48 MB, so no whole
  place fits, and none has to: it streams from the store, as now.
- All 58 "bundled" ones would be some 350 MB of folders; Android has 150 MB for places and the web 50. Pack a handful chosen
  for their looks, and list the rest online.
- OpenStreetMap's ODbL was read on 2026-12-24: its tiles go to players with the licence beside them (CONTENT_RELEASES.md,
  Maps for players). Only keep it out of the `city` layer. A lawyer's look is still to come.
- 100 places are some 3 GB in the store, by today's maps. Work, not space, is the limit: release a few, well.

## Shared with AIRPORTS.md

Places here that lie near one of its airports, or need the same reader. "Fit" is AIRPORTS.md's: A a scan that marks
buildings, B a building model in a format we do not read yet, C a scan without marked buildings, D a height grid only.

| Place here | Airport there | Fit | What one piece of work serves both |
|---|---|---|---|
| Manhattan and New York Harbor (4) | LaGuardia, Kennedy (7) | B | The city's CityGML model |
| Golden Gate and San Francisco Bay (5) | San Francisco (4) | C | Buildings, the Golden Gate and the Bay Bridge are built (2026-12-26) |
| Matterhorn, Jungfrau, Lucerne (2, 6, 12) | Zurich, Geneva (3, 6) | B | The Swiss buildings reader (CityGML, LV95) |
| Mont Blanc and Chamonix (7) | Geneva (6) | B | Same; the French side needs the French scan |
| Amsterdam, Rotterdam, Kinderdijk (8, 47, 75) | Schiphol (5) | B | The 3DBAG reader (CityJSON, RD) |
| Barcelona, Montserrat (11, 32) | Barcelona (23) | C | Catalonia's scan and photos as sources |
| Queenstown, Milford Sound, Aoraki, Wellington (15, 14, 16, 59) | Queenstown, Wellington (20, 22) | D | New Zealand's height grids and photos |
| Neuschwanstein, Zugspitze (17, 18) | Munich (19) | B | Bavaria's LoD2 CityGML; one German reader |
| Berlin, Cologne (44, 45) | Berlin, Frankfurt (18, 9) | B | The same German reader |
| Innsbruck (20) | Innsbruck (21) | D | Tyrol's grids and photos |
| Sydney Harbour (23) | Sydney (15) | C | New South Wales points, by request |
| Mount Fuji, Tokyo (24, 27) | Haneda (1) | B | The PLATEAU reader (3D Tiles or CityGML) |
| Hong Kong (25) | Hong Kong (8) | B | The glTF model reader |
| Washington DC (26) | Washington National (2) | A, B | The I3S city model and the marked scan |
| Hoover Dam, Las Vegas (28, 78) | Las Vegas (10) | C | The same scans |
| Vancouver (41) | Vancouver (13) | C | The city's scan and photos |
| Nice and the Riviera (42) | Nice (17) | C | French scan classes |
| Copenhagen (46) | Copenhagen (25) | C | Danish key and scan |
| Chicago (49) | Midway, O'Hare (14) | A- | The marked scan, as Logan's |
| Diamond Head and Waikiki, Nā Pali (58, 38) | Honolulu (12) | C | Hawaii's photos from NOAA |
| Seattle, Mount Rainier (60, 35) | Boeing Field, Sea-Tac (11) | C | The same scan |
| Grand Teton (33) | (left out there, Jackson Hole) | D | 3DEP points only |

So the readers AIRPORTS.md asks for first (Washington, the Swiss model, PLATEAU, the unmarked-scan step) also open
9 of the top 30 here. The terrain-and-photo places (Grand Canyon, Yosemite, Zion, Monument Valley, Milford Sound, the
French gorges) need no new building reader: they are the cheapest strong places to build first, with the limits in
"Terrain and photos only is not free".

## Sources

"Read" means the provider's own page was read for this list; "Repo" means `defaultSources.ts` already has it as verified;
"AIRPORTS" means AIRPORTS.md read it; "Not read" is to check before a release.

### Elevation

| Code | Source | Licence and terms | Checked |
|---|---|---|---|
| 3DEP1 | USGS 3D Elevation Program, 1 m and points (Alaska mostly 5 m IfSAR) | Public domain | Repo |
| GLO30 | Copernicus DEM GLO-30, world, 30 m | Free, may be passed on and changed; ship the Art. 6 notice and disclaimer, bind players to it, imply no endorsement. A surface model: trees and roofs are in it | Read |
| sALTI | swissALTI3D, 0.5 m | swisstopo open data, credit; free sample tiles are test-only | Read |
| LHD | IGN LiDAR HD terrain, 0.5 m, finishing 2026 | Licence Ouverte 2.0; no data in restricted zones | Read |
| AHN | Netherlands, 0.5 m | CC0 | Read |
| NZ1 | LINZ lidar 1 m | CC BY 4.0, "Sourced from LINZ. CC BY 4.0" | Read |
| TIRIS 0.5 m | Tyrol | CC BY 4.0, "Datenquelle: Land Tirol - data.tirol.gv.at" | AIRPORTS |
| OOE-DGM | Upper Austria terrain | CC BY 3.0, free since 2019 | Read |
| BZ 0.5 m | South Tyrol terrain (2013) | CC0 | Read |
| ICGC | Catalonia scan | CC BY 4.0 | AIRPORTS |
| CZ-DMR | ČÚZK terrain | ČÚZK open data is CC BY 4.0; this product's listing not read | Read (portal) |
| IE-LiDAR | Ireland open topographic lidar, 0.13 to 2 m | CC BY 4.0, "Contains Irish Public Sector Data (Geological Survey Ireland)"; patchy | Read |
| NOAA 2013 coast | USACE topobathy lidar, Kauaʻi coast | No access limits; credit JALBTCX | Read |
| DGM1-BY, -NW, -BE | German states, 1 m | As their photos | Not read |
| AT-ALS | Other Austrian states | Mostly CC BY 4.0 | Not read |
| NLS2, DHM-DK, KHN, CNIG, NMT-PL, LU-LiDAR, DHMV, QC-LiDAR, HRDEM, ELVIS, NSW points, EA1, SRSP, GSI5, Vancouver scan | National or city heights | Open with credit, as far as known | Not read |
| HMA8, ArcticDEM | NASA High Mountain Asia 8 m; ArcticDEM 2 m | Open research data | Not read |

### Photos

| Code | Source | Licence and terms | Checked |
|---|---|---|---|
| NAIP | USDA NAIP, 0.6 m (Hawaii's via NOAA); single years from Planetary Computer ("Choosing a photo's year") | Public domain | Repo |
| SWI | SWISSIMAGE, 10 cm | swisstopo open data, credit | Read, Repo |
| BDO | IGN BD ORTHO, 20 cm | Licence Ouverte 2.0 | Repo |
| PDOK | Beeldmateriaal Nederland | CC BY 4.0 | Repo |
| DOP-BY, DOP-NW, DOP-BE | German states | CC BY 4.0; dl-de/zero-2.0 | Repo |
| bmap, Tirol 20 cm | basemap.at; Tyrol | CC BY 4.0 | Repo, AIRPORTS |
| LINZ | New Zealand | CC BY 4.0 | Repo |
| DK-ortho, NLS | Denmark, Finland | Free with credit; free key needed | Repo |
| ICGC 10 cm | Catalonia | CC BY 4.0 | AIRPORTS |
| PNOA | Spain | CC BY 4.0 compatible; tool-only download in the repo | Repo |
| NSW | New South Wales | CC BY | Repo |
| QC, CA-OGL, Vancouver 2022 | Quebec, Canada, Vancouver | CC BY 4.0; OGL Canada; OGL Vancouver | Repo, AIRPORTS |
| GUGiK, LU, BE-VLG | Poland, Luxembourg, Flanders | Open; CC0; Flemish open licence | Repo |
| CZ-ortho | ČÚZK | CC BY 4.0 since 2023-07-01 | Read |
| GSI, GSI + PLATEAU | Japan | Public Data Licence 1.0, credit and a note of changes; parts owned by others excepted. The repo's Survey Act note is still open | AIRPORTS |
| EA | England, patchy | Open Government Licence | Repo |
| S2 | EOX Sentinel-2 cloudless 2016, 10 m | CC BY 4.0, the 2016 layer only | Repo |
| OAM | OpenAerialMap | CC BY 4.0 by default; uploaders may add NC or SA | Repo |

### Buildings

| Code | Source | Licence and terms | Checked |
|---|---|---|---|
| sB3D | swissBUILDINGS3D 3.0, roofs, ±30 to 50 cm | swisstopo open data, credit | Read |
| 3DBAG | Netherlands, LoD1.2 to 2.2 | CC BY 4.0, "© 3DBAG by tudelft3d and 3DGI" and a link | Read |
| BDT | IGN BD TOPO, outlines with heights | Licence Ouverte 2.0 | Read |
| LoD2-BY, -NW, -BE | German states | As their photos; Bavaria's not read | AIRPORTS (part) |
| PLATEAU | Japan's city model | Public Data Licence 1.0, CC BY 4.0 compatible | Read |
| NYC3D | New York's model (2014) | No licence on its page; city law allows use with credit | AIRPORTS |
| DC3D | Washington's city model (2024) | CC BY 4.0 | AIRPORTS |
| SF outlines + scan | San Francisco | Outlines PDDL; scan public domain | AIRPORTS |
| HK3D | Hong Kong's 3D map | Free, also commercial, with credit | AIRPORTS |
| HEL3D | Helsinki, boxes (LoD1) | CC BY 4.0 | Read |
| Scan (marked) | US scans that mark buildings | Public domain | AIRPORTS |
| CZ roofs | Czech buildings with roofs | Open, terms not read | AIRPORTS |
| TOR3D | Toronto's 3D Massing (2026) | Open Government Licence - Toronto, credit | Read |
| GRB3D, DK-bldg, Catastro | Flanders, Denmark, Spain | Not read | Not read |
| OSM | OpenStreetMap, via OpenFreeMap | ODbL 1.0: credit; share-alike on a shipped database | Read, Repo |
| Overture | Overture buildings | ODbL (OSM, Microsoft, Google Open Buildings and others) | Read |

## Licence catches

- **Google Photorealistic 3D Tiles:** no storing or caching past each answer's max-age, no offline use, no bulk download,
  no tracing; Google's credit line must show. Never in a bundle; not worth it for us.
- **Cesium ion** (World Terrain, OSM Buildings, Bing, Google through ion): streamed only, an active account, no caching
  past each asset's limit, the Cesium logo shown, a paid plan for commercial use; Bing may not be mixed with other photos
  and is being retired. Skip.
- **OpenStreetMap and Overture buildings:** streamed and apart, never in the `city` layer (ODbL; "Shipping", above).
- **GLO-30:** its Art. 6 notice and disclaimer in ATTRIBUTION.txt and the credits.
- **EOX Sentinel-2:** keep it pinned to 2016; later years are CC BY-NC-SA.
- **Not open:** Norway's and current Sweden's photos, the UK's APGB photos, Hong Kong's photos (logo required), Veneto's
  photos (view only), Cape Town's scans and models (sold). Singapore's model can be viewed, not downloaded.
- **China:** mapping data is controlled by law for foreign products; the Great Wall and Guilin are left out.
- **Landmarks with owners:** hotel towers and similar want shapes only, no names or signs (as AIRPORTS.md says for Las Vegas).

## Open

- Not read: German states' 1 m heights and Bavaria's LoD2 terms; other Austrian states; Flanders' 3D
  buildings (the Flemish page would not open); Lombardy's photos (CC BY or CC BY-NC-ND by dataset), Liguria, Campania,
  Sicily; South Tyrol's photos; Iceland's datasets (its licence allows commercial use with "Based on data from National
  Land Survey of Iceland", but which sets it covers was not checked); Queensland; Rio de Janeiro's scan (no terms).
- Coverage: Irish lidar at the Cliffs of Moher, LiDAR HD in Corsica and round Mont Blanc's restricted zones, Canada's photos
  per place, Scottish lidar, the HMA DEM round Everest.
- Sizes: one trial build of the top five would replace the estimates.

## How it was checked (2026-12-25)

From `apps/tools/geodata` (README, docs/POI_MANIFEST.md, `defaultSources.ts`), AIRPORTS.md, and the providers' pages
below; no place was built for the list. None of this is legal advice: read the terms again before a release, and keep a
copy.

Sources:
[Google tile policies](https://developers.google.com/maps/documentation/tile/policies) ·
[Cesium ion usage](https://cesium.com/learn/ion/content-usage-and-attribution-guide/) ·
[Copernicus GLO-30 licence](https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Data/DEM/resources/license/License-COPDEM-30.pdf) ·
[swisstopo terms](https://www.swisstopo.admin.ch/en/conditions-geodata) ·
[swissALTI3D](https://www.swisstopo.admin.ch/en/height-model-swissalti3d) ·
[swissBUILDINGS3D](https://www.swisstopo.admin.ch/en/landscape-model-swissbuildings3d-3-0-beta) ·
[3DBAG](https://docs.3dbag.nl/en/copyright/) ·
[AHN](https://data.overheid.nl/dataset/47567-actueel-hoogtebestand-nederland--ahn--dtm) ·
[PLATEAU](https://www.mlit.go.jp/plateau/site-policy/) ·
[LiDAR HD](https://www.data.gouv.fr/fr/datasets/mnt-lidar-hd/) ·
[BD TOPO](https://www.data.gouv.fr/datasets/61489083dc4223219e50cc35) ·
[LINZ](https://www.linz.govt.nz/products-services/data/licensing-and-using-data/attributing-elevation-or-aerial-imagery-data) ·
[Upper Austria](https://www.land-oberoesterreich.gv.at/214240.htm) ·
[South Tyrol terrain](https://geonetwork1.civis.bz.it/geonetwork/srv/api/records/p_bz:Elevation:DigitalTerrainModel-0.5m) ·
[Veneto terms](https://www.regione.veneto.it/web/ambiente-e-territorio/condizioni-di-utilizzo-geoportale) ·
[Lombardy terms](https://www.geoportale.regione.lombardia.it/en/note-legali) ·
[ČÚZK open data](https://www.cuzk.gov.cz/Uvod/Produkty-a-sluzby/Otevrena-data/Otevrena-data-zakladni-informace.aspx) ·
[Iceland licence](https://lmi.is/is/moya/page/licence-for-national-land-survey-of-iceland-free-data) ·
[Ireland lidar](https://data.gov.ie/en_GB/dataset/open-topographic-lidar-data) ·
[Helsinki buildings](https://hri.fi/data/en/dataset/helsingin-3d-rakennukset) ·
[Kauaʻi coastal lidar](https://www.fisheries.noaa.gov/inport/item/49746) ·
[Overture attribution](https://docs.overturemaps.org/attribution/) ·
[OSMF licence guidelines](https://osmfoundation.org/wiki/Licence/Community_Guidelines)
