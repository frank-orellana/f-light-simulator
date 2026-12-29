# To test: web and phones (screen stays on, saves kept, pause in the background, safer headers)

Branch: `cloud/batch-platforms`. Pull it, then `pnpm install` (no new packages) and, for most
items, `pnpm dev` (the game on http://localhost:5173 and the LAN address it prints).

Phones need a secure page for some of these (Wake Lock, persistent storage): a LAN address
over plain http is not one. Use Chrome on Android over USB: `adb reverse tcp:5173 tcp:5173`,
then open http://localhost:5173 on the phone (localhost counts as secure). Lock the phone with
`pnpm devices lock SERIAL --why "platforms test"` first, and unlock it after.

## 1. The screen stays on while flying with a controller (needs a phone and a gamepad)

1. On the phone, set the screen timeout to 30 s (Settings > Display).
2. Open the game over USB (above), pair a Bluetooth gamepad, start a free flight and fly
   with the gamepad only, without touching the screen, for 2 minutes.
3. Expected: the screen never dims. Fails if it dims or locks after about 30 s.
4. Press the gamepad's Start (the menu opens) and leave it for 1 minute.
5. Expected: the screen dims and locks after about 30 s (the lock is let go in menus).
6. Unlock, go back to flying with the gamepad: it stays on again.
7. Fly with the touch sticks only (no gamepad moved): the screen may dim as before; touching
   keeps it on anyway. Not a failure either way.
8. Android app (`pnpm android`, kPad): repeat 2 to 3. If the screen dims there, note it: the
   WebView may not honour Wake Lock (todo/platforms.md says what then).

## 2. Saves kept: persistent storage asked after a flight

1. Chrome on a computer, `pnpm dev`, open http://localhost:5173, fly, then press Esc.
2. In DevTools > Console type `await navigator.storage.persisted()`. Chrome decides by itself
   (often false on a new site, true once bookmarked or installed): no prompt is expected, and
   no console error.
3. Firefox: clear the site's data (padlock > Clear cookies and site data), reload, fly, press
   Esc. Expected: Firefox asks once whether the site may store data in persistent storage
   (a prompt by the address bar), only after the first flight, never during it. Allow it, then
   `await navigator.storage.persisted()` in the console gives true. Fails if it asks at load or
   while flying, or asks again in the same visit.
4. iPhone Safari (when Frank checks the iPhone): nothing visible; no error.

## 3. Back from the background: the menu over the paused flight

1. Computer, Chrome: fly, switch to another browser tab for 5 s, come back.
2. Expected: the menu (selection screens) is open over the paused flight; Back to flight
   resumes where it was. Fails if the flight carried on (moved on, crashed) or nothing opened.
3. Phone browser: fly, press Home, open the browser again after 10 s: the same.
4. Phone: fly, turn the screen off with the power button, turn it on: the same.
5. Android app (`pnpm android`): fly, press Home, open the app again: the same (Capacitor's
   pause).
6. Quest browser (2D): fly, press the Meta button and open another app, come back: the same.
7. Desktop app (`pnpm desktop`): minimising does not pause (Electron
   never says the page is hidden; another item). Not a failure.

## 4. Rotate button in the Android app (needs the Android app)

1. `pnpm android` and open the app on the kPad or a phone, with the system's auto-rotate off.
2. The Rotate button (beside Full screen, start menu and in flight) shows, full screen or not.
3. Press it: the app turns to the other orientation; press again: it turns back. Turning the
   device upside down within that orientation follows the sensor.
4. Fails if the button is missing, does nothing, or the app crashes (the plugin is new native
   code, built only on Frank's PC). In Chrome on Android, the button still shows only in full
   screen, as before.

## 5. Esc in full screen

1. Chrome or Edge on a computer, `pnpm dev`: start a free flight, press the Full screen button.
2. Press Esc briefly. Expected: the menu opens and the game stays in full screen (Chrome shows
   "Press and hold Esc to exit full screen" at the top). Press Esc again: back to flying.
3. Hold Esc for about 2 s: full screen ends; the menu is open over the paused flight.
4. Firefox: full screen, then Esc. Expected: full screen ends and the menu opens over the
   paused flight (Firefox keeps the key, so one press does both).
5. In flight, press the Full screen button again to leave: no menu opens, the flight goes on.
6. Desktop app (`pnpm desktop`): the page's Full screen button, then as in 2 and 3. F11 (the
   window's own full screen) is not affected.
7. Fails if Esc in full screen leaves full screen with the flight still running, or the menu
   opens when the game's own button left full screen.

## 6. Web manifest (Quest PWA)

1. `pnpm --filter @f-light/web build:bundle`, then `pnpm --filter @f-light/web exec vite preview`.
2. Chrome DevTools > Application > Manifest: no errors; App id `/`, start URL and scope the
   game's folder, both icons shown. Hosting over HTTPS and the Quest 3 tests stay Frank's.

## 7 and 8. Content security policy and headers of the hosted game

1. `pnpm --filter @f-light/web build:bundle`, then look at `apps/web/dist/_headers`: under `/*`
   it lists Content-Security-Policy, X-Content-Type-Options: nosniff and
   Referrer-Policy: strict-origin-when-cross-origin (and Reporting-Endpoints when built with an
   https VITE_API_URL).
2. `pnpm --filter @f-light/web smoke:built` (also `--browser firefox`, `--browser webkit`):
   passes. The preview server now sends `_headers`, so a blocked load shows as a console error.
3. `pnpm --filter @f-light/web exec vite preview`, open it in Chrome, DevTools > Network >
   the document > Headers: the three headers are there. Fly free flight, a race and a lesson,
   open the controller setup and Settings: the console shows no "Refused to load", "Refused to
   connect" or "violates the following Content Security Policy" message. `pnpm shot` too.
4. With the release API: `VITE_API_URL=https://<the API> VITE_PLACES_BASE_URL=<places URL>
   pnpm --filter @f-light/web build:bundle`; `_headers`' connect-src and img-src list both
   origins. Then on the hosted site after deploying: sign in, sync the profile, a remote place.
5. Android app: `pnpm android`, open the app, chrome://inspect > the app's WebView > Console:
   no CSP message; free flight works. Fails if the app shows a blank page (Capacitor's bridge
   blocked).

## 9. The first preset on slow devices

1. Budget phone (Firefox, which never tells the memory), first visit: clear the site's data,
   open the game over the LAN, fly free flight on the preset it chose (Medium).
2. Expected: about 10 s after the flight starts (5 s settling, then 5 s far too slow), the hint
   "Graphics quality lowered to Low" shows. It took about 25 s before.
3. A computer without a phone: Chrome DevTools > Performance > CPU 20x slowdown, clear the
   site's data, reload, fly: lowered within about 10 to 15 s if it runs under 15 fps.
4. A fast computer or the S25 Ultra: clear the site's data, fly 2 minutes, including the first
   seconds while the scenery builds: the preset stays (no hint). Fails if one hitch lowers it.
5. Then open the menu and start a new flight (Fly, not Resume): "Graphics quality raised to High: this device has room for
   it" shows as it begins, and the flight does not stutter more than the first. If High is too slow there (under 54 fps
   of 60, or 72 of 120, for 30 s), the flight after that is back on Medium with the hint, and stays there. To start over:
   clear the site's data. A script saw the step up on the S21 Ultra (Chrome, 2026-12-29): Medium to High,
   60 fps on both, with the aircraft standing on the runway. Still to try there: flying about, and a phone too slow for High.

## 10. Chrome 160: the game starts, with its shadows (for Frank)

On `main`, not the branch above. Chrome 160 refused every shader with shadows, so there was no ground and no game; the fix is
in build 2253 and later (the number under the tag at the top of the game) and was tried on Linux only. Do A on each device.
Low draws no shadows, so a pass there says nothing: use Medium and High.

Devices: 1. ____________ 2. ____________

A. The browser

1. Chrome > menu (three dots) > Settings > About Chrome: the version starts with 160. If not, stop: that device can't tell.
2. With `pnpm dev` running, open `http://<this computer>:5173` in Chrome on the same Wi-Fi.
3. Settings > Graphics > Graphics quality > Medium, then a free flight. Expected: the ground, the houses and the aircraft are drawn, and the
   aircraft's shadow lies on the ground under it before takeoff.
4. The same on High. Expected: houses and trees cast shadows too. Slow is not a failure here.
5. Fails if "The 3D graphics failed to load" shows, the ground is missing or black, or a shadow named above is not there.

B. The Android app (f-light dev or f-light test)

The app draws with the phone's Android System WebView, which updates apart from Chrome: Chrome 160 on the phone does not mean
the app has it.

1. Android's Settings > Apps > Android System WebView (show system apps if it is not listed): the version starts with 160. If it
   is older, look for its update in the Play Store; with none yet, leave B open and try again after 2027-01-05.
2. Open the app, check its build number (2253 or later; [updating it](../../TOOLS.md#updating-from-the-phone)), then A3 to A5.

If it fails: **Report a bug** in the game sends the picture, the log and the browser's version; write its number here. If that
does not open, write the device, A or B, Medium or High, and what you saw.
When A passes on both devices and B on one, take out this section, the line in FRANK.md and the item in bugs.md.
