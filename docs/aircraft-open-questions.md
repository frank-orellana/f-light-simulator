# Aircraft open questions

Every number used without a source: marked `ESTIMATE` in code, listed here with how it was
chosen and where a real value could come from (POH or maintenance manual, the FAA Helicopter
Flying Handbook, a rotorcraft textbook, an RC pilot, a reference sim). Sources and the facts
used are in [aircraft-references.md](aircraft-references.md).

Data: `packages/core/src/helicopters.ts`. Model constants: `packages/core/src/helicopter.ts`.

## What the calibration holds

`packages/core/test/helicopter.test.ts` checks the published numbers, so changing an estimate
shows whether the aircraft still meets them:

- Piston trainer at max gross (622 kg): hover out of ground effect at 5000 ft takes the power
  available there (within 3 %); at 9400 ft density altitude no hover out of ground effect, and
  at a 2 ft skid height about the power available (the published in-ground-effect ceiling);
  sea level has margin.
- Autorotation at 65 kt, max gross, collective down: rotor within 90 to 110 %.
- 450: hovers on about a quarter of what the pack can give.

## Piston trainer (`heliPiston`)

| Value | Used | How chosen | Better source |
|---|---|---|---|
| Body inertia (pitch, yaw, roll) | 620, 520, 140 kg·m² | scaled from larger helicopters by mass^(5/3) | maintenance manual, weighing |
| Blade chord | 0.183 m | commonly quoted 7.2 in | POH or blade drawing |
| Blade twist | −8° | typical | maintenance manual |
| Lift slope, stall loading | 5.7 /rad, C_T/σ 0.12 | typical blade section | airfoil data |
| Profile drag Cd0 | 0.0098 | calibrated to the 5000 ft hover ceiling | flight-test hover power |
| Main rotor inertia | 250 kg·m² | low-inertia rotor with tip weights; the horn sounds about 1 s after a power loss in a hover | manufacturer, maintenance manual |
| Turning direction | counterclockwise from above | as most American helicopters | POH |
| Hub above centre of gravity | 1.65 m | from the overall height | drawing |
| Flap stops (mast bumping) | 12° | typical teetering rotor | maintenance manual |
| Lock number | 5 | typical, with tip weights | blade data |
| Collective at 75 % radius | 2° to 14° | down: about 103 % in an autorotation at max gross, 65 kt; up: typical | rigging data |
| Cyclic, most disc tilt | 8° | typical | rigging data |
| Tail rotor lift slope, Cd0, stall | 5.7, 0.012, 0.12 | typical | |
| Tail rotor hub (from centre of gravity) | 0.35 m up, 4.5 m back | from the overall length | drawing |
| Tail rotor gear | 6.4 tail turns per main turn | typical | maintenance manual |
| Tail rotor pitch | −6° to 22° | typical | rigging data |
| Engine inertia | 0.5 kg·m² | crankshaft, flywheel, fan | engine data |
| Idle throttle | 0.02 | engine alone at about a quarter of its speed | |
| Correlator | throttle 0.2 to 1.4 over the collective | about the power a hover needs at sea level | |
| Losses | 6 % | gearboxes, belts, cooling fan | |
| Governor gains | P 8, I 4 per share of rpm | holds 104 % through collective changes | |
| Fuselage drag areas (side, top, front) | 3, 4.5, 0.85 m² | typical light helicopter | wind tunnel, flight test (speed at power) |
| Stabiliser, fin | 0.25 m², 0.3 m², 4.3 to 4.4 m back | typical | drawing |
| Skids | centre of gravity 1 m up; 1.93 m track; 1 m forward, 1.1 m back | typical | drawing |
| Low-rpm horn, high-rpm alert | 97 %, 109 % | horn commonly at 97 %; alert "near 110 %" | POH section 7 |
| Crash speeds | 3 m/s on the skids, 1.5 m/s on the stinger | a hard landing | |

## 450 Electric Sport (`heliTrainer`)

| Value | Used | How chosen | Better source |
|---|---|---|---|
| Flying mass | 0.78 kg | 513 g without the power system, plus motor, ESC and a 2200 mAh 3S pack | weighing one |
| Body inertia (pitch, yaw, roll) | 0.025, 0.027, 0.006 kg·m² | boxes and the boom | swing test |
| Headspeed (100 %) | 2800 rpm | typical sport governor setting | an RC pilot |
| Blade chord, twist | 35 mm, none | typical 325 mm blades | blade maker |
| Lift slope, Cd0, stall | 5 /rad, 0.018, 0.13 | low Reynolds number | |
| Rotor inertia | 0.0025 kg·m² | two ~28 g blades and the head | swing test |
| Turning direction | clockwise from above | as most RC helicopters | |
| Hub above centre of gravity | 0.115 m | from the 204 mm height | |
| Hub stiffness | 10 N·m/rad | dampers and flybarless head | an RC pilot's feel |
| Lock number | 2.5 | light blades | |
| Collective | −3° to 12° (normal: easy, trainer), ±12° (3D: sport, acro) | typical pitch curves | |
| Cyclic | 8° | typical | |
| Tail rotor: chord, Cd0, hub, pitch | 14 mm, 0.02, 0.43 m back, −20° to 25° | typical | |
| Motor resistance, inertia | 0.05 Ω, 3e-6 kg·m² | typical 450 motor | motor data |
| Pack resistance | 6 mΩ a cell | a good 3S pack | |
| Losses | 8 % | gears, tail belt | |
| ESC governor gains | P 3, I 6 | holds the headspeed through a punch | |
| Fuselage drag (side, top, front) | 0.02, 0.03, 0.008 m² | canopy and frame | |
| Stabiliser, fin | 0.003 m², 0.004 m² | typical | |
| Skids | centre of gravity 75 mm up; 150 mm track | typical | |
| Low and high rpm warnings | 85 %, 115 % | | |

## Model constants (both)

| Value | Used | How chosen |
|---|---|---|
| Ground effect | 1/(0.9926 + 0.05 (2R/z)²) on the downwash, fading with forward speed | Hayden's form; constant set so the 9400 ft in-ground-effect ceiling holds |
| Fuselage download | 3 % of the thrust in a hover | typical |
| Blade stall | thrust stops growing past the stall loading; profile drag ×(1 + 10 × overload) | |
| Downwash lag | about the time the wake takes to move a radius | |
| Vortex ring | warns at 0.3 to 1.6 hover downwashes of descent, slow forward speed, power on; thrust shakes up to 15 % | Leishman's empirical inflow; bounds typical |
| Tail surfaces' lift slope | 3.5 /rad, flat plates past the stall | short, low aspect ratio |
| Rotor and body damping | 0.02 × mass × R² per rad/s | keeps the hands-off hover from rocking |
| Skid grip fades below | 0.25 m/s sliding | stable at the 240 Hz step for a tall, narrow aircraft |
| Assist gains | attitude 3 rad/s per rad; drift brake 0.03 rad per m/s; climb 3 m/s; loop bandwidths 3 (full size) and 12 (RC) rad/s, yaw 4 and 20 | |
| Rate overshoot | the 450 reaches about 320°/s on a 250°/s sport rate | to tune with an RC pilot |
| Low-G warning | below 0.5 g along the mast, in the air | |
