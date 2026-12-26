# History: docs/FLIGHT_MODEL.md

Moved out of docs/FLIGHT_MODEL.md on 2026-12-26. Not default reading.

Status: steps 1 to 4 done (see "Steps"). It replaced the placeholder `SimpleTrainer` for RC
airplanes first, then drones and helicopters. JSBSim may join later for full-size aircraft
behind the same interface (see "Other models" below).

## The interface
`FlightModel` stays the only thing the rest of the game knows, extended with the world, so
every model (ours, JSBSim) flies over the same ground and in the same wind:

```ts
interface World {
  heightAt(x: number, z: number): number;     // highest top: terrain or a structure's roof
  touchAt(p: Vec3, out: Touch): Touch;        // depth inside something solid, way out, surface
  air(position: Vec3, time: number): { density: number; wind: Vec3 }; // gusts, later thermals
}
interface FlightModel {
  readonly state: AircraftState;              // gains motor rpm, battery, surface deflections
  reset(at: Vec3, heading: number): void;     // start comes from the map, not a global
  step(controls: Controls, dt: number, world: World): void;
}
```

The session (core `session.ts`) owns the `World`. Today it would be `TEST_FIELD` and still
air.

## The mixer
Aircraft data says how controls reach the parts:
- the normal setup (aileron, elevator, rudder, throttle);
- elevons, V-tail and flaperons;
- aileron differential, flaps from aux, throttle curve.

Done (core `mixer.ts`, `AirplaneSpec.mixer`): the normal setup, aileron differential,
flaperons from the flaps lever, throttle curve, and V-tail (with `stabiliser.dihedral` and no
fin). Elevons wait for a flying wing, which needs sweep in the geometry. Flaps as their own
surfaces come with an aircraft that has them.

Rates, expo and dead zone belong to the **input** layer instead, as on a real radio
(TODO). They apply to every model. The mixer is the airframe; the input layer is the
transmitter.

## Performance
- A plane has about 15 panels, 1 motor and 6 contacts: a few hundred floating-point
  operations each, 240 times a second. Cheap.
- The real risk is garbage collection on phones. Today's math helpers return new arrays.
  The new step uses scratch vectors allocated once per model (`addTo(out, a, b)` style
  helpers), so it allocates nothing per step.


## Steps
Each step ends with something flyable and tested.

1. ~~**Rigid body, World and contacts.**~~ Done: core `world.ts`, `rigidBody.ts`,
   `contacts.ts`. `SimpleTrainer` keeps its aerodynamics; its rate response is now a moment
   on a body with inertia. Tricycle gear, plus wingtips, nose, tail and top as hard points.
   The extra state (rpm, battery) comes with step 3.
2. ~~**Surfaces and body.**~~ Done: core `aero.ts` (coefficients), `airplane.ts`
   (`ComponentAirplane`, panels built from `AirplaneSpec`), the Cadet 140 in
   `aircraft.ts` (measured from its model file since 2026-12-22, `cadetSpec`). Behaviour cases in `test/cases/airplanes.json`. Allocation-free maths in
   the new code, the rigid body and the contacts. Placeholders until later steps: thrust
   (`thrust.max`, `pitchSpeed`) until step 3, a fixed control mapping until the mixer in
   step 4. Knife edge and hover cases wait for the propeller (step 3). The Kestrel still uses
   `SimpleTrainer` until step 4.
3. ~~**Motor and propeller.**~~ Done: core `propulsion.ts` (`ElectricPower`: battery, ESC,
   motor, prop, wash and swirl), used by `ComponentAirplane`; `AircraftState.power` carries
   rpm, volts, amps, charge and thrust. Electric power changes the throttle: the Cadet
   cruises at about 55%, as real electric trainers do. Its battery has no capacity yet, so it
   never runs down (sag only). Not modelled: P-factor; glow and gas engines. Knife edge and
   hover cases wait for a 3D plane, the Cadet can do neither.
4. ~~**Mixer and second aircraft.**~~ Done: core `mixer.ts`; the Kestrel 160 as `KESTREL` in
   `aircraft.ts` (low wing, semi-symmetric airfoil, 4S with a 12x6 prop, 30% aileron
   differential); `SimpleTrainer` removed. The Kestrel cruises at about 60% throttle, stalls
   near 8.3 m/s and rolls at about 130°/s against the Cadet's 180°/s. It needs 3.4° of down
   thrust, or a hands-off full-power takeoff climbs into a stall. Also fixed: the battery's
   sag swung between full and no current when the pack's resistance matched the motor's
   (now solved together).
5. ~~**Wind:**~~ Done: steady wind, gusts and slope lift in `wind.ts` (`windyWorld`), and its
   setting (Profile.wind: off, light, gusty; free flight only), which `FlightSession.wind` flies.
6. **Quad and helicopter** on the same base (done, reviewed 2026-12-15). No shared
   integration work remains. Both pass zero for time to `world.air`, so step 5 must
   supply simulation time for gusts. Racer blackbox tuning is separate aircraft work.


## Open questions (first one, answered by the built steps)

- Semi-implicit Euler at 240 Hz should be stable for stiff contacts at these masses; if not,
  sub-step the contacts. Measure in step 1.
