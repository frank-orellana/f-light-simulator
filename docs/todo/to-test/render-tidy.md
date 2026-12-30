# To test: render tidy (smoother frames, fewer leaks, the tourer's switches)

Branch `cloud/batch-render-tidy`. Written in the cloud without a browser: nothing here has been
seen running. Most items should change nothing you can see; they are for frame times and garbage.

First, on the branch: `pnpm install` if the lockfile moved, then `pnpm check`.

## For all of them: frame times, garbage and pictures

1. `pnpm bench --against main` (High; add `--preset low` for a second run). Pass: no scene got
   slower than main beyond its noise, and its before/after pictures match (look at them, as
   docs/PERFORMANCE.md says). Fail: a slower scene, or a picture that differs.
2. `pnpm prof flight --preset low --capture` on main and on the branch. Compare the garbage
   (allocations a second) and `bindForSubMesh` time. Expected: a little less of both on the
   branch, from the frozen materials and the vectors no longer made each frame.
3. `pnpm shot cockpit --aircraft tourer`, `pnpm shot chase`, `pnpm shot overview` and
   `pnpm shot woods` on main and on the branch. Pass: the same pictures, but for the tourer's
   panel switches (item 8). Fail: ground photos missing, black or upside down, or a cabin
   material in the wrong colour.

## 1. World buildings rebuild a little each frame (`worldBuildings.ts`)

1. `pnpm dev`, fly the tourer or a drone over a town with streamed houses (Marshfield, or a
   `?preview=` place with world buildings), in chase view.
2. In Settings, change Scenery detail from High to Low and back, several times.
3. Pass: the houses change detail within a second or so, with no hitch of a frame (watch the
   frame time in Telemetry, or `pnpm bench --menu`). The old houses stay drawn until the new ones
   are in: no gap with no houses. Fail: houses missing after the change, or doubled.

## 2. No wing material leak in the aircraft preview (`preview.ts`)

1. `pnpm dev`, open the aircraft picker (the start menu's aircraft list).
2. Take a DevTools Memory heap snapshot, then pick an aircraft with no model (one shown in
   simple shapes) and another, back and forth about 20 times, and take a second snapshot.
3. Pass: the count of `StandardMaterial` (Comparison view) does not grow by one a pick of a
   drone shown in shapes. Also: an airplane shown in shapes still has its wing and tail. Fail:
   a shapes airplane with no wing, or the materials still growing.

## 3. Turn coordinator and the helicopter cabin (`cabin.ts`)

1. `pnpm dev`, the tourer, cockpit view (the full-size cabin).
2. Turn at a steady bank of about 20°. Pass: the turn coordinator's little airplane banks and
   holds steady at about the rate mark; level flight, it is level.
3. In a turn, pause (Menu or Esc) and wait 5 s. Pass: the little airplane stays banked while
   paused. Fail (the old bug): it levels off while paused, or jumps on unpausing.
4. Pick the piston helicopter (`heliPiston`), cockpit view. Pass: the cyclic, collective and
   pedals move; no yoke, throttle/mixture knobs, flaps lever or switches anywhere (none were
   there before either: they were built and hidden). Check the console for errors.

## 4. Radio screen (`radioScreen.ts`)

1. `pnpm dev`, the Cadet (or any RC airplane), ground view, with the radio screen on (Settings,
   OSD: Radio screen).
2. Pass: the radio screen shows the onboard camera; drag it, pinch or wheel over it, or resize
   the window, and the video, its text and its snow stay together; change Video quality (low, medium, high) and it stays sharp and live. Fail:
   a frozen, black or stretched video.
3. Size the radio, then fly away: from 60 to 400 m it grows from your size, up to 1.4 times, and shrinks again on the way back.
4. Turn the radio screen off. Pass: no errors; `pnpm prof` in the ground view shows no
   `getBoundingClientRect` each frame.

## 5. Fewer objects made each frame (`scene.ts`, `sun.ts`, `sceneryShade.ts`, `cabin.ts`)

Nothing visible should change. Check with `pnpm prof flight` (see `pnpm prof --help` for a
cockpit scene; else fly the tourer in cockpit view with DevTools' allocation sampling):
allocations a second a little lower than main.
1. Race guide and markers that use screen points (the next-gate arrow in a race): still point
   the right way, also when looking straight down (drone, nose down).
2. Shadows (Settings, Shadows: aircraft, then all): the aircraft's shadow sits under it, as on
   main, high and low.
3. Shadows: all, on Ultra, at Marshfield: the scenery's shade on the ground and buildings as on
   main.
4. VR (needs a Quest, or on a computer `?xr=1`, the emulator): the boards still turn to face you as you
   turn your head.

## 6. Frozen materials and photo decoding (`worldTerrain.ts`, `cabin.ts`, `movingParts.ts`, `previewMarkers.ts`)

1. `pnpm dev`, fly out of the local map to where the world ground streams in (high up, any
   place with photos). Pass: the photo tiles come in and get sharper as you go lower, as on
   main; the ground beyond them shows its vertex colours. Fail: tiles that stay grey, black,
   upside down or in the wrong place.
2. Toggle Shadows off, aircraft, all: the world ground still takes the aircraft's shadow (where
   it did on main).
3. Tourer, cockpit view: the attitude ball moves with pitch (the horizon slides), the compass
   card turns with heading, the dials' needles move. Fail: a horizon or compass card that does
   not move (it must not be frozen).
4. An RC airplane at full throttle: the pale prop disc shows; a quad's rotor discs too.
5. `?preview=<slug>` with the debug markers on: the start and pilot pins look as before.
6. Memory: in DevTools Memory, fly a few minutes over world photos; fewer `HTMLImageElement`s
   kept than on main (only those painted on the local ground stay).

## 7. Preview markers and HUD are dev-only (`scene.ts`, `App.vue`)

1. `pnpm dev`, open `http://localhost:5173/?preview=<slug>` (Geodata's "Open in 3D"). Pass: the
   preview HUD opens (it loads a moment later now), with its stats, and the markers layer shows
   the start and pilot pins.
2. `pnpm preview` (production build): plays as before. `?debug=1` there no longer has the
   markers (expected). In the build output, no `PoiPreviewHud` chunk.

## 8. The tourer's panel switches move (`cabin.ts`)

1. `pnpm dev`, the tourer, free flight, cockpit view; look down left of the yoke at the three
   switches (red master, then avionics and magnetos).
2. Pass: they start down, then flip up one after another in the first second and a half.
3. With Realistic on, start on the ground: the master and avionics come up, the magnetos stay
   down; press Start engine: the magnetos flip up.
4. In flight, turn Engine stop on (its switch or button, Controller setup): the mixture knob
   comes out and the magnetos flip down; off again, they flip up.
5. Fail: switches that never move, flip the wrong way, or jitter.

## 9. Shared world helpers (`worldFiles.ts`)

Nothing should change. With `pnpm dev`, fly a place with world terrain, trees, buildings and
taxiways (Marshfield, or a large `?preview=` place): all four stream in as on main, trees and
houses stay off runways and aprons, and the production build (`pnpm preview`) still caches
remote tiles (DevTools Application, Cache Storage: `f-light-world-tiles-v1`).
