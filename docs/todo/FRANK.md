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
- [ ] Open and close the pause menu 15 times in a flight: the picture must stay (it was lost at the ninth).
In one session, in this order. Details: [platforms.md](platforms.md), "Quest 3 immersive VR".
- [ ] "How to fly" with the Cadet: the banner, the tags on its parts, the drawn remotes, the stick or trigger that
      glows, the vibration, the fades. Is anything in the way, or hard to read?
- [ ] The comfort chase: does it make you dizzy when it cuts behind the airplane? (Its distance is fine: 2026-12-27.)
- [X] The text: sharp enough now? And does it stay smooth in the woods and in a race? > Frank: Text looks good now
- [ ] Boards: move one by holding the grip, leave VR, come back. Is it where you left it? Those that move: the readouts, the
      lesson's card and the radio, while flying (the pause menu's: being built).
- [ ] Settings, General, **VR remotes: power**: try "Stick: holds" in the Tourer. Better than the trigger?
- [ ] The radio board in the Ground view, and flying with the Xbox pad or the Pocket instead of the remotes.

## Fly it and say what to change
- [ ] The four RC airplane lessons (taxi, takeoff, turns, landing): one control at a time first, then all alone. Does the practice
      feel too held? In the landing, does less power bring the Cadet down fast enough?
- [ ] The National Mall again, on your laptop: the loading screen (6.5 -> 5.3 s on the PC), you stand on the lawn beside the cadet, the height counts from there, the cockpit is whole, and the left mouse button looks around. How many seconds does the laptop take?
      New there on 28 December: the Potomac is greener and browner with uneven patches (the sea stays blue), the Arlington bridge's road is level, and the Lincoln Memorial has its inner columns and chambers. Is the river's colour right?
      Also new: the Capitol, the White House and the World War II Memorial, made by hand. The laptop needs its scenery built again first
      ([maps.md](maps.md), "The other copies of the repo"). The White House still has its East Wing, taken down in October 2025: keep it, or take it out?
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
- [ ] Chrome 160, now on two of your devices (which: ____ and ____): does the game start, with its shadows? Best before
      5 January, when everyone gets it. The Android app is a check of its own. [Steps](to-test/platforms.md), 10.
- [ ] Safari on an iPhone: does the game open and fly? Its test version failed here on a drawing error ([bugs.md](bugs.md)).
- [ ] The Android app on the kPad: a cold start and a free flight.
- [ ] The Windows installer: install it, fly, uninstall it. Not tried yet.
- [ ] Phone checks for the screen staying on and coming back from another app. [Steps](to-test/platforms.md), 1 to 4.
- [ ] `pnpm bench --serve` on the S25 Ultra and the Quest 3 (10 to 20 minutes each; last 2026-12-15, and not on the Quest then), and on a budget phone.

## Decide
- [ ] Engine-failure mission: warn about the flaps, or give more instructions on the way down? Several difficulty levels?
- [ ] Known controller problems (such as Firefox's Xbox triggers): may the game show them to players? None is shipped yet.
- [X] May other sites, such as itch.io, show the game inside their page? > Frank: Yes, we need to include this in the platforms doc and figure out a plan
- [X] "Realistic": should it also turn the wind on? > Frank: Realistic should be a preset, similar to graphics preset. on relaxed wind is off, and we might add more settings later, in realistic wind is on. then if the user changes anything, we call it "custom".
- [X] Install ViGEmBus (a driver that pretends to be an Xbox pad) on your PC, for tests with no controller plugged in? > Frank: Installed, pending restart
- [X] Desktop: Windows only at first, or Linux (Steam Deck) and macOS too? > Frank: Windows and Linux first. Eventually macOS.
- [ ] Which places come inside each download, and which are fetched later?
- [ ] What players may publish (tracks, maps), and who reviews it.
- [X] Free, paid, or free with a paid part. > Frank: Free with upgradeable packages later

## Accounts, money and law
Not needed to keep testing; the first three hold up the closed beta's sign-in. The full list, step by
step: [accounts.md](accounts.md).
- [ ] The game's name and domain: is it free, and which address sends the mail?
- [ ] A mail service: Resend (recommended) or Postmark.
- [ ] Cloudflare: the domain, and separate addresses for testing and for players.
- [ ] A Google Cloud project, if players should sign in with Google.
- [ ] A lawyer or adviser: the LLC, the terms and the privacy notice (with players under 13 as guests, and whether
      the game counts as made for a general audience), and the map data's licence (OpenStreetMap) next to a
      store's copy protection.
- [ ] After that: the Steam, Google Play and Apple accounts, and a certificate to sign the Windows installer.
- [ ] The final icon, before the closed beta.
