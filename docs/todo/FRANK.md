# For Frank: what only you can do

Everything that waits for your hands, your eyes or your decision, in one place. Written 2026-12-24.
The quickest and most useful are first. Tick what is done, or write what you saw under it; an agent then
turns your note into a to-do, takes the line out, and records it in the done file.

**For agents:** when work needs Frank (a real device, an opinion, an account, a decision), add a line
here with what to do, what to look for, and a link to the details. Keep the details in the area file.

## First: about ten minutes at the PC
- [ ] **The Pocket's pitch in Firefox, over USB.** Its layout there does not turn pitch, and Chrome's does. Open the
      controllers app in Firefox, press **Record**, do the four sticks, **Save as tested**.
      Do this before the next line, so one Ship covers both. [Steps](to-test/controllers.md), part 1.
- [ ] **Ship the RadioMaster Pocket again.** Players still get its pitch reversed in Chrome and Edge, over USB and
      Bluetooth: you fixed it in your database, but the game's file has the old one. Controllers app
      (http://localhost:5181), RadioMaster Pocket, **Ship these changes**. It also gives players its layout for
      the desktop app over USB, which the game's file does not have at all. Then tell an agent to commit it.
- [ ] **Your Xbox layout is now everyone's.** Since you shipped it, every gamepad in the standard layout starts with
      your buttons (flight mode on A, flaps on the bumpers, Y the parking brake). Say if you want it for your pad only.

## With the radio and other controllers
- [ ] The Pocket over Bluetooth: Chrome on Android, Firefox on Android, and the desktop app.
      [Steps](to-test/controllers.md), parts 2 to 4.
- [ ] HOTAS One: say which two buttons should move the flaps. B3 and B4 have them now.
- [ ] HOTAS One in Edge or Chrome: 12 of its 22 inputs are still a guess there. **Record** confirms them.
- [ ] Switch Pro and Joy-Cons over Bluetooth, in Chrome: do they fly, and how does the vibration feel?
- [ ] Emax E8, over USB and through Betaflight on the Tinyhawk: **Record** it; its layout is all guesses.
- [ ] Guided calibration on your Xbox pad: does it now feel right from start to end?

## On the Quest 3
In one session, in this order. Details: [platforms.md](platforms.md), "Quest 3 immersive VR".
- [ ] "How to fly" with the Cadet: the banner, the tags on its parts, the drawn remotes, the stick or trigger that
      glows, the vibration, the fades. Is anything in the way, or hard to read?
- [ ] The comfort chase: is it close enough, and does it make you dizzy when it cuts behind the airplane?
- [ ] The text: sharp enough now? And does it stay smooth in the woods and in a race?
- [ ] Boards: move one by holding the grip, leave VR, come back. Is it where you left it?
- [ ] Settings, General, **VR remotes: power**: try "Stick: holds" in the Tourer. Better than the trigger?
- [ ] The radio board in the Ground view, and flying with the Xbox pad or the Pocket instead of the remotes.

## Fly it and say what to change
- [ ] "How to fly" for the other four kinds of aircraft (built 2026-12-23): full-size airplane, both helicopters, drone.
- [ ] The kart circuit's drone race (Town airfield, 24 gates on two levels).
- [ ] Marshfield Tree-line pylons: you found it a little boring and wanted to change it yourself, in the track builder.
- [ ] Missions: the parcel delivery, the pursuit and the air show. [Steps](to-test/missions.md), 2 to 4.
- [ ] Wind: Settings, General, Wind, Gusty, then a free flight. [Steps](to-test/flight.md), part 1.
- [ ] The full cockpits of the Tourer and the piston helicopter.
- [ ] Boston and Logan: the new buildings and bridges. You offered your own photos of its walls.
- [ ] The sounds: flaps, the stall's shaking, the helicopter's blades, the wheels, the piston engine.
- [ ] The kart circuit's curved kerbs: a draft in the track builder, for you to review and release.
- [ ] The model catalogue: which of the models to improve, and where they go. Look at the Japanese garden
      and minigolf sets too: neither has a map yet.

## On phones and the desktop app
- [ ] Safari on an iPhone: does the game open and fly? Its test version failed here on a drawing error ([bugs.md](bugs.md)).
- [ ] The Android app on the kPad: a cold start and a free flight.
- [ ] The Windows installer: install it, fly, uninstall it. Not tried yet.
- [ ] Phone checks for the screen staying on and coming back from another app. [Steps](to-test/platforms.md), 1 to 4.
- [ ] `pnpm bench --serve` on the S25 Ultra and the Quest 3 (10 to 20 minutes each; last 2026-12-15, and not on the Quest then), and on a budget phone.

## Decide
- [ ] Engine-failure mission: warn about the flaps, or give more instructions on the way down? Several difficulty levels?
- [ ] Known controller problems (such as Firefox's Xbox triggers): may the game show them to players? None is shipped yet.
- [ ] May other sites, such as itch.io, show the game inside their page?
- [ ] "Realistic": should it also turn the wind on?
- [ ] Install ViGEmBus (a driver that pretends to be an Xbox pad) on your PC, for tests with no controller plugged in?
- [ ] Desktop: Windows only at first, or Linux (Steam Deck) and macOS too?
- [ ] Which places come inside each download, and which are fetched later?
- [ ] What players may publish (tracks, maps), and who reviews it.
- [ ] Free, paid, or free with a paid part.

## Accounts, money and law
Not needed to keep testing; the first three hold up the closed beta's sign-in. The full list, step by
step: [accounts.md](accounts.md).
- [ ] The game's name and domain: is it free, and which address sends the mail?
- [ ] A mail service: Resend (recommended) or Postmark.
- [ ] Cloudflare: the domain, and separate addresses for testing and for players.
- [ ] A Google Cloud project, if players should sign in with Google.
- [ ] A lawyer or adviser: the LLC, the terms and the privacy notice, and the map data's licence (OpenStreetMap)
      next to a store's copy protection.
- [ ] After that: the Steam, Google Play and Apple accounts, and a certificate to sign the Windows installer.
- [ ] The final icon, before the closed beta.

## On GitHub
- [ ] Delete the merged branches; the list is in [bugs.md](bugs.md), "Repository". Keep `perf/mesh-evaluation`.
