# Missions to play: rescue, delivery, pursuit and an air show

Branch: `cloud/batch-missions`. Untested in a browser.

Frank, 2026-12-23: flew the rescue (section 1) and the engine-failure landing (section 6). His
notes are to-dos in todo/aircraft.md, Mission mode (the rescue always shows "Low rotor
RPM"). Still to fly: the delivery, the pursuit and the air show (sections 2 to 4).

Before you start: `pnpm check` (types, lint, tests), then `pnpm playthrough mission` (each of the
five missions starts and pauses without an error). For the steps below: `pnpm dev`, open the game,
**Mission** on the first screen, pick the mission in **Choose a mission**, the aircraft named in
the step, then **Fly**. All five missions are on the **Town airfield**. A keyboard, a gamepad or
an RC radio all work; no phone or headset is needed (a Quest 3 check is optional, last section).

In every mission, the panel at the top centre shows the mission's name, "Objective n/N", a clock
(the time left) and the words of the objective to fly now. A failure: missing words (an id such
as `hover` instead of a sentence), a console error, or a marker left in the view after the
mission ends or after **Mission list**.

## 1. Rescue ("Hiker rescue", `town-rescue`)

1. In the mission's aircraft list, the **Piston Trainer** is first and selected. No airplane
   (Cadet, Kestrel, Tourer) is in the list; the drones are. Failure: an airplane listed, or
   another aircraft first.
2. Fly with the Piston Trainer. It starts on the apron by the big hangars. Lift off: the
   objective goes to 2/3, "Fly to the hiker north-west of the field…".
3. Look north-west (about 520 m away): a blue beam stands over the spot. Fly there. On the
   ground: a blue ring 60 m across, a faint blue column over it (20 m high), and a small orange
   figure with a white head (the hiker) in the middle.
4. Come down below 20 m inside the ring and slow to a near hover (under 4 m/s, climbing or
   sinking included). A green bar and "n / 6 s" appear under the objective and fill. Speed up
   or climb out of the column: the count goes back to 0. Hold 6 s: objective 3/3, the marker
   moves to a green ring 80 m across on the apron.
5. Fly back and land on the apron gently (under 5 m/s at touchdown): "Mission complete".
   Time limit 6 min. Also try a crash: "Mission failed", crashed.

## 2. Delivery ("Parcel to the roof", `town-delivery`)

1. Pick the **Racer 5** (first in its list; the Whoop 75 and the Piston Trainer also fly it).
   It starts among the houses east of the hangars, facing the apron.
2. Objective 1/2: an amber ring 30 m across on the apron with an amber crate (the parcel) and
   an amber beam. Land inside the ring. Then "Parcel aboard: land gently" shows in the panel,
   and the marker moves to the pilots' lounge roof, west of the RC strip: a small amber ring
   (14 m across) on the flat roof, with a short column (3 m) and a beam.
3. Take off and land on the roof inside the ring, coming down gently (under 2.5 m/s):
   "Mission complete". Time limit 5 min.
4. Fly it again and land hard (fast descent) with the parcel aboard, anywhere: "Mission
   failed", "The cargo was damaged on touchdown." Failure: no failure on a hard landing.

## 3. Pursuit ("Chase the intruder", `town-pursuit`)

1. Pick the **Cadet 140** (first). It starts on the RC strip. Take off northwards.
2. Objective 2/2, "Follow the orange aircraft…": a small orange airplane (about 5 m across,
   with a pulsing white light on top) starts just north of the strip at 30 m and flies a lap
   round the field (east over the houses, south past the hangars, back west of the strip),
   between 30 m and 45 m up, at 13 m/s, round and round. It flies smooth curves, banks into its
   turns and noses up or down as it climbs or descends. A faint orange bubble (70 m across) is round it.
3. Fly into the bubble: it turns green, and the bar under the objective ("n / 25 s") counts.
   Out of it: orange again, and the count waits (it does not go back to 0). 25 s in all:
   "Mission complete". Time limit 4 min.
4. Failure: the target jumps, turns in a corner, stands still before it is done, flies into the ground or trees,
   or the bubble's colour does not change with you inside.
5. Also fly it with the Racer 5 (FPV): its target flies a smaller lap at 5 m/s, in a 60 m bubble, as
   Easy lets a drone fly no faster than that.
6. With the **Tourer** it starts on the main runway ("Take off from the main runway, northwards."), and
   the target flies a wide lap at 40 m/s, 80 to 110 m up, in a bubble 200 m across. 5 min.
   With the Piston Trainer it starts on the apron.

## 4. Air show ("Air show", `town-airshow`)

1. Pick the **Kestrel 160** (first; the Cadet and the Racer 5 fly it too). It starts on the RC
   strip. Take off.
2. Objective 2/5: under the words, "Figure 1/2: Loop" and two dots, the first orange, beside a small
   moving picture of a loop. In Easy or Trainer it says the mode keeps the aircraft from turning
   over: **Switch to Sport** changes it and the line goes. Fly a
   whole loop (pull up and over, within 20 s): objective 3/5, "Figure 2/2: Roll", the first
   dot green, the second orange. A steep turn must not count as a loop.
3. Fly a whole roll: objective 4/5. The figure line goes; an orange gate frame (30 m wide,
   12 m high, on the ground across the RC strip, with an orange beam over it) shows.
4. Fly through it low along the strip, from either end. Then objective 5/5: a green ring 100 m
   across on the strip; touch down in it, or before it and roll in, from either end: "Mission
   complete". Time limit 6 min.
5. With the **Tourer**: it starts on the main runway, and its figures are "Steep turn left" and "Steep
   turn right", each a full circle with more than 35° of bank, within 60 s; the picture shows an
   airplane circling. In Easy the panel offers **Switch to Trainer** for them. Then the gate and
   the green ring are on the main runway. Time limit 10 min.
6. The Piston Trainer is not in the list: it cannot loop.

## 5. The piston trainer in mission mode

1. In **Choose a mission**, open each mission and look at its aircraft list. The Piston Trainer
   is in the lists of the rescue (first) and the delivery, and not in the engine-failure one.
2. Fly the rescue with it from start to finish (section 1). Failure: it cannot be picked, or
   the mission cannot be finished with it.

## 6. The engine-failure landing still works

1. **Engine failure landing**: the Tourer first, its panel's title right ("Engine failure
   landing", not another mission's name after flying one of the new ones). Fly it; a big green
   ring 720 m across on the main runway shows where to land, with its beam and no column (only
   spots up to 120 m across get one). Every beam goes once you are within 40 m of its ring.

### Its three levels

1. **Choose a mission → Engine failure landing**: pick **Level** 2, then 3, with the Tourer and
   then an RC airplane. Level 2 starts across the runway, level 3 flying away from it; both can be
   glided back. Failure: the runway cannot be reached even flown well, or the level picked is not
   the one flown (also after restart).
2. On **Easy** or **Trainer**, with the Tourer, glide back and leave the flaps up. Failure: once
   the runway is surely made and you are lined up with it, no **LOWER FLAPS** banner, one that
   comes back for flaps already called, or landing with the flaps it called for falls short.

## 7. Optional: Quest 3 (VR)

1. Fly the pursuit in VR: the target, the bubble and the rings show in the headset, without a
   frame-rate drop. Failure: markers only on the flat screen.
