# To test: prettier on High and Ultra (scenery batch)

Frank, 2026-12-23: Ultra on his PC looks good. The steps below were not checked one by one.

Branch `cloud/batch-scenery`. Nothing to run first but `pnpm dev`; open the address it prints
in Chrome on a computer with a good graphics card. "Settings" below is the in-game menu's
Settings, tab Graphics. Unless a step says otherwise, fly Marshfield, MA, in the chase view, on a
clear summer day (Season: Summer). Any red error box, a black or frozen screen, or an error in
the browser console counts as a failure. Run `pnpm bench` once at the end and compare its Low
and Medium numbers with `main`: they should not change.

## 1. Ultra: ambient occlusion
1. Settings, Graphics quality: Ultra. Fly low (20 to 50 m) past the hangars and houses.
2. Expected: a soft darkening where walls meet the ground and in corners between buildings,
   fading out by about 300 m away. Graphics quality High: it is gone.
3. Failures: dark halos or squares around trees, the whole picture darker or noisy, edges
   jagged on Ultra (the antialiasing lost), or the console saying a shader failed.
4. With a Quest (WebXR, `?xr=1`) or Settings, FPV goggles not Off: no ambient occlusion.

## 2. Ultra: supersampling
1. Settings, Graphics quality: Ultra. Settings, Render resolution shows 150% chosen.
2. With `?debug=1` the frame-rate box (or the dev tools' canvas size) shows the picture drawn
   at 1.5 times the screen's pixels, at most 4096 pixels wide.
3. Edges of the runway and wires look smoother than on High. Choose 100%: the preset reads
   Custom. Choose Ultra again: 150%.
4. Failure: a blurry picture, a canvas wider than 4096 pixels, or the frame rate collapsing on
   a 4K screen.

## 3. Ultra: trees cast shadows past 1.2 km
1. Ultra, Shadows: Aircraft and scenery. Climb to about 300 m and look at woods 1.5 to 3 km away
   with the sun to your back.
2. Expected: the woods there have soft (coarse) shadows on the ground. On High they have none
   past about 1.2 km.

## 4. Trees sway in the wind on High
1. Graphics quality High. Land, switch to the RC (ground) view and look at trees within 100 m.
2. Expected: the crowns move a little, slowly, all leaning the same way (to the east-south-east),
   each tree in its own time; trunks stay put at the ground. The leaves stay on their branches.
3. Medium and Low: the trees stand still. Failures: trees stretching, leaves leaving the trunk,
   a jump as a tree fades from the near model to its billboard, or jerky motion.

## 5. Impostors blend three views
1. Graphics quality High. Fly a slow circle at 200 m round woods 700 m to 2 km away.
2. Expected: the far trees turn smoothly as you circle, no sudden switch from one picture to
   the next. Low: they still switch (as before).
3. Failures: far trees darker or with dark rims, ghost double images, or holes.

## 6. Shadows of the streamed world's trees and buildings
1. Graphics quality High, Shadows: Aircraft and scenery. Fly out of Marshfield's own square,
   about 1.5 km inland, at 150 m, over the world's houses and woods.
2. Expected: those houses and woods cast shadows on the ground near you. Watch them as new
   tiles stream in: shadows appear for them within a second or two.
3. Failures: no shadows there, shadows of houses not under their houses, or the frame rate
   stuttering every time a tile loads.

## 7. No faint lines over the sea
1. Any preset. Fly over the sea at Marshfield's edge, 100 to 300 m high, looking ahead.
2. Expected: an even sea, no thin green or pale lines in a grid over it.

## 8. No step where Marshfield's terrain meets the world tiles
1. Any preset. Fly low (30 m) along the edge of Marshfield's own terrain (about 7 km from the
   field, where the sharp ground photo ends), then land a wheeled airplane on flat ground there
   and taxi across the edge.
2. Expected: the ground continues without a step or cliff; the wheels roll over it without a
   bump. Failures: a ledge, a gap showing the sky, or the aircraft crashing on flat ground there.

## 9. FPV goggles: the same image twice
1. Settings, FPV goggles: Same image twice. Fly a drone in the FPV (cockpit) view.
2. Expected: the screen split in two halves, each the same view, narrower to the sides. The
   radio screen's picture is not shown. The OSD is still drawn once across the whole screen
   (known, left in docs/todo/screen.md).
3. Back to Off: one full view again, and the radio screen shows again in the ground view.
4. Device: a phone in a cardboard-style headset, or FPV goggles on HDMI, should show one image
   per eye.

## 10. FPV goggles: 3D
1. Settings, FPV goggles: 3D, one per eye. Same flight.
2. Expected: two halves with a slight difference between them (near things shift a little
   left to right); through a phone headset or goggles with a 3D mode, depth.
3. In VR (Quest, `?xr=1`) the setting does nothing: the headset's own two views.
