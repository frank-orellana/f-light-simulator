# The next major airports

**For agents:** which major airports to build after Boston (KBOS), in order, and what each has to build from. Asked by Frank,
2026-12-25. Read "The list" and the row of your airport; "How it was checked" says what is measured and what is only read.
Before building one, settle what its row calls open, above all the licence. Work items: [todo/geodata.md](todo/geodata.md).

## What Boston has

The measure for the others. The airport: a laser scan of 15 points a m² (2021), from which `pnpm scan-buildings logan` makes the
terminals. The city: its own open model of the buildings, with real roofs. The ground: aerial photos in the public domain.

## The list

Points: data 0-5 (× 3), surroundings 0-5 (× 2), importance 0-5 (× 1), so 30 at most. Data 4 and up is similar to Boston's or
better. Equal points: the one with less left open comes first.

| # | Airport | Points | Data | Around | Imp. | What there is | What is around | Open or missing |
|---|---|---|---|---|---|---|---|---|
| 1 | Washington National (KDCA) | 27.5 | 4.5 | 5 | 4 | Scan of 36 points a m² (2022). The city's own 3D buildings of 2024, CC BY 4.0. Public-domain photos | The Mall, the monuments, the Potomac; the river approach | The airport and Arlington lie outside the city's model: from the scan. Parts near the White House are thinned out |
| 2 | Zurich (LSZH) | 27 | 5 | 4 | 4 | The national model of buildings with roofs has the airport's sheet (2019), and so has the national scan. 10 cm photos. Free for commercial use with credit | City, lake, the first Alps | The terminals' newest parts, after 2019 |
| 3 | San Francisco (KSFO) | 27 | 4 | 5 | 5 | Scan of 27 points a m² at the airport and 152 downtown (2023): the best found. Public-domain photos | The bay, the bridges, the hills, downtown; Oakland across | No open model of the city: its buildings have to come from the scan. We have a map of it already |
| 4 | Tokyo Haneda (RJTT) | 27 | 4 | 5 | 5 | The national model (2025) has buildings with roofs and photo textures round the terminals, 18 MB there. Commercial use allowed with credit | The bay, the port, central Tokyo | Aerial photos: the terms of the national ones are not cleared yet |
| 5 | Hong Kong (VHHH) | 27 | 4 | 5 | 5 | The government's textured 3D map of the whole territory (2025), buildings, bridges and terrain; commercial use allowed with credit | Mountains, harbour, towers, the long sea bridge | Whether it has the terminals (needs a key), and photos of the ground |
| 6 | Amsterdam Schiphol (EHAM) | 26 | 5 | 3 | 5 | The national model has the terminals' roofs, checked against scans up to 2023; CC BY 4.0 | Polders, canals, the old city | Flat. The largest terminal building has no usable heights in the model: from the scan. Photos are not among our sources yet |
| 7 | Geneva (LSGG) | 26 | 5 | 4 | 3 | As Zurich; the airport's sheet is of 2020 | The lake, the Jura, Mont Blanc | France begins at the fence: its side comes from the French scan |
| 8 | Frankfurt (EDDF) | 24.5 | 4.5 | 3 | 5 | The state's buildings with roofs and its 20 cm photos, free | The skyline, forest, the Main | The licence of the buildings (that of the photos is the freest there is) |
| 9 | Las Vegas (KLAS) | 24.5 | 3.5 | 5 | 4 | Two scans, of 19 (2022) and 17 points a m² (2016). Public-domain photos | The Strip beside the runways, the desert, red mountains | No city model. The Strip's odd shapes want work by hand |
| 10 | Seattle: Boeing Field and Sea-Tac (KBFI, KSEA) | 24.5 | 3.5 | 5 | 4 | Scan of 10 to 11 points a m² (2021), both airports and the city | Downtown, Puget Sound, lakes, Mount Rainier | No city model found |
| 11 | Honolulu (PHNL) | 24.5 | 3.5 | 5 | 4 | Scan of 29 points a m² (2020) | Waikiki, Diamond Head, Pearl Harbor, reefs | No city model. Photos: whether the national ones cover Hawaii |
| 12 | New York: LaGuardia and Kennedy (KLGA, KJFK) | 24 | 3 | 5 | 5 | The city's own model (2014) with some 100 landmarks. Scan of 4 to 8 points a m² | Manhattan, the bridges, the harbour | The model's terms for a commercial game: ask the city first. The scan is thin, and LaGuardia has been rebuilt since |
| 13 | Nice (LFMN) | 23.5 | 3.5 | 5 | 3 | The national scan and 20 cm photos, both under an open licence | A runway in the sea, the Riviera, the Alps behind | The scan at the airport was not opened; no model with roofs |
| 14 | Los Angeles (KLAX) | 23.5 | 3.5 | 4 | 5 | Scan of 15 points a m² (2023), airport and downtown | Beaches, hills, downtown | No city model, and a very large city to draw |
| 15 | Vancouver (CYVR) | 23 | 3 | 5 | 4 | The city's scan (2022), open licence | Mountains, sea, islands, downtown | The airport lies in Richmond, outside the city's scan |
| 16 | Queenstown (NZQN) | 22.5 | 3.5 | 5 | 2 | Surface heights at 1 m (2021) and the national photos, CC BY 4.0 | The best valley approach on the list: lake and sharp peaks | No model; few buildings, so little to miss |
| 17 | Innsbruck (LOWI) | 22.5 | 3.5 | 5 | 2 | Surface heights at 50 cm and 20 cm photos, CC BY 4.0 | A runway in a narrow valley, the old town | No model of the city found |
| 18 | Wellington (NZWN) | 22.5 | 3.5 | 5 | 2 | Surface heights at 1 m (2019-20) and the national photos, CC BY 4.0 | A runway between two bays, hills, wind | No model of the city looked for |
| 19 | Barcelona (LEBL) | 22.5 | 3.5 | 4 | 4 | Scan of at least 8 points a m² and 10 cm photos, CC BY 4.0 | The city's grid, the port, beaches | No model with roofs found to download |
| 20 | Chicago: Midway and O'Hare (KMDW, KORD) | 22.5 | 3.5 | 4 | 4 | Scan of 12 to 16 points a m² (2017), airports and the Loop | The lakefront and its towers | No city model; the towers want work by hand |

## What to do first

1. **Washington.** The only one that needs nothing new: a scan of the same kind as Logan's for the terminals and a city model of
   the same kind as Boston's. It shows what in `bostonModels.ts` is Boston's own and what serves any city.
2. **Zurich.** The first country-wide model. What reads it serves Geneva and any other Swiss field.
3. **San Francisco,** once buildings with roofs can be made from a scan and outlines alone. That one tool then opens Las Vegas,
   Seattle, Honolulu, Los Angeles and Chicago, so it is worth more than any single airport.

Haneda, Hong Kong and Schiphol each need a reader of their own; their open points can be settled at any time before.

## Left out for now

- Hamburg (roofs, free with credit), Toronto Island (plain blocks, kept up to date), Auckland: good data, less to see or less known.
- Philadelphia: a textured model of 2015, but no licence found for it.
- Jackson Hole (23 points a m², the Tetons): not a major airport, but a fine small one, if a small map is wanted.
- Denver (5 points a m²), San Diego (no points found at the airport), Miami (not in the index of scans).
- London: scans are open, but no open aerial photos sharp enough are among our sources.

## How it was checked (2026-12-25)

- **Measured:** the points a m² of the American scans, all returns, in a square of up to 800 m at the airport (index:
  `hobuinc/usgs-lidar`). All of them mark which points are ground; whether buildings are marked, as in Logan's, was not looked at.
- **Asked the service at the airport itself:** the Swiss, Dutch and Japanese models, and the Swiss scan. The files were listed or
  counted, not drawn. New Zealand: the lists of heights and photos.
- **Read only:** Washington's model (licence CC BY 4.0 in the national catalogue), Hong Kong's terms, Hesse, Catalonia, Tyrol,
  France, Vancouver. Points for surroundings and importance are a judgement, not a measurement.

Sources: [USGS scans](https://github.com/hobuinc/usgs-lidar),
[Washington's buildings](https://catalog.data.gov/dataset/buildings-3d-scene-2024),
[Swiss buildings](https://www.swisstopo.admin.ch/en/landscape-model-swissbuildings3d-3-0-beta),
[Japan's PLATEAU](https://www.mlit.go.jp/plateau/site-policy/),
[Ota ward, with Haneda](https://www.geospatial.jp/ckan/dataset/plateau-13111-ota-ku-2023),
[Hong Kong's terms](https://portal.csdi.gov.hk/csdi-webpage/doc/TNC?lang=en),
[Hong Kong's 3D map](https://www.info.gov.hk/gia/general/202503/27/P2025032700173.htm),
[Dutch buildings](https://3d.bk.tudelft.nl/projects/3dbag/),
[Hesse's buildings](https://hvbg.hessen.de/sites/hvbg.hessen.de/files/2026-05/produktblatt_3d-gebaeudemodell-bf.pdf),
[New York's model](https://catalog.data.gov/dataset/3-d-building-model),
[Vancouver's scan](https://opendata.vancouver.ca/explore/dataset/lidar-2022/),
[New Zealand's heights](https://nz-elevation.s3-ap-southeast-2.amazonaws.com/catalog.json),
[Tyrol](https://tirol.gv.at/data/nutzungsbedingungen),
[Catalonia's scan](https://www.icgc.cat/en/Geoinformation-and-Maps/Data-and-products/Elevations/Territorial-elevations/Territorial-LiDAR),
[list of open city models](https://github.com/OloOcki/awesome-citygml).
