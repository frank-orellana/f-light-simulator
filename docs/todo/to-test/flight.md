# To test: Flight (wind, easy and trainer rates, speed hold, helicopter spool-up, pnpm alloc)

Branch `cloud/batch-flight`. First: `git fetch && git checkout cloud/batch-flight`, `pnpm install`,
then `pnpm dev` and open http://localhost:5173 (the keyboard is enough for every item; a
controller works the same). Default keys: W/S throttle (collective), A/D yaw, arrows pitch and
roll, H throttle hold, R reset. Core unit tests: `pnpm test` (all pass).

## 1. Wind setting (Settings, Flying)
1. Open Settings (the gear on the start screen), tab General, card "Flying". A row "Wind" with
   three buttons: Off (pressed), Light, Gusty. Spanish (Language: Español): "Viento",
   Desactivado / Suave / Racheado. Fail: no row, or a missing text shows as a key name.
2. Leave it Off. Free flight, Whoop 75, Marshfield, assist Easy (it holds its height with the
   throttle centred). Lift to about 5 m, centre the throttle, let go: it hovers in place.
3. Pause (Esc), Settings, Wind: Gusty, close, resume. Hands off, the whoop now drifts steadily
   backwards (the wind blows from where the start faces) and bobs with gusts; Easy leans
   against it but it still drifts. Fail: nothing changes until a new flight (it should apply at once).
4. Reload the page: Settings still shows Gusty (saved). Start a lesson (Learn to fly, any
   drone lesson): hands off it hovers still, no drift (lessons stay calm). Do the same with a
   race: no drift. Fail: drift in a lesson or race.
5. Free flight, Cadet 140, Gusty: take off from the start; the climb-out is into the wind (the
   speed over the ground is lower, it climbs steeper). Fly level downwind and upwind: the ground
   speed differs by about 12 to 15 m/s. Turbulence bumps the wings now and then. Set Off: smooth again.
6. Free flight at Town & Country, Gusty: the windsock by the runway points downwind (away from where
   the start faces), nearly level, and moves with the gusts. Wind Off: it hangs, swaying a little.

## 2. A quad's Easy and Trainer rates (aircraft setup)
1. Start screen, Free flight, pick Whoop 75, press "Set up Whoop 75". Under Rates, a new
   heading "Easy and Trainer rates" with two rows, Easy and Trainer, three number boxes each
   (Center Sensitivity, Max Rate, Expo: Easy 60/150/0.3, Trainer 70/300/0.4) and a "Centre – max
   °/s" column. Airplanes and helicopters show no such table.
2. Set Trainer's Max Rate to 100 and close. Fly in Trainer: full yaw (A or D) turns slowly,
   about a third as fast as before. Set it to 600: full yaw spins fast. Changes apply in flight.
3. Same for Easy (pick Easy on the start screen): its Max Rate changes its yaw.
4. Acro and Sport still use the main rates table (unchanged). "Defaults" restores both rows.
5. Reload: the values are kept, per aircraft (the 5" racer keeps its own).

## 3. Airplane easy level holds its speed (auto throttle)
1. Free flight, Cadet 140, assist Easy, Relaxed. Turn on the speed in the OSD if hidden
   (Settings, OSD, Flight data: Speed).
2. Take off with full throttle, climb to about 50 m, then bring the throttle to about half and
   leave it still. Note the speed after a few seconds.
3. Hold full right roll (a 30° turn) for 10 s: the speed stays within about 1.5 m/s of the noted
   one. Then hold half up elevator (a climb): the speed holds (more power is added). Do the same
   in Trainer: the speed drops several m/s in the climb. Fail: speed in Easy drops as in Trainer.
4. Override: in Easy push the throttle to full: it speeds up (the pilot's throttle wins). Pull it
   to idle: it glides down and slows to land (nothing holds at idle). Land as usual.
5. The Easy description on the start screen now ends "...a drone also holds its height, an
   airplane its speed." (Spanish: "...un dron además mantiene la altura y un avión, la velocidad.")

## 4. Helicopter spool-up on a cold start
1. Settings, OSD, Flight data: turn on "rpm" (to watch the rotor).
2. Free flight, 450 Electric Sport, Relaxed: the rotor is already turning at its full rpm at the
   start (as before); W lifts it at once.
3. Same with Realistic (the Relaxed/Realistic chips under the assist level): at the start the
   rotor stands still, then spins up over about 8 s to its governed rpm. Raising the collective
   (W) during the first seconds does not lift it; near the end of the spool-up it lifts.
4. Press H (throttle hold) before it spins up: it stays stopped; H again: the spool-up goes on.
5. R (reset) in Realistic: cold again. After a crash, the automatic restart is spun up (as the
   airplanes' engine stays on after a crash restart).
6. Piston Trainer, Realistic: the spool-up takes about 15 s; the low-rpm horn stays quiet with
   the collective fully down.
7. A helicopter lesson or race: always spun up at the start. Fail: a lesson starts stopped.

## 4b. Realism: Relaxed, Realistic, Custom
1. Start screen, Free flight: the chips under the assist level are Relaxed (pressed on a new
   profile) and Realistic. Settings, General, Flying has the same row, then Cold start, Battery and
   fuel run down, Wind.
2. Press Realistic: in Settings, Cold start and Battery are on and Wind is Gusty. Press Relaxed:
   all three are off.
3. With Realistic on, set Wind to Light in Settings: both places show "Custom" (Spanish
   "Personalizado") pressed. Set Gusty again: Realistic again. Set anything else, then press
   Realistic on the start screen: its three settings are back.
4. Over a paused free flight, picking another preset offers only a new flight; Back to flight
   keeps the settings as they were.

## 5. `pnpm alloc` (no browser)
1. On the PC: `pnpm alloc`. It prints a table, one row per flyable aircraft (cadet, kestrel,
   tourer, heliTrainer, heliPiston, whoop, racer): bytes/step, µs/step, blocks. Takes a few
   seconds. Fail: an error, or "Run it with node --expose-gc".
2. `pnpm alloc --aircraft whoop --wind gusty --field --steps 5000`: one row, the header says
   "gusty wind, town". `pnpm alloc --max 64`: exits with code 1 and names the aircraft over it
   (today all are, 2.4 to 6.7 KB a step: see todo/bugs.md). `pnpm alloc --help` prints the usage.
3. `pnpm console` (developer dashboard): under perf, an "alloc" script with its options.
