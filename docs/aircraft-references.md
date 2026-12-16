# Aircraft references

The only place real manufacturer and model names may appear. Nothing here is shipped or
imported by the game: the app, its strings, assets and package metadata carry generic names
only, and `apps/tools/asset-pipeline/brand/check.ts` fails the tests and the build if a listed name shows up there.
Numbers below are facts used as physics inputs, re-derived in code with their source noted;
no text, table or image from a manufacturer's documents is copied into the repo.

Tags: **primary**, read from the cited manufacturer or authority document (as compiled by the
project owner); **secondary**, a secondary source; **derived**, computed from the others;
**estimate**, no source, see [aircraft-open-questions.md](aircraft-open-questions.md).

## Branding policy

- Aircraft have generic names (`heliTrainer`: "450 Electric Sport"; `heliPiston`: "Piston
  Trainer"), set through the locale files. Real names, logos, registration marks, liveries and
  trade dress are not shipped. Specs (weights, dimensions, limits, performance) are facts and
  may be used.
- ROBINSON, R22 and R44 are registered trademarks of Robinson Helicopter Company (R22 reg. no.
  2680815, January 2003). The position of Align (T-REX), Tarot, Blade and Goblin is not
  verified: they are treated the same.
- Real names in games are normally licensed. In *Electronic Arts v. Textron* (Bell helicopters
  in Battlefield 3) the court refused to dismiss Textron's counterclaims at the pleading stage,
  so using a name unlicensed is a litigation risk. JSBSim's "for educational or entertainment
  uses only" approximations of real aircraft give no rights to their names.
- In code (`packages/core/src/brand.ts`): every aircraft is `brand: generic` unless licensed. A
  licensed name may show only if the aircraft is `licensed`, its `licenseRef` names a file in
  `docs/licenses/` (checked by `apps/tools/asset-pipeline/brand/check.ts`) and `ALLOW_LICENSED_BRAND_NAMES` is on.
  It is off: dormant until a licence exists.
- Models and textures are original: no manufacturer marks, registrations or operator liveries,
  nothing imported from the web. Placeholder primitives for now.
- The game shows a disclaimer (Settings > General): inspired by real helicopter classes, not
  affiliated with or endorsed by any manufacturer.
- Not legal advice: the project owner verified the facts above.

## Piston trainer (`heliPiston`): Robinson R22 Beta II class

Sources: Robinson R22 brochure
(<https://shop.robinsonheli.com/wp-content/uploads/2024/03/r22-brochure-2024-website-layout.pdf>);
R22 Pilot's Operating Handbook, sections 1, 2, 4 and 5 (public PDFs on
<https://shop.robinsonheli.com>; data reference only, not copied or bundled); UK CAA type
certificate data sheet UK.TC.R.00140; Robinson flight training guide; AOPA; helis.com;
globalair; Wikipedia (R22).

| Item | Value | Source | Tag |
|---|---|---|---|
| Engine | Lycoming O-360-J2A, 4-cylinder, carburetted, derated | brochure, POH | primary |
| Power | 131 hp 5-minute takeoff, 124 hp max continuous at 2652 engine rpm (104 %); engine 145 BHP derated at 2700 rpm | brochure, POH s1 | primary |
| Engine rpm limits | 2652 rpm max continuous (104 %), 2700 rpm max transient (106 %) | POH s2 | primary |
| Main rotor | 2 blades, teetering, 7.67 m diameter (helis.com: 7.66) | TCDS | primary |
| Rotor rpm, 100 % | about 510 rpm | POH s2 | derived |
| Rotor rpm limits | power on 101 % (515) to 104 % (530); power off 90 % (459) to 110 % (561) | POH s2 | primary |
| Engine to rotor ratio | about 5.0 (2652 / 530) | | derived |
| Tip speed at 104 % | 698 ft/s (213 m/s) | POH s1 | primary |
| Tail rotor | 2 blades, 1.07 m (42 in) diameter, 4 in constant chord, teetering, no twist | POH s1 | primary |
| Fuselage | hull length 6.24 m, width 1.02 m, height 2.37 m; overall 28 ft 9 in long, 8 ft 11 in high | TCDS, AOPA | primary, secondary |
| Weights | max gross 1370 lb (622 kg), empty about 880 lb (399 kg), min gross 920 lb (417 kg); 240 lb a seat; 50 lb a baggage compartment | brochure, POH s2 | primary |
| Fuel | 16.9 US gal (101 lb) standard, 9.4 gal (56 lb) auxiliary | brochure | primary |
| Speeds | Vne 102 KIAS to 3000 ft density altitude (lower above); takeoff and climb 60; Vy 53; best range 83; approach 60; autorotation 60 to 70 KIAS | POH s2, s4 | primary |
| Cruise, range | up to 95 kt at max gross; about 250 nm | brochure | primary |
| Hover ceiling | in ground effect 9400 ft at 1370 lb; out of ground effect 5000 ft at 1370 lb, 8000 ft at 1300 lb | brochure | primary |
| Max operating altitude | 14 000 ft | brochure | primary |
| Hover practice | 5 ft, 104 %; at most 10 kt forward, 5 kt sideways or back | training guide | primary |
| Climb rate | about 1000 ft/min | globalair | secondary |
| Systems | rotor rpm governor (Beta II); low-rpm horn and light; high-rpm alert near 110 % | Robinson website | primary |
| Hazards to teach | low G and mast bumping; low rotor rpm and blade stall; quick rotor rpm decay after a power loss (tip weights added for inertia) | Wikipedia | secondary |

## 450 Electric Sport (`heliTrainer`): 450-class flybarless RC helicopter

Default: the Align T-REX 450 PRO DFC (3S, 325 mm blades); the Tarot 450 PRO V2 DFC is a close
clone. Parameterised so the 450L (6S) could be added. Sources: Amain Hobbies product pages
for the 450 PRO DFC, 450 PRO, 450 PLUS DFC and 450L; Hobbyking, Tarot 450 PRO V2 DFC.

| Item | 450 PRO DFC (default) | 450 PRO | 450 PLUS DFC | 450L (6S) | Tarot 450 PRO V2 |
|---|---|---|---|---|---|
| Main rotor diameter | 710 mm | 710 mm | 715 mm | 804 mm (360 mm blades) | 710 mm |
| Tail rotor diameter | 158 mm | 158 mm | 158 mm | 171 mm | 158 mm |
| Length / height | 640 / 204 mm | 635 / 230 mm | 634 / 202 mm | 705 / 205 mm | n/a |
| Gearing (main : tail) | 1 : 10.08 : 4.24 (12T / 121T) | 1 : 11.5 : 4.24 (13T / 150T) | 1 : 10 : 4.24 (11T / 112T) | 1 : 11 : 4.24 (11T / 121T) | 14T / 150T, tail 25T |
| Weight | 513 g without power system, about 638 g flying | 450 g frame, about 780 g with power | n/a | 730 g without power system | n/a |
| Power | 450MX 3400 kV, 35 A ESC, 325 mm blades | 450M 3500 kV, 35 A ESC | n/a | 460MX 1800 kV (6S), 360 mm blades | 3S 2200 mAh or 6S 1300-1600 mAh, 30-50 A ESC |

All primary (manufacturer and retailer product pages). Typical behaviour, all **estimate**
(validate with an RC pilot or a reference sim): governed headspeed about 2500 to 3200 rpm,
collective about ±12° for 3D, cyclic about ±6 to 8°, heading-hold tail gyro, 3S pack 11.1 V
nominal and 12.6 V full with sag under load, 5 to 6 minutes a flight.
