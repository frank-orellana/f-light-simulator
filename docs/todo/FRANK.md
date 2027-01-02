# For Frank: what only you can do

Everything that waits for your hands, your eyes or your decision, quickest and most useful first.
Tick what is done, or write what you saw under it; an agent turns your note into a to-do, takes the
line out, and records it in the done file.

**For agents:** when work needs Frank (a real device, an opinion, an account, a decision), add a line
here: what to do, what to look for, and a link to the details, which stay in the area file.

## With the radio and other controllers
The controllers app lists them for the browser you open it in, tab **To check**.
That app is being written again (CONTROLLER_SETUP.md), so these can wait for the new one, except the
last: guided calibration is the game's own setup, which stays.
- [ ] The Pocket over Bluetooth: Chrome on Android, Firefox on Android, and the desktop app.
      [How to connect it](to-test/controllers.md).
- [ ] HOTAS One: say which two buttons should move the flaps. B3 and B4 have them now.
- [ ] HOTAS One in Edge or Chrome: 12 of its 22 inputs are still a guess there. **Record** confirms them.
- [ ] Switch Pro and Joy-Cons over Bluetooth, in Chrome: do they fly, and how does the vibration feel?
- [ ] Emax E8, over USB and through Betaflight on the Tinyhawk: **Record** it; its layout is all guesses.
- [ ] Guided calibration on your Xbox pad: does it now feel right from start to end?

## On the Quest 3
In one session, in this order. Details: [platforms.md](platforms.md), "Quest 3 immersive VR".
- [ ] VR without `?xr=1` (dev build; a preview only when built with `--dev`): as a flight begins, two large cards ask 3D or 2D.
      Do the cards answer to the remote and to a gamepad, and are their words clear?
- [ ] "How to fly" in VR: a right move goes on at once; after 5 seconds without one, the help comes to the front. Is 5 seconds
      right? Moved aside while still needed, it glides back: good, or should it stay where you put it? Do scene changes fade smoothly?
- [ ] Does VR stay smooth in the woods and in a race?
- [ ] Settings, General, **VR remotes: power**: try "Stick: holds" in the Tourer. Better than the trigger?
- [ ] The radio in the Ground view is now your 3D model, a quarter larger than the real one: can you read its screen, do its sticks move as
      yours do, and is it held at a good place and tilt? It still moves by the grip. Also flying with the Xbox pad or the Pocket instead of the remotes.

## Fly it and say what to change
- [ ] The start menu is now an empty canvas with the turning aircraft: until Fly only the map's files are downloaded, nothing of it is built.
      In the menu: does the aircraft turn without a stop, also in Firefox, on your laptop and on the phone? After Fly: is the loading screen too long
      for you (Boston, High, laptop: some 6 to 8 s, whether you wait in the menu or not; before, 3 to 7 s after 10 s in the menu and up to
      13 s if you pressed Fly at once; with the map's files kept from a visit before, Fly after 10 s in the menu takes 3 s longer than before, after 1.5 s
      it is 1 to 2.5 s faster)? Is all that is near there when it goes, and does the far city come in unnoticed a few seconds later?
      Your choice: leave it so, or build the map behind the menu again (Fly after 1 to 2 s, but the aircraft stands still for the first
      3 to 5 s). Between them: start to build when the last step before Fly is opened. The aircraft turns everywhere: no device needed it still.
      In VR a board "Loading the map…" on a dark ground stands before you until the map is whole: 4.7 s on the Mall, 3.2 in Boston (before: 0.7 s, the map still filling in). You can fly 8 to 9 s after Fly,
      not 12, and the first 15 s on the Mall miss 4 frames a second, not 21. Also yours: leave it so, or enter VR only once the map is ready.
- [ ] The Ground view on a screen: the radio below is your 3D model too, its sticks moving with yours and the video on its screen (phone, tablet and computer).
      Its antennas are left out, as they stood before the aircraft. Now smaller and leaning back.
      Move it with a finger or the mouse, size it with two fingers or the wheel, double tap or click to put it back: good size and tilt to start with?
      Since 2026-12-29 it leans 5 degrees more towards you and its screen has thinner elements: readable on your phone now?
- [ ] RC airplanes: the Onboard view is back, with the OSD over the whole screen. Is the camera in a good place, and the OSD the right size?
- [ ] "How to fly" and the RC airplane lessons again, with your notes in: the text in the game's own look, a left turn after the right
      one, the radio's screen framed in light while the text speaks of it, one green orb, the landing's practice as one flight, and
      the end of every lesson (it darkens for a second, then the result). Is the second long enough? In the headset too.
- [ ] The National Mall again, on your laptop: the loading screen (6.5 -> 5.3 s on the PC), you stand on the lawn beside the cadet, the height counts from there, the cockpit is whole, and the left mouse button looks around. How many seconds does the laptop take?
      New there on 28 December: the Potomac is greener and browner with uneven patches (the sea stays blue), the Arlington bridge's road is level, and the Lincoln Memorial has its inner columns and chambers. Is the river's colour right?
      Also new: the Capitol, the White House and the World War II Memorial, made by hand. The laptop needs its scenery built again first
      ([maps.md](maps.md), "The other copies of the repo"). The White House still has its East Wing, taken down in October 2025: keep it, or take it out?
- [ ] Dotted trees: fly low towards a wood on Medium or High as it is, then with `?tree_dissolve=8` in the address. With it a tree changes to its next
      level of detail within 8 m, not in dots over a long stretch. Do you see trees jump instead? Keep it, or take it out? Off until you say ([trees.md](trees.md), "Dotted trees").
- [ ] The distant mountains (High and Ultra, 2026-12-29): Zurich looking south to the Alps, El Salvador's volcanoes, Lake Tahoe. Are their
      height, haze and foot right, and does anything seem to float? In VR nobody has looked yet ([TERRAIN.md](../TERRAIN.md)).
- [ ] "How to fly" for the other four kinds of aircraft (built 2026-12-23): full-size airplane, both helicopters, drone.
      The helicopters (2026-12-28): held still first, the drawn rotor disc leans with the cyclic, then it flies. Is the lean clear enough?
- [ ] The kart circuit's drone race (Town airfield, 24 gates on two levels).
- [ ] Marshfield Tree-line pylons: you found it a little boring and wanted to change it yourself, in the track builder.
- [ ] Missions: the parcel delivery, the pursuit and the air show. [Steps](to-test/missions.md), 2 to 4.
- [ ] 2× and 4× speed: the sticks now count for a half and a quarter in free flight and missions, so the aircraft turns about as
      fast to your eye as at 1×. The price: at 4× in Trainer the bank stops at about 11° (22° at 2×), so sharp turns and loops
      need 1×. Does it feel right, and does it stay?
- [ ] Wind: Settings, General, Wind, Gusty, then a free flight. [Steps](to-test/flight.md), part 1.
- [ ] The full cockpits of the Tourer and the piston helicopter.
- [ ] Boston and Logan: the new buildings and bridges. You offered your own photos of its walls.
- [ ] The sounds: flaps, the stall's shaking, the helicopter's blades, the wheels, the piston engine.
- [ ] The kart circuit's curved kerbs: a draft in the track builder, for you to review and release.
- [ ] The track builder: a race and its map's scenery, each saved and released on its own (2026-12-23).
- [ ] The model catalogue: which of the models to improve, and where they go. Look at the Japanese garden
      and minigolf sets too: neither has a map yet.

## On phones and the desktop app
- [ ] Safari on an iPhone: does the game open and fly? Its test version failed here on a drawing error ([bugs.md](bugs.md)).
- [ ] The Android app on the kPad: a cold start and a free flight.
- [ ] The Windows installer: install it, fly, uninstall it. Not tried yet.
- [ ] Phone checks for the screen staying on and coming back from another app. [Steps](to-test/platforms.md), 1 to 4.
- [ ] `pnpm bench --serve` on the S25 Ultra and the Quest 3 (10 to 20 minutes each; last 2026-12-15, and not on the Quest then), and on a budget phone.

## Decide
- [ ] Known controller problems (such as Firefox's Xbox triggers): may the game show them to players? None is shipped yet.
- [ ] Restart your PC once, so that ViGEmBus works (installed 2026-12-28). Then an agent tries it ([controllers.md](controllers.md), "Virtual controllers").
- [ ] Which places come inside each download, and which are fetched later?
- [ ] What players may publish (tracks, maps), and who reviews it.

## Accounts, money and law
Not needed to keep testing; the first three hold up the closed beta's sign-in. The full list, step by
step: [accounts.md](accounts.md).
- [ ] The game is called Cadet Flight Simulator (cadetflight.com and cadetflight.app are yours). Left: is the name free as a
      trademark and on Steam and Google Play, and which address sends the mail?
- [ ] A mail service: Resend (recommended) or Postmark.
- [ ] Cloudflare: the domain, and separate addresses for testing and for players.
- [ ] A Google Cloud project, if players should sign in with Google.
- [ ] A lawyer or adviser: the LLC, the terms and the privacy notice (with players under 13 as guests, and whether
      the game counts as made for a general audience), and the map data's licence (OpenStreetMap) next to a
      store's copy protection.
- [ ] After that: the Steam, Google Play and Apple accounts, and a certificate to sign the Windows installer.
- [ ] The final icon, before the closed beta.
