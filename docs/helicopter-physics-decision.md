# Helicopter physics: JSBSim or our own rotor model

Decision (2026-12-10): **our own rotor model in TypeScript** (`packages/core/src/helicopter.ts`),
blade element and momentum theory, behind the existing `FlightModel` interface. JSBSim stays
the "maybe, full size only" item in docs/TODO.md. Revisit if full-size realism needs more than
this (a certified-sim feel, flight-test matching).

## The options

**JSBSim** (LGPL-2.1, C++, compiled to WebAssembly). It has a rotor model (`FGRotor`, blade
element with flapping, after the NASA "Talbot" model), but its only helicopter is an AH-1S
example. There is no model of either of our classes: we would write and tune the XML for
both, the same data work as with our own model, plus learning its rotor's quirks.

**Our own model.** About 500 lines of TypeScript: rotor thrust and torque from blade element
theory with momentum (uniform) inflow; tip-path plane following the cyclic with a flapping
lag; rotor rpm from its inertia and the torques on it; engine or motor, governor, tail rotor,
fuselage drag. Each behaviour asked for is a few lines on top: ground effect (Cheeseman and
Bennett), translational lift (Glauert inflow with forward speed), vortex ring (the empirical
axial inflow curve through the ring state, with its roughness), autorotation (falls out of
the inflow through the disc driving the rotor), and the warnings.

## Licensing

LGPL-2.1 lets a closed game use JSBSim if users can replace the library: on the web, a
separate WASM module loaded at run time, its source (and our changes) offered, and terms that
do not forbid reverse engineering for that purpose. On Steam the same holds with a separate
module. Console stores generally do not allow a user-replaceable module, so JSBSim could
never ship there. Our own model has none of this: it is ours, everywhere.

## Performance (baseline: Blackview BV4900 Pro, a low-end MediaTek phone)

The fixed 240 Hz step leaves about 4 ms a frame at 60 fps for everything. Our model is a few
dozen floating-point operations a step, in the same JavaScript as the rest of the physics: well
under 0.1 ms. JSBSim in WASM costs a JS-to-WASM call and its own frame of work per step,
likely 0.1 to 0.5 ms on that phone, and its WASM module (several MB) loads before the first
flight. Workable, but a cost for nothing we need yet.

## Effort

JSBSim: build pipeline for WASM, a bridge to our `World` (terrain, contacts, air), two
aircraft XML files from scratch, and the LGPL compliance work; contacts and crashes would
follow its rules, not ours. Ours: the model, its tests and two data sets; the contacts,
input, assists and renderer reuse what airplanes and quads have. Ours is less work and keeps
one set of rules for every aircraft.

## What our model does not do

No blade-by-blade flapping dynamics or rotor wake interaction with the tail; inflow is
uniform with a first-order lag (no Pitt-Peters harmonics); vortex ring is an empirical curve
with added roughness, not a wake solution. Good enough for training feel and the published
performance numbers (hover ceilings, autorotation), which the tests check.
