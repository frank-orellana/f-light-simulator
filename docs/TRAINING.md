# Training mode

> **For agents.** How Training mode works. Code: core `training.ts`, `tutorials.ts`, `lessons/`,
> `data/tutorials.json`; web `render/training.ts`, `render/xrPanels.ts`, `ui/TrainingHud.vue`,
> `ui/trainingCopy.ts`. The types in `training.ts` are the contract; this doc says why. To change a
> lesson, read "Curriculum specification" (its track only); the first lesson of every track, "Your
> controller"; the step engine, "Core architecture"; what may be HTML and what must be in the 3D
> scene, "HTML vs 3D environment (WebXR boundary)". Open work: "Still to do" and todo/aircraft.md,
> Training mode.

Training mode guides a pilot from first stick movements to takeoffs, circuits, hovers,
aerobatics and landings in all five disciplines: RC planes, full-size planes, RC helicopters,
full-size helicopters and FPV drones. It includes **Training pursuit**: following a moving 3D orb
to practise turns, speed, height and flow.

Where things are:
- Catalogue: `data/tutorials.json`, `tutorials.ts`: 5 tracks, 24 lessons, aircraft, maps, default
  assist. Tracks not yet playtested by Frank are gated with `comingSoon` (all but RC planes).
- Lessons: `lessons/{rcPlane,realPlane,rcHeli,realHeli,fpvDrone}.ts`, shared parts in
  `lessons/controller.ts` and `lessons/checklist.ts`; copy in `apps/web/src/i18n/locales/{en,es}.ts`.
- Engine: `training.ts` (`TrainingRunner`, goals, checkpoints, `lockControls`, `speedGuide`,
  `trackGuide`, `liveCue`, guide splines, weighted grading with a 70% pass mark,
  `TrainingSnapshot`); `autopilot.ts` (the holds of "Your controller").
- Progress: `progress.ts`, `achievements.ts`, `gameAccount.ts` (`Profile.progress` with
  `bestScore` and `bestTime`, merged monotonically; `GameAccountBridge`).
- Web: `render/training.ts` (3D markers), `render/partTag.ts`, `render/xrPanels.ts` (VR boards),
  `ui/StartMenu.vue` (`training` screen, per `docs/design/source/Training.dc.html`),
  `ui/TrainingHud.vue`, `ui/TrainingSummary.vue`, `ui/VirtualStick.vue`.

## Goals

1. **Core owns the rules.** Steps, spatial triggers, hold timers, checkpoints, pursuit paths and
   scoring live in `packages/core`, no DOM, Vue or Babylon, covered by `pnpm test`.
2. **Spatial means 3D.** Anything tied to a place in the world (gates, pads, hover boxes,
   glideslope chevrons, the pursuit orb, direction cues) is real 3D geometry in Babylon, never a
   2D screen overlay.
3. **WebXR-ready.** In immersive WebXR the HTML DOM is invisible. Every lesson outputs one
   renderer-agnostic `TrainingSnapshot`: flat screens draw its text in HTML, WebXR on an in-world
   board, with no change to lesson logic.
4. **Input- and mode-agnostic.** Prompts name flying functions (*throttle*, *pitch*, *roll*,
   *yaw*, *collective*, *flaps*), never stick sides or gamepad buttons. Hints follow
   `profile.stickMode`, `profile.keys`, touch sticks or the connected controller.
5. **Forgiving and fast to retry.** A crash or straying far off course resets to the current
   step's checkpoint (mid-air for approach and turn lessons), not to step 1.
6. **Budget-phone and 72–90 Hz VR friendly.** A few frozen unlit materials, simple or instanced
   meshes, no per-frame allocations. In-world textures redraw only when the prompt or discrete
   progress changes.

### In-lesson menu
- No Paused panel and no Exit lesson. In a lesson the Menu button (Esc / B) opens the lesson
  list, which pauses the lesson. It shows Back to lesson (top right, cancels any changes) and a
  bottom bar with Resume (primary, only while the lesson, category and aircraft are unchanged)
  and New lesson; New lesson with the same lesson starts it again. Picking another lesson,
  category or aircraft only offers New lesson, with a note that the progress is lost. The quick
  buttons stay on screen: Menu, Restart lesson (reset), View, Time speed, Fullscreen. Mocks:
  page "Training" boards "Lessons opened from a lesson".

## HTML vs 3D environment (WebXR boundary)

In `immersive-vr` WebXR (Quest 3 browser, PC VR via OpenXR) the browser shows no HTML over the
stereo view (`dom-overlay` is for handheld AR). Anything the pilot must see or use in VR
flight is in the Babylon scene. Flat screens keep crisp HTML for menus, settings,
accessibility and small screens. The split, driven by `TrainingSnapshot`:
- **Pre-flight setup and menus** are HTML (`StartMenu.vue`, `SettingsScreen.vue`,
  `ControllerDialog.vue`, `AircraftSetup.vue`). On a headset the player opens the page in the 2D
  browser before *Enter VR*. An in-VR lesson switcher can read the same `core/menu.ts` and
  `core/tutorials.ts`.
- **All spatial flight aids** are always 3D (`render/training.ts`), the same on flat screens and
  in WebXR.
- **In-flight coaching text, progress, control hints and end-of-lesson actions** have a
  **dual view** of `TrainingSnapshot`: Vue HTML on flat screens; an in-world board
  (`render/xrPanels.ts`) and diegetic highlights in WebXR. Both use the same words
  (`ui/trainingCopy.ts`).

### Element-by-element responsibility matrix

| Training element | Flat screen | 3D scene (flat + WebXR) | WebXR only | Notes |
|---|---|---|---|---|
| **Spatial targets**: taxi gates, hoops, pads, hover cylinders, glideslope chevrons | by the 3D scene | **yes** (`render/training.ts`) | same meshes | World coordinates from core; stereo depth for free. |
| **Pursuit orb and trail** | by the 3D scene | **yes** | same | Halo ring and trail show range and progress without text. |
| **Directional cues**: taxi centerline, next-gate beacon, arrow to the target | 3D cues, plus a 2D edge arrow (like `OsdHomeArrow`) when off-screen | **yes** | 3D cues only (the pilot turns their head) | Saves hunting for a distant gate. |
| **Step instruction, step counter (`2 / 5`), progress bar** | HTML card (`ui/TrainingHud.vue`), `role="status"` | — | board in `render/xrPanels.ts` (`DynamicTexture` quad, as `render/cabin.ts`) | Same i18n keys; the board redraws only when text or discrete progress changes. |
| **Stick and control hints** | arrows on `OnScreenSticks.vue` / `VirtualStick.vue`, keycap badges (`keyHints`) | moving surfaces and rotors on the aircraft (`movingParts.ts`, `heli.ts`) | the remote picture on the card, the real remote's glow ("Your controller") | Read `profile.stickMode` and the active input; never hard-code stick sides. |
| **Step feedback**: gate passed, warning, step complete | short HTML banner or pill | the marker changes (ring flashes green, hover box fills, orb glows) | marker change and the board's status line | Chimes from `audio/sound.ts` would work the same in both (not wired to lessons yet). |
| **Lesson complete / failed / retry** (Replay, Next lesson, Menu) | HTML modal (`ui/TrainingSummary.vue`), controller-first focus | — | result card on the board; its choices are the VR menu (stick and trigger) | The pilot never lifts the headset between lessons. |
| **Achievement unlocked** | listed on `TrainingSummary.vue` | — | on the big message's board over the result | From `recordTutorialCompletion().unlocked`. |
| **Track and lesson browser, aircraft setup, calibration, sign-in** | HTML (`StartMenu.vue`, `AircraftSetup.vue`, `ControllerDialog.vue`, `WelcomeScreen.vue`) | — | the flat browser before VR; later an in-world lesson switcher | Complex forms stay HTML. |

### WebXR placement & comfort rules

1. **Never head-lock instruction panels**: a HUD glued to the face strains the eyes and hides
   the horizon. Anchor `xrPanels.ts` boards to the world or the cockpit:
   - **Ground view (RC):** a world-anchored slate slightly down and left of `FieldMap.pilot`
     (~1.2 m away, out of the main sky sightline).
   - **Cockpit view (full size):** on `cabin.node` (`COCKPIT_LAYER`), a kneeboard or
     glareshield tablet that moves with the cabin.
   - **FPV view:** a curved goggle strip ~2 m away inside the FPV frame, like a real goggle OSD.
2. **Never force Chase view in WebXR**, except the comfort chase of "Your controller" (it
   follows without turning, and fades before the aircraft turns far; Frank tries it first).
   Otherwise a lesson's view in VR is `ground` (RC) or `cockpit` (full size and FPV).
3. **No auto-zoom or forced camera turns in VR Ground view.** On a flat screen Ground view turns
   and zooms to the model, off it where the player looks (`render/cameras.ts`); in WebXR the head does, so RC lessons keep
   markers within ~15–150 m of `FieldMap.pilot`.
4. **What comes along does so lazily, by the head's heading only** (`render/xrFollow.ts`): still while the head
   moves a little, then a glide; never its tilt, or looking down at a board would push it away. The radio of the
   Ground view stays low in front, as if in the hands, and a lesson's card in the view.
5. **A board that can be carried says so**: an amber edge while a remote points at it, and while the grip carries it
   (the readouts, the card, the radio, the pause menu). Its place is kept on the headset (`platform/vrBoards.ts`): the
   radio's from the player's heading, the menu's from where they face as it opens. Nothing is chosen meanwhile.
   "Put boards back" in the pause menu undoes them all.
6. **Keep step copy short.** One sentence per step (≤ 65 characters where possible; a banner
   about 8 words, see "Your controller"), so it fits a portrait phone and a low-resolution
   `DynamicTexture` board.

## Core architecture (`packages/core`)

Lessons are typed data (`lessons/*.ts`), engine-neutral and tested without a browser. The
types (`LessonDefinition`, `LessonStep`, `SpawnPose`, `StepGoal`, `StepFail`, `TrainingMarker`,
`TrainingSnapshot`, `TrainingEvent`) are documented in `training.ts`.

- **Spawns.** Lessons start at named map anchors (`FieldMap.anchors`; on `town`: `rcStrip`,
  `rcPad`, `mainRunway`, `apron`, `apronTaxi`, `roof`), with an offset `[right, agl, forward]`
  in the anchor's frame, a heading offset and a speed. Every flight model's `reset` and
  `FlightSession.resetTo` take `SpawnOptions` (`agl`, `speed`) for airborne starts, props and
  rotors spun up. Another map gets the lessons by defining the same anchor names.
- **Checkpoints.** A crash or a step's failure puts the aircraft back at the step's
  `checkpoint` (after a short pause, or at once on Reset); `teleportOnEnter` moves it there when
  the step starts.

### Composable goal primitives

| Goal kind | Passes when… | Used by |
|---|---|---|
| `control` | a control crosses `min`, `max` or `absMin`, held `holdSeconds` | stick checks, flaps, throttle cut |
| `takeoff` | off the ground, above `minAgl`, held | lift-off steps |
| `zone` | inside a circle or rectangle (below `maxAgl`, on the ground, under `maxSpeed` if set), held | taxi boxes, hold short, pads |
| `gateSequence` | each gate's plane crossed inside it, in order (segment against plane over the 240 Hz step, so nothing tunnels; core `gates.ts`) | taxi gates, climbs, circuits, slaloms, approaches |
| `altitude` | height above ground in `[minAgl, maxAgl]`, held | climbs, circuit height |
| `speed` | air or ground speed in range, held | rotation, cruise, taxi limit, full stop |
| `heading` | turned by `turnDelta`, or holding a heading, within `tolerance` | turns, side-in and nose-in yaw, legs |
| `hover` | inside a 3D cylinder, slow, optionally facing a way relative to `map.pilot`, held | heli and drone hovers |
| `landing` | touched down inside `zone` under `maxSinkRate`, then below `stopSpeed` | every landing |
| `pursuit` | within `captureRadius` of the moving orb for `targetSeconds` | pursuit drills |
| `all` / `any` | all (or any) child goals, at once or `sequential` | combined checks |
| `wait` | `seconds` on the step | checklist items to read |
| `pause` | the pause menu opened since the step began | "Your controller", scene 1b |

## Training pursuit ("follow an orb")

Built (`training.ts` `pursuit`, `render/training.ts`), in `rc-plane-turns`, `fpv-drone-forward`
and `rc-heli-forward`. Stereo depth makes judging the distance to a floating orb natural, so it
suits WebXR well.
- **An air start waits for the player** (drones and helicopters, in every lesson: `heldFor` in
  `training.ts`): put in the air by a checkpoint, the aircraft stands still there, with no clock, goal or fail,
  until the throttle or collective is within 5 % of where the model hovers (`FlightModel.hoverLever`: the
  middle where the assist holds the height). It then goes on from the same place and speed. Meanwhile the
  snapshot has `held` and `freeze`, the banner `raiseToFly` and the hint on that control. A lever already up,
  a centred stick or an autopilot that hovers goes on at once; the other sticks alone do not, as it would
  fall. A step with its own `freeze` or a locked throttle does not wait. Tests: `airStart.test.ts`.
- **Path:** a Catmull-Rom spline relative to a map anchor at `heightAt + agl`, so the orb never
  clips terrain.
- **Pace:** a `baseSpeed` per class (~6 m/s whoop and RC heli, ~12–14 Cadet and Kestrel, ~35–40
  Tourer, ~18 Racer 5) with rubber-banding: far ahead, the orb slows (never below the aircraft's
  stall speed); in `captureRadius` it cruises and the capture timer runs; overtaken, it speeds
  up to stay in front.
- **Look:** a glowing orb with a halo ring that grows with `progress`, both the same green at any distance
  and in every view (the radio's screen too), and a guide line along the path, blue out of range and green in range.
- Later: a dedicated pursuit lesson or drill per track (data only, an entry in
  `data/tutorials.json`).

## 3D training visuals (`apps/web/src/render/training.ts`)

Race mode shares them: the gate crossing test is core `gates.ts`, the neon materials, GlowLayer
and guide tube `render/neon.ts` (see [RACING.md](RACING.md)).

One module draws `TrainingSnapshot.markers` each frame: static Fresnel neon-tube gates
(standing arches on the ground, full rings in the sky), slim persistent `CreateTube` guide
lines through the whole course, ground zones, hover cylinders, blue/green/orange path boxes
(pending, passed, missed), the pursuit orb, pulsing control-surface highlights and 3D pointers
toward an active marker out of view. A whitelisted `GlowLayer` on the main camera only, scaled
by quality (off on `low` and outside training).

Performance rules:
- A fixed pool per marker kind (`GATE_POOL` and the others), toggled with `setEnabled`: no mesh
  created or disposed mid-flight.
- Shared frozen materials; markers cast no shadows.
- Scratch `Vector3` / `Quaternion` reused in `update()`: no per-frame garbage.

## Your controller: the first lesson of every track (Frank, 2026-12-21)

> **For agents.** The design of the first lesson. "The screenplay" (its steps: `pnpm lessons rc-plane-controller`) is what the player sees, "What
> each layer looks like" is how. Do not add text the lesson does not have: the lesson's
> whole point is that the player is not reading.

Usability comes first. Before any flying skill, each track opens with a lesson on the player's
own controller: what moves what. It is the same lesson for every input (keyboard, gamepad,
radio, touch, the headset's remotes), on a flat screen and in VR. The RC airplane's
(`rc-plane-controller`) is the pattern; the other four tracks follow it (a helicopter or drone
uses its own controls and "roll" for "bank").

### Principles (from Frank's notes and VR onboarding guidance)

- **Show, don't tell.** Every control is taught by showing it: the control moves on a picture
  of the player's own controller, then the player moves it, then the aircraft part moves with
  it. A player who reads nothing still finishes the lesson.
- **Focus on what you are trying to teach every moment** (Frank, 2026-12-27, for every lesson): a step
  shows and asks for one thing. For a control that moves a part: first the airplane still and only
  that part moving, then the airplane flying and answering.
- **One control at a time**, each in the same rhythm (a *beat*):
  1. **Show:** a big message names the action in a few words; the world is paused; the
     controller picture plays the movement in a loop.
  2. **Try:** as soon as the player moves that control, the picture follows the player's hand
     (a mirror), and the part on the aircraft glows and moves, all the way with the stick whatever
     the assist level. An airplane's surfaces are asked for both ways, more than half, then a line about
     the part ("See the rudder swing?"), the airplane still all the while.
  3. **Apply:** the world runs again and the aircraft answers.
  4. **Notice:** one short line points at what just happened (at most one per control).
  5. **Done:** "Good!", a second, and a fade to the next scene.
- **The player sets the pace** (Frank, 2026-12-28). A step passes as soon as its control has gone the right way
  for a moment, and a line is not waited out by someone already making the next move: only `READ_SECONDS` (1 s),
  so nothing flashes past. Five seconds without the move (`HELP_SECONDS`), in VR, bring the card with the moving
  picture to the front of the view, under the aircraft so the part stays in sight; it goes back once it is done.
  A flat screen has the picture in view all along.
- **Few words, big.** At most about 8 words per message; no paragraphs anywhere. The remotes'
  guide (`vrGuide()` in `App.vue`, a drawing) does not open before this lesson, which replaces
  it; it opens on the first other flight in VR and from the pause menu.
- **Look at the aircraft, not at the text.** Everything the player needs sits near the
  aircraft: the card just above and left of it, labels on the aircraft, the controller picture
  on the card. The flight readouts are hidden in this lesson.
- **Only what is taught works.** Controls not yet taught are held (an autopilot flies them);
  the view can't be changed (a short notice says so); Pause (Menu or Esc), Skip step and Leave
  always work.
- **Forgiving.** Nothing fails hard: off course, too slow or too long (1:30 a scene) fades back
  to the start of the scene. Rings are wide and not solid.

Advice on Frank's notes (points to change or watch):
- **The rudder line is backwards.** With the stick right, the rudder's back edge swings right
  (seen from behind), which pushes the tail left and the nose right: the rudder moves *with*
  the turn. Use "See the rudder swing right? It turns the nose right." The surprising ones are
  the elevator (pull the stick *down* for nose *up*) and the ailerons (one goes up, the other
  down): the notice lines go there.
- **Chase view in VR** (scenes 1–8 are flown seen from behind): a camera that follows a moving
  aircraft makes many people sick. It is acceptable only as a *comfort chase*: the viewpoint
  moves with the aircraft but never turns (it keeps the heading it had when the scene began),
  follows smoothly, and the scene fades and resets before the aircraft turns far. Scenes
  where the aircraft turns a lot (7, 8) have the viewpoint stay put instead and watch the
  aircraft fly around it, like a spectator. Frank tries this first; if it is not comfortable,
  VR plays those scenes from a fixed viewpoint beside the runway.
- **Words are not needed for "pause and look"**: freezing the world while the controller is
  shown already does it.
- **Sound and touch help more than words in VR**: a soft chime on each "Good!", and the remote
  to use buzzes once when a beat shows it (`input/haptics.ts`). A voice reading the big
  messages is the best guide of all (later; record or synthesise per language).

### The screenplay (RC airplane, `rc-plane-controller`)

The steps, in order, with their words, goals, fails and pictures come from the lesson itself:
`pnpm lessons rc-plane-controller` (`--lang es` for Spanish; `--open` for a page with the storyboard
pictures). Nothing is copied here, so the lesson is the source. The reasons, which the data does not say:

- **Time and area limits.** A step that flies times out after 90 s and fades back to its scene's start
  ("Let's try that again"). Flying out of the lesson's area (600 m) does the same.
- **The steps between fades reset the aircraft** (`checkpoint` with `teleportOnEnter`), so the player
  never has to recover from where the last scene left them.
- **The words name the player's own controller** (see "Controller picture"): "left trigger" is for the
  remotes; a radio says "left stick up", a gamepad its button names, a keyboard its keys ("Power: press
  W"). The banner and card come from `trainingCopy.ts`, which knows the input kind and the player's
  bindings. `pnpm lessons` prints the radio and gamepad wording; the remotes' and keyboard's come from
  `trainingCopy.ts`.
- **The pause step teaches getting around, in a headset only** (`headsetOnly`): the pause menu is where
  Resume, Reset, Skip step, View and Leave VR live, pointed at with either remote and chosen with its
  trigger. The step passes once the menu has been opened, or after 4 s. On a flat screen the step is left
  out (the others keep their numbers, so saved progress stands): over scene 2 a small note, "Pause any
  time", hangs from the Menu button itself with an arrow to it (`ui/InGameMenu.vue`), naming Start when a
  gamepad has it. It goes after 6 s, or at once when the player pauses; the lesson does not wait for it.
  Going into VR before scene 2 is done shows the step there.
- **Taxi, landing and the rest** are later lessons, in the same style (banners, tags, the picture),
  assuming the player knows this lesson. Each moment shows and asks only what it teaches; the four RC
  airplane lessons do so (the other tracks once Frank has tried these):
  - Practice first: one control, the rest held (`lockControls`, and `autopilot` where letting go is not
    enough: `straight` keeps the line). A cue never asks for a held control.
  - A control given back is said on screen (`after`: "Now you hold the height too").
  - It ends with the whole task alone, nothing held; only that part has points.
  - No more steps than things to learn. `rcPlaneLessons.test.ts` keeps these rules and flies the lessons:
    the practice at every assist level, the rest from Trainer to Sport.

### The other tracks (untried by Frank)

The same scenes and words (`lessons/controller.ts`: `openingSteps`, `controlScene`); what differs:
- **Real airplane** (`realPlane.ts`): everything up to the rings (power, each control, a turn each way) in the Tourer, 300 m up at 50 m/s over the
  main runway, wider rings further apart. The end is from the cockpit: full power, lift off.
- **Helicopters and drone** (`rotorController`): lift off; then in a hover the autopilot holds
  the height (`hover`: the easy level with the power centred) while each control is met: turn
  the nose, forward and back, sideways. A helicopter's cyclic is first watched with the aircraft
  still, as the airplanes' parts are: the rotor disc leans both ways with the stick, then it flies.
  Three rings. The end is as its pilot sees it (RC: standing near it; full size: the cockpit;
  drone: its camera): lift off and land, the easy level helping (`easy`), so the power let down comes down slowly.

`controllerLesson.test.ts` flies every one through on every aircraft its track offers.

### What each layer looks like

Four layers, the same in VR and on a flat screen (in VR all are 3D in the scene; on a flat
screen the banner and card are HTML, the tags 3D).

**Banner** (the big message):
- VR (`render/xrPanels.ts`): on a dark plate, 1.5 m away, a little above eye height, text ~70 mm
  tall (about 2.7°), bold; over the aircraft and gliding with it, or in the ground view where
  the player looked. Placed in the world, never head-locked. Fades in and out in 250 ms. The
  card is then smaller, without words.
- Flat: centred across the upper third of the screen, on the dark plate the game's own hints have
  (`.hint` in App.vue), larger (about 3.4 % of screen height), same fade.
- One at a time; a new banner replaces the old one.

**Card** (the instruction and the controller picture):
- A one- or two-word title (the action: "Power", "Turn", "Nose up", "Bank") and the
  **controller picture**; no sentences.
- VR: about 20° left and 12° above the line from the head to the aircraft, 1.2 m away, facing
  the eyes, following lazily as the aircraft moves (`follow()` in `xrPanels.ts`, aimed at the
  aircraft). The grip moves it, and it then stays, but for the help: `comeForward()` brings it to the front
  while the snapshot says `helpInFront`, and back to its place in 0.8 s.
- Flat: top left of the screen, beside the aircraft (chase view keeps the aircraft centred).
- Hidden on banner-only steps (1, 15).

**Tag** (a label on the aircraft part, `render/partTag.ts`, 3D on flat screens and in VR):
- A short label, the part's own name ("Rudder"), with a thin leader line to the part, which glows and
  pulses. It replaces the callout's arrows; the ailerons and the elevator get a line to each
  side.
- **The words keep still and only the lines follow the part** (Frank, 2026-12-23: words on the
  part moved too much, off the screen or onto the banner). Flat: top right, above the banner's
  line. VR: right of the banner, fixed to the seat. In VR the banner and the card also hold
  still until the aircraft is 8° from where they were placed by.
- The RC pilot's radio is lit the same way (`callout: 'radio'`): a frame round its screen pulses in
  the parts' orange (`RADIO_FRAME` in `render/radioModel.ts`, flat and VR) while the text speaks of
  it. The rest is neither dimmed nor blurred: the frame draws the eye alone, and a blur costs frames.

**Controller picture** (what to press):
- The remotes (VR, `render/xrRemotePicture.ts`): a copy of the very model Babylon loaded for the
  remote to use, large, its stick or trigger lit and moved between the model's own end
  positions (the trigger squeezing, the stick tilting left-right or down-up). In "show" it loops the movement; in "try" it follows the player's hand, and goes
  back to the loop 1.5 s after the hand stops. The real remote in the hand glows on the same
  component (`render/xrGlow.ts`) and buzzes once.
- The 2D drawing (`xrRemotesDrawing.ts`, after Frank's reference drawing of the Touch Plus
  remotes) is the fallback: no model loaded, or a step on the Menu button (the models have
  none). Both remotes from above (stick, X/Y or A/B, Menu, thumb rest), the part to use glowing
  with an arrow gliding the way to push; a side view (trigger, grip) when a trigger is asked
  for; a remote with nothing to do faded. A step with two controls (`alsoHints`, the turn's
  rudder with the bank) lights both. The controller manager draws the same shapes (its VR page
  and VR check).
- Radio and gamepad: the two sticks (`VirtualStick.vue`), the one to move lit, an arrow showing
  the way; a gamepad's trigger or buttons named from the player's mapping.
- Keyboard: the keys as key caps, the ones to press lit (`VirtualStick.vue`'s `keyed`), and for
  power the throttle keys.
- Touch: the on-screen sticks themselves light up.
- Never a fixed layout: everything comes from the player's bindings (`xrSource.bindings`,
  `keyHints`, the gamepad mapping).

**Typography:**
- `system-ui`, semibold or bold, as every other readout, note and race or mission card in flight: a lesson is part of
  the game (Frank, 2026-12-29). Barlow is the menus' font. Meta's guidance: sans-serif,
  large x-height, heavier weights in VR, no thin strokes, no text in depth effects.
- The result card (`TrainingSummary.vue`) shares `ui/resultCard.css` with the race's and the mission's.
- **The end of every lesson**, passed or not (core `END_SECONDS`, `END_DARK`): the score is settled at the goal, then the
  flight goes on for 1 s while the view darkens to 60 %, and the result comes in softly over what is left of it (with
  reduced motion it just appears). In the air the autopilot holds the aircraft level for that second. The snapshot's
  `resultShown` says when the result is up; the phase is `lesson_complete` from the goal on.
- Sizes in VR as angles: banner ~2.7°, card title ~1.5°, tag ~1°, nothing under ~0.8°.
  Essential content within the central ~55° of the view.
- Near-white (#F4F6F8) on a dark plate (rgba(16,20,26,0.8)); accent #FFAA44 for "this one"
  (the lit control, the glow), as the stick pads use.

**Sound and touch (VR):** a chime on every "Good!", a soft tick when a beat starts; the remote
to use pulses once (0.6 strength, 80 ms) when its control is shown.

### The lesson engine's fields (core, `training.ts`)

All optional, so other lessons are unchanged:
- `LessonStep.banner` (the big message's key), `freeze` (the world paused, the controls still
  read, so "try" goals pass, and an airplane's surfaces or a helicopter's rotor disc follow them: `FlightModel.pose`,
  eased back when it flies; it lasts through the step's `after`), `tag` (`{ part, textKey }`), `autopilot` (what `autopilot.ts`
  holds: `speed`, `height`, `wings`, `hover`, `straight`, `taxi`, `easy`; the player's input on those axes is
  replaced, not added), `after` (the notice or "Good!" as a banner for `seconds`, in place of
  `STEP_COMPLETE_PAUSE`), `fade` (with `teleportOnEnter`; the snapshot's `fade` 0..1: VR a dark
  sphere round the head, its size taken from the near plane, which cuts whatever is close; flat a full-window fade;
  Skip, Restart step and Replay darken first too, `TrainingRunner.goTo`; a long frame moves it by `FADE_STEP` at most, the
  aircraft moves only once a black frame was drawn, and it clears after three steady frames, 1 s at most), `sceneStart` (a failure goes back to the
  nearest such step).
- `StepFail` `{ kind: 'timeout', seconds }`; `LessonDefinition.hud: 'minimal'` (no flight
  readouts) and `lockView`.
- The copy is resolved in the web app (`trainingCopy.ts`).
- A control goal's `bothWays` (`LOOK_THROW`, 60 %, `LOOK_SECONDS` in all on each side; the hint then
  asks for the side still missing) for a still step whose part is to be seen: keys and d-pads go
  to full throw then (`DigitalSticks.whole`).
- `byHand`: the step passes only once the player has moved `controlHint`'s control its way (15 %, 0.3 s in all), for what the
  aircraft also does by itself: an RC trainer lifts off and climbs on power alone. Rings missed without it fail the step,
  which is flown again. A forgiving ring already behind where a step begins counts as gone by, so nobody waits for it forever.
- `MEET_THROW` (35 %) for every "move it" goal while flying: keys reach it (pitch keys stop at 40 %), and
  the test "every control goal can be reached with keys" keeps it so.
- In an `intro` step (meeting the controls): `READ_SECONDS`, the least a big message shows; the next step's
  `controlHint` already done cuts the `after` line to that; `HELP_SECONDS` without the move sets the snapshot's
  `helpInFront`.

### Build order

All nine items are built (core schema and runner, autopilot holds, the flat banner and card,
3D tags, the VR banner, card, fade, glow and haptics, the 3D remote picture, the VR comfort
chase, `rc-plane-controller` as the screenplay, the other four tracks). Frank has not yet tried
items 4 to 7 and 9 on the Quest (todo/aircraft.md, Training mode).

Acceptance (Frank plays it, flat and Quest): a new player finishes without reading anything
but the banners; never looks away from the aircraft to find the instructions; never sees a
paragraph; can pause, skip a step and leave at any time; a keyboard player finishes too.

## Curriculum specification (5 tracks, 24 lessons)

Each track opens with its "Your controller" lesson (above); the lessons below follow it. The
tables are each lesson's intent; where they differ from `lessons/*.ts` (steps, anchors,
numbers), the code is right. Lesson IDs match `data/tutorials.json` and the locales. All
lessons are on `town` (`TOWN_AIRFIELD`: 160 m RC strip at `x = 0`, 700 m main runway at
`x = 70`, apron at `x = 100`, flat roof at `[-42, 6, -20]`, RC pilot at `[-12, 1.7, -30]`).

Checklists as steps (core `lessons/checklist.ts`): `checklistSteps(kind, phase)` makes one step
per item of a full-size checklist phase (`checklists.ts`), in the checklist's own words with its
key. Items the controls show (flaps, parking brake, engine, throttle, brakes, collective,
pedals) pass once they are so; the others are read (a `wait` goal). Not graded (weight 0). Used:
Before takeoff at the start of `real-plane-takeoff`, Before lift-off at the start of
`real-heli-hover`.

### Track 1: RC planes (`rcPlane` — Cadet 140, Kestrel 160 · Ground view)

| Lesson ID | Assist | Anchor & spawn | Steps (goals & 3D markers) |
|---|---|---|---|
| `rc-plane-controls` | `trainer` | `rcStrip` (ground) | Practice, chase view: 1. **Power** alone, held straight. 2. **Rudder** along the guide, the power held. 3. **Stop in the box**. Then alone, ground view: 4. **Taxi through 2 gates**. 5. **Stop in the box**. |
| `rc-plane-takeoff` | `trainer` | `rcStrip` (ground) | Practice, kept straight and the wings level: 1. **Full power** down the strip. 2. **Lift off**. 3. **Climb** through 2 rings. 4. **Level the nose**. 5. **Ease the power back**. Then alone: 6. **Take off and climb** through 3 rings. 7. **Level out** and hold it for 3 s. |
| `rc-plane-turns` | `trainer` | `rcStrip` (airborne, 30 m AGL, 14 m/s) | Practice: 1. **Turn away** through 2 rings, height and speed held. 2. **Turn holding the height**, the speed held. 3. **Turn towards yourself**: left and right swap. Then alone: 4. **The whole oval** through 4 rings. 5. **Follow the pursuit orb**. |
| `rc-plane-landing` | `trainer` | `rcStrip` (airborne on final, 18 m AGL, 170 m before the strip's anchor, 13 m/s) | Practice, kept straight, one flight from the first ring to the stop: 1. **Less power** brings it down through 2 rings, the nose level. 2. The strip near: **cut the power**, and it glides until 4 m above the ground. 3. **Pull back** just above the ground. Then alone, from further out: 4. **The approach** through 2 rings. 5. **Touch down and stop** on the strip. |

### Track 2: Real planes (`realPlane` — Tourer · Cockpit view)

| Lesson ID | Assist | Anchor & spawn | Steps (goals & 3D markers) |
|---|---|---|---|
| `real-plane-cockpit` | `trainer` | Practice: Taxiway A, north of the `apron`. Alone: `apronTaxi` (both on the ground) | Practice: 1. **Power** alone, held straight. 2. **Rudder** along the line and a turn left, the power held. 3. **Stop in the box** before the runway. Then alone, the other way: 4. **Taxi** along the line through 2 rings. 5. **Turn right and stop** in the box before the runway. |
| `real-plane-takeoff` | `trainer` | `mainRunway` (ground) | The checklist before the takeoff. Practice, kept straight and the wings level: 1. **Full power**. 2. **Lift off** (about 32 m/s, 270 m). 3. **Climb** through 2 rings, about 3 m/s. 4. **Level the nose**. 5. **Power back** to about three quarters. Then alone: 6. **Take off and climb** through 3 rings. 7. **Level out** and hold it for 4 s. |
| `real-plane-circuit` | `trainer` | `mainRunway` (airborne, 140 m AGL, 40 m/s) | Practice: 1. **Turn left** 90°, speed and height held. 2. **Turn right** holding the height, the speed held. 3. **Less power** to come down, the wings held level. Then alone, turns of 300 m radius: 4. **Crosswind**. 5. **Downwind** through 2 rings beside the runway. 6. **Base and final**, coming down through 2 rings. |
| `real-plane-landing` | `trainer` | `mainRunway` (airborne on final, 74 m AGL, 36 m/s, 1050 m before the runway) | Practice, one landing kept in line with the runway: 1. **One notch of flaps**, or slower than 35 m/s. 2. **Little power** down the slope through 3 rings. 3. **Pull back** over the runway, land and stop. Then alone, the same: 4. **Flaps**. 5. **The slope**. 6. **Touch down and stop** on the runway. |

### Track 3: RC helicopters (`rcHeli` — 450 Electric Sport · Ground view)

Lessons start spun up at governed rpm; validate thresholds against `SPORT_450` in playtesting.

| Lesson ID | Assist | Anchor & spawn | Steps (goals & 3D markers) |
|---|---|---|---|
| `rc-heli-hover` | `trainer` | `rcPad` (ground, tail toward `map.pilot`) | Practice, one flight: 1. **Raise the collective** into a hover, the cyclic and pedals held. 2. **Tilt right** to a ring 5 m away, the height held. 3. **Tilt left** to the ring on the other side. 4. **Back over the pad**. 5. **Lower the collective** and set it down. Then alone: 6. **Lift off** and hover. 7. **Hold it** tail-in for 4 s. 8. **Set it down**. |
| `rc-heli-orientation` | `trainer` | `rcPad` (hover, tail-in) | Practice, the height held: 1. **Left pedal**: side-in. 2. **Right pedal**, past the tail: the other side. 3. **Nose down a little**: it goes where the nose points, to a ring. 4. **Nose towards you**, back over the pad, left and right swapped. Then alone, each held about 3 s: 5. **Lift off**, tail-in. 6. **Nose left**. 7. **Nose right**. 8. **Nose-in**. |
| `rc-heli-forward` | `trainer` | `rcPad` (hover, facing down the strip) | Practice, one flight: 1. **Nose down** through a ring, the height held. 2. **Turn right** through 2 rings. 3. **Turn left** through 2 rings. 4. **Stop** in a ring, the height yours too. Then alone: 5. **Lift off** and fly away through a ring. 6. **Follow the orb** round an oval, both turns. 7. **Come back** and hover over the pad. |
| `rc-heli-landing` | `trainer` | `rcPad` (hover, 3.5 m AGL, off to one side) | Practice, one landing with the tail held towards you: 1. **Move over the pad**, the height held. 2. **Lower the collective** into a low ring. 3. **Set it down**. Then alone, from the ground: 4. **Lift off** and over the pad. 5. **Down to the low ring**. 6. **Touch down** softly. |

### Track 4: Real helicopters (`realHeli` — Piston Trainer · Cockpit view)

*(Grounded in `docs/aircraft-references.md`: Robinson R22-class hover ~5 ft / 1.5 m,
keep rotor RPM in green, watch low-G and vortex ring warnings.)*

| Lesson ID | Assist | Anchor & spawn | Steps (goals & 3D markers) |
|---|---|---|---|
| `real-heli-hover` | `trainer` | `apron` (ground, `x = 100, z = -15`) | The checklist before the lift-off. Practice, one flight: 1. **Raise the collective** into a hover, the cyclic and pedals held. 2. **Left pedal** 90° towards the runway, the height held. 3. **Right pedal** back. 4. **Cyclic forward** to a ring 18 m ahead, and stop. Then alone: 5. **Lift off** and hover. 6. **Hold it** for 4 s. 7. **Quarter turn left**. 8. **Quarter turn right**. |
| `real-heli-transition` | `trainer` | `apron` (ground) | Practice, one flight straight ahead: 1. **Raise the collective** into a low hover. 2. **Cyclic forward** through 2 low rings, the height held. 3. **Climb** through 2 rings, the collective yours too. 4. **Level off** above 18 m/s for 3 s. Then alone: 5. **Hover check**. 6. **Speed, then climb** through 2 rings. 7. **Level off** and keep the speed. |
| `real-heli-approach` | `trainer` | `apron` (airborne on approach, 52 m AGL, 22 m/s, 470 m out; alone from 380 m) | Practice, one landing kept in line: 1. **Cyclic** for the speed, level, to a ring, the height held. 2. **Lower the collective** down the slope (7 to 8°) through 3 rings, slowing. 3. **Stop over the pad**. 4. **Set it down**. Then alone, the same: 5. **The slope**. 6. **Stop and hover**. 7. **Touch down** softly. |

### Track 5: FPV drones (`fpvDrone` — Whoop 75, Racer 5 · Cockpit/FPV view)

| Lesson ID | Assist | Anchor & spawn | Steps (goals & 3D markers) |
|---|---|---|---|
| `fpv-drone-hover` | `easy` | `rcPad` (ground) | Practice, one flight: 1. **Raise the throttle** into the low ring (1–4 m), all else held. 2. **Higher**, into the second ring (4–8.5 m). 3. **Yaw right** 90°, the height held. 4. **Yaw left** back. 5. **Tilt** to a ring 12 m ahead, and stop. Then alone: 6. **Low hover** for 2.5 s. 7. **High hover** for 2.5 s. 8. **Half turn right**. 9. **Half turn left**. |
| `fpv-drone-forward` | `trainer` | `rcPad` (hover, 3.5 m AGL; alone from the ground) | Practice, one flight: 1. **Pitch forward** through 2 rings, the height held. 2. **Turn right**, roll and yaw together, through 2 rings. 3. **Turn left** through 2 rings. 4. **Climb** through 2 rings, the throttle yours too. Then alone: 5. **Take off** and fly through a ring. 6. **Slalom** of 3 rings. 7. **Follow the orb**, both turns. |
| `fpv-drone-acro` | `acro` | `rcPad` (airborne, 14 m AGL, 5 m/s) | *(Soft warning if the pilot's flight-mode switch is not in Acro.)* Nothing levels it, so the practice only keeps the unused sticks centred: 1. **Throttle**: keep the height for 4 s. 2. **Bank right**, centre, yaw 90°. 3. **Bank left** and 90° back. 4. **Nose down**, centre, and keep the speed. Then alone, one flight: 5. **Hold it level** for 3 s. 6. **Three rings**, left then right. 7. **Quarter turn left**. 8. **Quarter turn right**. |
| `fpv-drone-landing` | `trainer` | `rcPad` (airborne on approach, 66 m out; alone from 44 m) | Practice, one landing kept in line: 1. **Pitch forward a little** to a ring, the height held. 2. **Less throttle** down through 2 rings. 3. **Stop over the pad** and set it down. Then alone, the same: 4. **Come down** through both rings. 5. **Touch down** softly, throttle to zero. |

## Onboarding, progression, achievements & telemetry

- **Start screen:** the first visit opens the `mode` screen (`core/menu.ts: startScreen`):
  **Training** first, **Free flight** second (one tap skips training). Once account sync
  exists, a non-blocking **Sign in** on the start screen header lets returning players pull
  `Profile.progress` first. Never require sign-in to fly or finish lessons.
- **Progress:** `step_completed` calls `recordTutorialStep`; `lesson_completed` calls
  `recordTutorialCompletion(…, { aircraft })`, saves, runs `syncAchievements` and shows any
  unlocked achievements (the lesson's, and the track's when it finishes).
- **Assist:** a pilot may fly a lesson in another assist level, except where the lesson sets
  `requireAssist` (`fpv-drone-acro`: `acro`), which warns when switched away.
- **Telemetry** (`packages/core/src/telemetry.ts`, anonymous, opt-out or asked first, no IPs; ARCHITECTURE.md):
  `tutorial_start` `{ tutorial, track, aircraft, map, assist, xr }` and `tutorial_finish`
  `{ tutorial, aircraft, completed, stepReached, attempts, seconds, xr }`, to see where players
  get stuck. `completed` means every step was done (the grade is not sent); a lesson left,
  replayed or replaced before the end sends `completed: false` with the step it reached.
- Later: leaderboards and account sync (Accounts and online).

## Still to do

Phase 6, the in-world WebXR training UI (built in `render/xrPanels.ts`: the step's card on the
seat's board left of the readouts, low and turned to the eyes, beside the pilot in Ground and in
the cockpit in Cockpit and FPV; the live cue on the readouts; the result card's choices as the VR
menu; Restart step and Skip in the paused menu; an achievement over the result):
- Try it on a headset.
- Check that no flat HTML training overlay shows in an XR session, controller actions reach
  Retry and Next lesson, and auto-zoom and Chase view (but the comfort chase) are off in XR.
- Profile frame rate on Quest 3 (target 72–90 fps stereo) and confirm no `DynamicTexture`
  redraws on steady frames.

Also: live playtest tuning of the four newer tracks (todo/aircraft.md).

## Open questions & dependencies

- **Helicopter spool-up:** lessons start spun up at governed rpm. Free flight has a cold start
  (`startCold`, FLIGHT_MODEL.md); a start-up step in `rc-heli-hover` can use it later.
- **Drone arm switch:** not every player binds `Controls.aux.arm`. `fpv-drone-landing` should
  complete on throttle at zero when no arm switch is bound, and ask to disarm when one is.
- **Audio and voiceover:** short chimes (gate passed, step complete, warning) from
  `audio/sound.ts` would work the same flat and in WebXR; lessons play none yet. Spoken callouts
  can later key off `promptKey` without changing core.
- **Controller-first navigation:** `TrainingSummary.vue` focuses Next lesson (or Replay) when it
  opens; gamepad and radio navigation between its buttons should work so desktop, TV, Steam
  Deck and VR pilots never need a mouse.
