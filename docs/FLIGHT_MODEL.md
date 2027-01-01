# Flight model design: component model

> **For agents.** The component flight model in core. Read "Overview" and "The interface", then only
> the part you touch ("Components", "The mixer", "Drones and helicopters"). Tests: "Testing"
> (cases in `packages/core/test/cases/`). What each step built: "Steps"; open work: todo/flight.md.

Airplanes, quads and helicopters all fly on it. JSBSim may join later for full-size aircraft
behind the same interface (see "Other models").

## Goals
- **Feels like the real RC plane.** That covers stalls and spins (one wing first), knife edge,
  hover on the prop, prop torque and prop wash over the tail, and gusty wind. Flight that is
  hard to tell from the real one matters more than numbers that exactly match the real plane.
- **Aircraft come from their specs.** Span, chord, mass, motor and prop, as on a kit box or
  a product page. No aerodynamic tables to invent. A few numbers give a flyable aircraft;
  more numbers refine it.
- **Portable and cheap.** Plain TypeScript in `packages/core`: no DOM, no allocations per
  step, a few hundred force evaluations per step at 240 Hz even on old phones. `pnpm alloc`
  measures the bytes per step of each aircraft (opt-in, too noisy for CI).
- **Testable.** Each part has unit tests. Whole-aircraft behaviour is checked against cases
  stored as data files, so a port to another language can run the same checks.

Not goals for now: full-size accuracy (JSBSim's job), engine thermodynamics, structural
damage beyond "crashed".

## Overview
The aircraft is one rigid body. Each frame of 1/240 s:

1. The **mixer** turns controls (and aux) into what each part does: surface deflections,
   motor throttle, wheel steering.
2. Every **component** works out its force and moment from the airflow it sees where it
   sits. That airflow combines the aircraft's own motion, its rotation (so the wing tips see
   different air), the wind there, and the prop wash if the part is behind the prop.
3. **Contacts** (wheels and other hard points) push back against the terrain and add
   friction.
4. The **rigid body** sums everything and integrates (semi-implicit Euler, quaternion
   orientation).

```
controls ─► mixer ─► components (surfaces, body, motor+prop) ─┐
world (terrain, air, wind) ─────────────────────────────────┤
contacts (wheels, wingtips, nose) ──────────────────────────┴─► rigid body ─► state
```

## The interface
`FlightModel` (core `flightModel.ts`) is the only thing the rest of the game knows. Every model
(ours, JSBSim) flies over the same `World` (core `world.ts`):

```ts
interface World {
  heightAt(x: number, z: number, below?: number): number; // highest top: terrain or a roof (below: under a bridge)
  touchAt(p: Vec3, out: Touch, from?: Vec3): Touch;       // depth inside something solid, way out, surface
  air(position: Vec3, time: number): Air;                 // density and wind
}
interface FlightModel {
  readonly state: AircraftState;                          // also motor rpm, battery, surface deflections
  assist?: AssistLevel;                                   // set by the session
  reset(at: Vec3, heading?: number, spawn?: SpawnOptions): void; // spawn: airborne at agl and speed
  step(controls: Controls, dt: number, world: World, time?: number): void; // time: for gusts
}
```

The session (core `session.ts`) owns the `World`: `fieldWorld(map)` for the ground and
structures, `windyWorld` (`wind.ts`) for the wind setting. An airfield's windsock shows that wind
(`render/airfieldAids.ts`, given by the renderer's `setWind`).

Realism is a preset over separate profile settings (core `profile.ts`, `REALISM_PRESETS`): the
wind, flight time and fuel (`realBattery`) and the cold start (`coldStart`: engines stopped,
checklist; an airplane also brakes by hand and limits its flaps at speed). Relaxed, the default,
has none of them; Realistic has gusty wind and both. `realismOf` reads the preset back from the
settings, or `custom`: nothing stores which one was chosen. A new setting that belongs to the
presets goes in that table.

## Components
All positions and directions are in body axes (x right, y up, z forward, metres), measured
from the centre of gravity.

### Lifting surface
Wing halves, stabiliser and fin, each split into a few **panels** (wing: 3–4 per side).
Separate panels give roll damping, tip stall, spins and differential lift with no extra
rules.

Per panel: position, area, chord, span direction and normal (for dihedral and incidence),
and an airfoil. Lift and drag:
- **Attached flow:** `CL = CL0 + CLα·α`, with `CLα` corrected for aspect ratio. Drag is
  `CD0` plus induced drag `CL²/(π·e·AR)`.
- **Beyond stall:** blend smoothly (sigmoid around the stall angle) into **flat-plate**
  values: `CL = 2·sin α·cos α`, `CD = 1.3·sin² α` (a finite plate; 2 is the infinite one). This covers knife edge, harrier, hover and
  tail slides, all of which RC planes do.
- **Control surface** (aileron, elevator, rudder, flap) as a fraction of the chord: it adds
  `ΔCL` and a pitching moment, and moves the stall angle a little.
- **Downwash:** the stabiliser sees the airflow bent by the wing's lift (`ε = k·CL_wing`,
  with `k` tunable).

Typical airfoils (flat, symmetric, semi-symmetric, flat-bottom) are presets: aircraft data
names one, with optional overrides.

### Body
Fuselage, gear legs and other parts that don't lift: drag in all three body axes, from front,
side and top areas. The side area gives knife-edge side force. A small lift from the
fuselage side can come later.

### Motor and propeller (electric first)
- **Motor:** KV, resistance, battery cells and capacity. Rpm follows the throttle with a
  spool-up lag.
- **Propeller:** diameter and pitch. Thrust and torque from simple coefficients that fall
  as the advance ratio (airspeed against prop-tip speed) grows. That replaces
  "thrust fades at top speed".
- **Reaction torque** rolls the plane against the prop. **Gyroscopic moment** comes from the
  spinning prop: pitch and yaw couple in hard manoeuvres.
- **Prop wash:** a slipstream from momentum theory, `v_wash = √(v² + 2T/(ρ·A))`. Surface
  panels inside the cylinder behind the prop see it, so the rudder and elevator work in a
  hover with no airspeed.
- **Swirl:** the slipstream also twists the way the prop turns, carrying the motor's torque
  (`Q = ṁ·Ω·R²/2`). Over the wing roots it rolls the plane against the torque, and on the
  fin it yaws the nose left. Only 30% of it reaches the surfaces (`SWIRL_EFFECT`): the
  fuselage blocks it where it is strongest. Kits balance what's left with the motor mount's
  **right thrust** and **down thrust** angles, which the spec has too.
- **Battery sag:** voltage drops with load and charge, so power fades during a flight. A pack
  runs down only when its capacity is kept (a setting, off by default: `aircraft.ts`). Empty, it
  gives nothing more: the motor stops.

Full-size light aircraft have a piston engine on a fixed-pitch prop (`PistonPower`, with fuel).
RC glow and gas engines come later: same propeller, different power curve.

### Contacts
Hard points: wheels, tail skid or tail wheel, wingtips and mid-wing (so a tree trunk between
the tip and the fuselage is not passed through), nose, prop tip. Each is a spring and
damper against whatever solid it is in (`World.touchAt`): the terrain or one of the map's
structures, boxes such as a runway's pavement, a hangar or a building.
- **Wheels:** rolling friction forward, strong grip sideways, steering from the rudder for a
  steerable tail or nose wheel, brakes later.
- **No speed from nothing:** a fast hit goes deep into the ground within one step, and the force
  there would throw the aircraft back faster than it came. `limitHit` makes such a hit smaller;
  ordinary landings keep every bit of theirs (`longFlights.test.ts`).
- **Surfaces:** each top is grass, asphalt or concrete, with its own rolling and sideways
  friction (`SURFACES` in `world.ts`). The terrain can be water (a map's `WaterGrid`, from
  land cover): touching it is a crash, however gentle, but for a seaplane's floats ("Floats").
- **Structures:** a point inside one leaves by the face it came in by (landing on a runway
  or a roof, hitting a wall): each contact remembers where it last was outside (within 1 m;
  else the nearest face). So a point past a thin box's middle (a gate's post) is not pushed
  out of the far side, and points in the same box are not pushed opposite ways. A face
  another solid hides (a post's top under its beam, houses wall to wall) is never the way
  out: the next one is. Wheels ride up an edge up to `KERB` (8 cm) high, unless they came in
  from below; above that it is a wall. Wheels only roll on level tops; against a wall they
  are hard points.
- **Stiffness:** wheels and skids are springs that hold the aircraft a little deep
  (`suspension`); other hard points are the frame, ten times stiffer (`FRAME`), so a hit at a
  few m/s does not sink one through a gate's 12 cm bar. Quads also have a point in the
  middle: a post thinner than the gaps between their outer points would otherwise reach it.
  A structure can have an underside above the ground, so aircraft can pass under it (a slot no
  higher than `SLOT`, 12 cm, is filled: an arm in it stayed wedged), and a
  pitched roof (`ridge`): its slopes tilt the way out, so a steep roof tips an aircraft off
  or into a crash, and a shallow one can be landed on. Structures are looked up in a 32 m
  grid, so a town of thousands costs a few checks a contact.
- **Other points:** sliding friction.
- **Crash:** a contact's impact speed or force over its limit (wheels tolerate more than a
  wingtip; each quad sets its own, so a whoop survives what breaks a 5"), or the prop
  touching the ground under power.

### Floats
`floats.ts`, for an airplane with `AirplaneSpec.floats` (the Tourer on floats, `floatplane`). Each float is cut
across into 11 sections, and each feels the water where it is:
- **Buoyancy** by how much of the section is under, along the water's own up; the two hold 1.9 times the weight.
- **Planing:** a section pushes down the water that the one ahead of it did not, which lifts it. Behind the step
  the bottom starts again, higher, so on the step the stern runs dry. Held too high (over 9°), the stern drags again.
- **Drag:** skin friction, and the floats' own waves, most at the hump (about 6 m/s): in all a fifth of the weight.
- **Sideways:** a plate's drag and a keel's lift. **Water rudders** at the sterns turn with the rudder; out of the
  water on the step, the air rudder does.
- **Crash:** meeting the water sinking over 3.6 m/s, sliding sideways over 6 m/s, a bow dug in at speed, or anything
  else of the aircraft in the water. Then it ditches as every other aircraft (`stepWaterCrash`).
- The keels are contacts too, bow to stern, for land and for the bottom of shallow water. They slide like metal, not
  like tyres: a gentle landing on grass or a runway slides 50 to 200 m and stops whole. It cannot take off from land.
- **Assists:** on the water over 8 m/s, every level but acro holds the nose at 6°, which the stick moves by 3° at most
  (`stabiliser.ts`): held back in acro, the sterns drag and it never leaves the water, as with a real one.

Fitted to typical figures for such a floatplane, not to one's own test data: at full power with a notch of flaps it
leaves the water after some 35 s and 650 m, at 30 m/s. In acro, hold the nose up at first, let it down to about 6° once it
planes, and raise it again at flying speed.

Where it starts: `AircraftSpec.floats` says that it may be on water, and only there; the places are in `starts.ts`
(room `water`): Marshfield's sea, Boston's harbour and the Charles. On a map without one it starts in the air.

## The mixer
Aircraft data says how controls reach the parts:
- the normal setup (aileron, elevator, rudder, throttle);
- elevons, V-tail and flaperons;
- aileron differential, flaps from aux, throttle curve.

Built (core `mixer.ts`, `AirplaneSpec.mixer`): the normal setup, aileron differential,
flaperons from the flaps lever, throttle curve, and V-tail (with `stabiliser.dihedral` and no
fin). Elevons wait for a flying wing, which needs sweep in the geometry. Flaps as their own
surfaces come with an aircraft that has them.

Rates, expo and dead zone belong to the **input** layer instead, as on a real radio (a
quad's Betaflight rates: `rates.ts`). They apply to every model. The mixer is the airframe; the input layer is the
transmitter.

## Describing an aircraft
A small spec, plus a builder that generates the components, with defaults for everything
else:

```ts
{
  model: 'component',
  mass: 1.5,
  wing: { span: 1.4, chord: 0.22, dihedral: 3, airfoil: 'flatBottom', position: [0, 0.08, 0.05],
          aileron: 0.25 },
  stabiliser: { span: 0.5, chord: 0.12, position: [0, 0.02, -0.75], elevator: 0.4 },
  fin: { height: 0.2, chord: 0.14, position: [0, 0.1, -0.75], rudder: 0.45 },
  body: { length: 1.1, width: 0.12, height: 0.15 },
  motor: { kv: 1000, cells: 3, prop: { diameter: 0.254, pitch: 0.152 }, position: [0, 0, 0.45] },
  gear: { type: 'tricycle', height: 0.18 },
}
```

The inertia comes from the component masses when given, otherwise an estimate from the
sizes. The visual model (`AirplaneLook`) stays separate; later both can come from one glTF
with named parts.

## Drones and helicopters
Both implement `FlightModel`, use the same spawn helpers, resolve contacts through
`contactForces` and advance the rigid body with `integrate`. Each mixes its own controls.
- **Quad** (`quadcopter.ts`, the Whoop 75 and Racer 5): four of the electric drives above on an X
  frame. Thrust pushes along the body's y at each corner, the drive torque yaws the frame,
  and the feet are skids. Its flight controller works like Betaflight: "actual" rates, a rate
  PID per axis, and an airmode mixer. Touching anything, the PID's integral fades, and it is 0 with the
  throttle down: wound up, it pressed a drone into what held it. The assist level (`assist.ts`) picks its mode:
  - easy: angle mode with height hold and braking;
  - trainer: angle;
  - sport: horizon;
  - acro: rates only.

  The Whoop 75 is fitted to a real 75 mm whoop's blackbox (Betaflight, 800 Hz):
  - Replaying the logged motor outputs and voltage through the drive model and matching the
    logged rpm and current gave kv 20500, 0.215 Ω, and prop coefficients 0.238 thrust and
    0.184 power. It hovers at 27 % output and 19 600 rpm on 34.5 g (weighed).
  - Its ESCs brake (damped mode, `MotorSpec.braking`). A coasting motor fitted the rpm twice as
    badly, and the drone kept a third of its thrust 0.2 s after a throttle cut.
  - Momentum drag: each prop takes the sideways speed of the air it pulls through (ṁ·v,
    strongest in a duct). Without it, a whoop let go at 6 m/s coasted 21 m; now about 6 m.
  - The flip in the log reached 750°/s in about 65 ms; the model takes about 90 ms.
  - The moments of inertia (ducts as rings round each prop, about 1.7e-5 kg·m² in roll)
    roughly match the log's flip. The log was too noisy to fit them closely.
  - The log has no speed, so the drag is physics, not a fit.

  A bound flight-mode switch picks trainer, sport or acro, as on a real quad. Airplanes fly the
  same levels through `stabiliser.ts`, like an RC gyro receiver. Easy and trainer are angle
  mode with a coordinated rudder, easy with an auto throttle that holds the speed the throttle
  was left at (not at full, which is all the power there is); sport is horizon; acro passes the sticks through. Its gains
  scale with airspeed over span, and it never pulls the wing into a stall. At 2× and 4×, in free flight and missions, the hands' roll, pitch
  and yaw count for a half and a quarter (`fastForward.ts`), so it turns about as fast to the eye as at 1×.
- **Helicopter** (`helicopter.ts`): both the electric and piston trainers have a single
  main rotor with cyclic and collective, a geared tail rotor and skid contacts. Rotor
  inertia and the one-way clutch let the rotor keep turning in autorotation. Both start spun
  up at their governed rpm; with Cold start on, a free flight's ground start is cold (`startCold`): the
  rotor spools up over `SPOOL_UP` seconds (8 for RC, 15 full size) once the throttle hold is
  off. See [the rotor model](helicopter-physics-decision.md).

## Other models
JSBSim, if it comes, implements the same `FlightModel` and reads the same `World`. JSBSim
can take the ground height from us. Each aircraft names its model in its data (`'component'`
or `'jsbsim'`); JSBSim's WebAssembly downloads only when someone picks such an aircraft.

## Performance
- A plane has about 15 panels, 1 motor and 6 contacts: a few hundred floating-point
  operations each, 240 times a second. Cheap.
- The real risk is garbage collection on phones. The step uses scratch vectors allocated once
  per model (`addTo(out, a, b)` style helpers) and makes no objects. What `pnpm alloc` still counts is
  numbers: V8 boxes a fraction (16 bytes) passed to or returned from a call it does not inline, and
  it inlines little into a long function. So in the step's busiest loops, pass a whole point rather
  than its x and z, write short vector sums out, and keep a loop in a method of its own.

## Testing
- **Components:** symmetry (mirrored panels give mirrored forces); a flat plate at 90° gives
  drag and no lift; the stall blend is continuous; the prop gives zero thrust at the pitch
  speed; contacts at rest hold the weight.
- **Whole aircraft,** as data cases in JSON (`packages/core/test/cases/airplanes.json`: input
  sequence and expected range):
  - trims to level flight at a mid throttle;
  - stall speed within 10% of the spec;
  - left and right rolls mirror each other apart from torque;
  - a power-off glide ratio in range;
  - knife edge needs rudder;
  - hovers at the expected throttle (for 3D planes);
  - lands from a normal approach without crashing, and crashes from a steep one.
- **Feel:** a debug overlay that draws the force vectors (TODO "Developer debug screen"),
  and parameters editable while flying. Later, compare against real flight logs
  (Betaflight blackbox, ArduPilot).

## Steps
All built, each flyable and tested:

1. **Rigid body, World and contacts:** `world.ts`, `rigidBody.ts`, `contacts.ts`.
2. **Surfaces and body:** `aero.ts`, `airplane.ts` (`ComponentAirplane`, panels from
   `AirplaneSpec`); the Cadet 140 in `aircraft.ts` (`cadetSpec`, measured from its model file);
   cases in `test/cases/airplanes.json`. Knife edge and hover cases wait for a 3D plane: the
   Cadet can do neither.
3. **Motor and propeller:** `propulsion.ts` (`ElectricPower`: battery, ESC, motor, prop, wash and
   swirl); `AircraftState.power` carries rpm, volts, amps, charge and thrust. The Cadet cruises
   at about 55% throttle, as real electric trainers do. Not modelled: P-factor.
4. **Mixer and second aircraft:** `mixer.ts`; the Kestrel 160 (`KESTREL`: low wing,
   semi-symmetric airfoil, 4S with a 12x6 prop, 30% aileron differential). It cruises at about
   60% throttle, stalls near 8.3 m/s and rolls at about 130°/s against the Cadet's 180°/s. It
   needs 3.4° of down thrust, or a hands-off full-power takeoff climbs into a stall.
5. **Wind:** steady wind, gusts and slope lift in `wind.ts` (`windyWorld`), and its setting
   (Profile.wind: off, light, gusty; free flight only), which `FlightSession.wind` flies.
6. **Quad and helicopter** on the same base ("Drones and helicopters"). Racer blackbox tuning
   is separate aircraft work (todo/aircraft.md).

## Open questions
- Semi-implicit Euler at 240 Hz holds the stiff contacts at these masses without sub-steps;
  sub-step the contacts if a new aircraft is not stable.
- Panels per wing half: 4 for now. Compare spin behaviour against cost.
- The Cadet needs 7° of dihedral to hold a bank hands-off, against about 4° on real
  trainers: the model has no high-wing effect (sideslip rolling the plane through the
  fuselage). Add it if other high-wing planes need the same trick. The low-wing Kestrel uses
  8.6°, against about 5° on real low-wing trainers, so the model may be short of roll
  stability in general, not only of the high-wing effect.
- Where airfoil presets and real prop data come from. The UIUC propeller database: check its
  terms before using its numbers.
- References: Beard & McLain, *Small Unmanned Aircraft* (small-aircraft coefficients, stall
  blending); Stevens & Lewis, *Aircraft Control and Simulation* (rigid body, integration).
