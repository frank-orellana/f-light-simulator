# History: docs/MODELS.md

Moved out of docs/MODELS.md on 2026-12-26. Not default reading.

## For agents (old lines)

> now, aircraft and vehicles later. Built so far: the format, its triangles and its collision
> boxes, in core `model/` (tests: `model.test.ts`), and the first four models in `data/models/`.
> Read "The three files" and "The model file" before making a model; "Plan" has the order.

## From "Aircraft: the model first, the physics from it"

Frank's idea (2026-12-22), proved on the Cadet the same day. The game has
both, to compare ("In the game", below).

Today a flight spec is written by hand and Blender draws the model from it. That order is history,
not need: most of `AirplaneSpec` is measurements that can be read off a model whose parts say what
they are.

## From "The Cadet proof (2026-12-22)"

| | By hand | Measured |
|---|---|---|
| Wing, tailplane, propeller, wheel track | | the same |
| Fin area | 0.032 m² | 0.037 m²: the drawn fin is larger than the spec's |
| Balance above the propeller's line | 0 | 3.3 cm: the wing is on top |
| Inertia, pitch and roll | 0.094, 0.123 kg·m² (a formula) | 0.111, 0.085 |
| Stall | 27.7 km/h | 27.6 |
| Glide | 44.2 km/h, sinking 1.8 m/s | 44.9, 1.9 |
| Full aileron, half up elevator | 179, 47 °/s | 192, 49 |
| Take-off run (full power, a little up) | 10.0 m at 40 km/h | 9.6 m at 39 |
| Hands off at 60% power, bank after 50 s | -2° | -5° |

## Plan (original)

Each step is useful alone. After step 4, compare it with asking an agent in plain chat before
building more.

1. **The format in core** (done 2026-12-22): parser, triangles, solid boxes; the kerb, tyre wall,
   footbridge and pillar; the catalogue reads them.
2. **The build** (done 2026-12-22): `pnpm models` writes their `.glb` files too, high and low, with textures.
3. **Editor** (done 2026-12-22): open, pick, move, turn, resize, colour, undo, save.
4. **Agent tools:** the MCP server, tried on a model made by Frank and an agent together. To compare
   with: the slide and the swings (2026-12-22), which an agent wrote as files and looked at in the editor.
5. **The Cadet proof and the switch** (done 2026-12-22, "Aircraft" above).
   Importing outside models is done too ("Importing models").
6. **More models** (2026-12-22, first versions, for Frank to pick from and improve; on no map yet):
   - playground: `slide`, `swings`, `climbingFrame`, `climbingDome`, `seesaw`, `merryGoRound`, `monkeyBars`,
     `springRider`, `sandbox`, `crawlTunnel`, `bench`, `picnicTable`, `litterBin`, `playgroundFence`, `streetLamp`;
   - racetrack: `concreteBarrier`, `trackWall`, `waterBarrier`, `guardRail`, `catchFence`, `foamBarrier`,
     `trafficCone`, `hayBale`, `cornerBoard`, `brakeBoard1` to `3`, `startGantry`, `grandstand`, `marshalPost`,
     `pitWall`, `pitGarage`, `podium`, `roadTunnel`, `jumpRamp`, `container`, `containerOpen`;
   - vehicles, parked: `kart`, `kartRacing` (with its driver), `touringCar`, `gtCar`, `formulaCar`, `safetyCar`,
     `dirtBuggy`, `pickupTruck`, `stepVan`, `raceTransporter`;
   - airplanes: `kestrel` (the game's Kestrel 160: its look only, its flight data is still `KESTREL`);
     `motorGlider` and `aerobat`, whose flight data measures and flies in a test, not in the menus;
     `biplane`, `lowWingTourer`, `businessJet`, parked only.
   Then, 2026-12-23, 119 more:
   - people (18): pilots (`rcPilot`, `fpvPilot`, `pilot`, `airlinePilot`, `pilotSeated`), spectators, race and
     airfield staff, children, a farmer. One figure with other clothes and arms; they do not move;
   - buildings (23): `windmill`, `farmWindPump`, `windTurbine`, `lighthouse`, `castleGate`, `pagoda`, `barn` and more.
     The barn, hangar, marquee, greenhouse and castle gate can be flown through;
   - bridges (7, and the footbridge) with room under them, fences and walls (10), street (14), nature (10);
   - indoor (37): furniture for a living room, kitchen, bathroom, bedroom, office and school; walls to build
     rooms with (`wallPanel`, `doorway`, `windowWall`, all 4 m wide and 2.7 m high) and `staircase`; a
     warehouse's racks, boxes and pallets; `ventDuct` and `hoopGate` to fly through.
   Left: stickers and painting.
