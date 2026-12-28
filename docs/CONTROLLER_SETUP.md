# Controller setup, from scratch

> **For agents.** Requirements for the new controller setup: one flow, used by the game and by the
> controllers app. **Draft: Frank corrects it, then comes a design round; no code before both.** Until it
> replaces them, the old screens (`apps/tools/game-controllers`, `GuidedCalibration.vue`, `ControllerDialog.vue`)
> are frozen: fix only what loses data or stops people flying. The data underneath: CONTROLLER_DB.md and
> CONTROLLER_LAYOUTS.md.

## Decided (Frank, 2026-12-28)

- A full rewrite in new folders. No commit of it repairs an old screen, and no old screen's code is copied.
- The old designs (the 23 `Controller*` and `Guided*` files in `docs/design/source`) go too. The new ones start from this page.
- The game and the app share one setup flow.
- Every screen that changes something says what it is changing, as "Record it for: Any browser" did.
- Old code is reused only with evidence that it works ("What we keep").
- Automatic tests play every flow with the real controllers' data.
- The old screens stay until the new ones replace them, then they are deleted.

## Who it is for

| Who | Wants | Done when |
| --- | --- | --- |
| A player with a controller we know | to fly | they moved the sticks once, saw them move the right way, and pressed Fly |
| A player with one we don't | to fly, without knowing what an axis is | they did what the pictures asked, tried it, and pressed Fly |
| Frank, adding or confirming a controller | every player with it to skip the setup | each part was moved once, the result is saved for the right browsers, and it is in the game |

## The flow

One question per screen. The picture of the controller is the biggest thing on it, and it moves as the real one does.

1. **Which one is it?** "Press any button." It shows the controller's picture and name: *Yes* or *It's another one*.
2. **Let go of everything.** It checks this by itself, and says what is still held.
3. **Move each part.** The part lights up, with the name printed on the controller and one move to make. It says what
   it noticed and goes on by itself. Always there: *Back*, *Skip*, *It moves another way*, *Mine doesn't have this*.
4. **What each part does.** The picture with the actions on it, already filled in. Tap a part to change it.
5. **Try it.** The aircraft follows the controller. *Something is wrong*, then tap the part: only that one is asked again.
6. **Save.** A player's is saved for them. In the app it says what it is for: *this controller, over USB, in any browser*.

A known controller goes 1, 5, 6. An unknown one goes through all six. Frank confirming one goes 1, 2, 3, 5, 6.

## Rules for every screen

1. **Never guess in silence.** What is guessed says so and can be changed there. What is not known is asked.
2. **Say what is being changed**, always in the same place: controller, connection, and for whom ("Any browser",
   "Only Firefox on Windows"). It can be changed there. The usual choice is already made, with one line on when to pick another.
3. **Names, not numbers.** The name printed on the part. "Axis 4" only under *Details*.
4. **Always a way back**, and it keeps what was done. Nothing is saved until the end, and a save can be undone.
5. **One word for how sure we are:** *Works*, *Not tried*, *Doesn't work*, each for a browser. It replaces guessed, looked up,
   tested and shipped on screen.
6. **Suspicious is asked, not saved.** Another part moved than the one asked, or it reads the opposite way to before:
   it says so at once, on that screen, and asks for the move again.
7. **The order of the hand, not of the database:** left stick, right stick, then the front, then the top edge.
8. **It works with only the controller**, only touch, or only a mouse; on a phone held either way; in English and Spanish.
9. **Unplugged halfway** it waits, and goes on from there.

## The app around it

Three screens, and no more until these are good:

- **My controllers:** what is plugged in now, first; then all of them, each with *Works* or *Not tried* for each browser.
  This replaces the To check tab.
- **A controller:** its picture is the page. Tap a part to see and change its name, what it does and where it arrives.
  Buttons: *Set it up*, *Put it in the game*.
- **The flow** above.

Where it arrives stays a small table under *Details*: any browser first, then only the browsers that differ.

Not in the first version: known issues, seen by players, telemetry, merging two controllers, the VR remotes' check and the
drawing editor. The old app does them until each is moved over or dropped.

## What we keep, and why it can be trusted

| Part | Keep? | Evidence |
| --- | --- | --- |
| Finding the channel, the way it goes and its rest (in `record.ts`) | Yes | Frank's own Xbox, 2026-12-28: 20 of 21 parts came out as they were known to be. The other was asked the wrong question, by the code below |
| What it asks and in which order (also `record.ts`) | No, write again | That wrong question (axis 4), the missing Back, and the database's order |
| "Any browser", and only the differences for others (`layouts.ts`) | Yes | 19 tests; the game reads its controllers through it |
| Recognising a controller (`match.ts`) | Yes, but prove it | Tests, and the three controllers in the game. To prove: each real one, in each browser |
| Records and saving (`db.ts`, `edit.ts`, the server) | Yes, stricter | 40 tests. A stick must say which way it moves; today it may be left out |
| Turning channels into flying (`input.ts`) | Yes | It is what every flight uses |
| Drawings | Yes, behind one interface | They look right and the game shares them. Today each has its own component and its own property through several screens |
| Checks (`checks.ts`, `checkRecording.ts`) | No | No check was ever saved. Setting a controller up is the check |
| Capture (`capture.ts`) | No | Finds that something moved, not which way |
| Every old screen: the app's and the game's setup (about 2,200 lines) | No | The reason for this page |

If a kept part fails in the new flow, it is written again too. It is not patched twice.

## The data we start from

The data is a starting guess until the part is moved in the new flow. Only then does the screen say *Works*.

| Controller | What was really tried | Still open |
| --- | --- | --- |
| Xbox One | all 21 parts, move by move, in the desktop app | the other browsers |
| HOTAS One | 10 of 22 parts, in Edge | the other 12, though it is in the game; Firefox has no mapping |
| RadioMaster Pocket | USB 10 parts; Bluetooth 9 on Windows, 9 on Android, 6 in Firefox | pitch over Bluetooth: the two systems disagree |
| Quest 3 remotes | 17 parts, but not which way they go | the directions |
| Joy-Con (left) | 2 of 13 parts | nearly all |
| Switch Pro, the other Joy-Cons, Emax E8 | nothing | everything |

The order to do them: Xbox, HOTAS, Pocket. The rest follow when one is at hand.

## How it is tested

1. **Tapes.** Each time a real controller is set up, the raw values are kept as a file. Tests play them back through the whole
   flow, so a controller is tried once by hand and then on every change. If a setup goes wrong, its tape becomes a test.
2. **Every controller, every flow,** in a browser from the first screen to the save, on a copy of the data.
3. **Clumsy hands:** the wrong stick, the opposite way, letting go early, two things at once, unplugging halfway. None may
   end in a wrong save.
4. **A real USB device:** the Pico playing the Pocket (`pnpm virtual-controller`).
5. **Frank, last.** Frank gets a stage only when 1 to 4 pass, and it should be to judge how it feels, not to find bugs.

It is good enough when a known controller flies after at most 3 presses, an unknown gamepad is set up in under 2 minutes,
and Frank confirms the Xbox from start to end without asking anyone what a screen means.

## Stages

| Stage | What | Frank |
| --- | --- | --- |
| 1 | This page | corrects it |
| 2 | Design round: two or three different directions for the flow and for a controller's page, on a phone and on a computer, to click through | picks one |
| 3 | The flow with the Xbox, on its own page | tries it with the Xbox |
| 4 | HOTAS and Pocket | tries both |
| 5 | The game uses it | flies |
| 6 | The app's two other screens | uses it |
| 7 | The old screens, designs and code are deleted | |

New folders: `packages/controller-setup` (the flow, used by both) and `apps/tools/controllers` (the app).

## For Frank to decide

1. **Parts first, or actions first?** The game asks "move what you want for pitch"; the app asks "move the right stick up". One
   flow needs one way. Proposed: parts first. It is easier to follow with a picture, and the actions fill in by themselves.
2. **The list under "Not in the first version":** is anything there needed from the first day?
3. **Is *Works / Not tried / Doesn't work* enough,** or does Frank want to see more than that on the controller's page?
