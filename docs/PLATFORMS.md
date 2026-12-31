# Platform support: features that differ by platform

> **For agents.** Which game features touch the browser or the operating system, and so may need
> their own code or a test on each target. Read the row for the feature you touch; the work is in
> todo/platforms.md, "Platform differences", and todo/screen.md (Sound, Esc in full screen),
> unless a row names another area file. Decisions: DECISIONS.md, Desktop.

Everything is built and tested first in Chrome on a computer. The targets (docs/TODO.md, Platforms):

- **Web, computer:** Chrome and Edge, Firefox, Safari on macOS.
- **Web, phone and tablet:** Chrome on Android, Safari on iPhone and iPad (every iOS browser is
  Safari underneath).
- **Quest browser:** 2D in the headset, and immersive VR through WebXR.
- **Web, inside another site's page,** such as itch.io: planned ([below](#inside-other-sites-pages)).
- **Desktop app:** Electron on Windows and Linux first, macOS later; the Steam build and the Steam Deck.
- **Phone apps:** Capacitor on Android and iOS, a WebView around the same game.

Gotcha: the desktop app turns background throttling off (so controllers keep working behind
other windows), so the page never learns it is hidden; `apps/desktop/main.cjs` mutes on hide and
minimise. `pnpm smoke desktop` checks Electron's full screen and that mute.

## Features

| Feature | Code | Where it differs | State |
| --- | --- | --- | --- |
| Full screen | `ui/fullscreen.ts` | No Fullscreen API on iPhone (Home Screen only); Electron needs the permission; Esc leaves full screen in browsers and Electron (Keyboard Lock in Chromium and Electron; DECISIONS.md, Screen); the apps hide the system bars instead | Electron and Esc done; the apps open |
| Turning the screen | `ui/fullscreen.ts`, `ScreenTurnPlugin.java` | `orientation.lock` only in full screen on Android browsers, never on iPhone; the Android app has its own plugin | Browsers and Android app done; iOS app open |
| Sound starting | `audio/sound.ts` | Browsers start audio only after a touch or key, so gamepad-only players hear nothing; Electron can lift the rule | Open (screen.md, Sound) |
| Sound pausing | `audio/sound.ts`, `apps/desktop/main.cjs` | Hidden tab in browsers; Electron mutes on hide or minimise but not behind other windows; iOS mute switch and interruptions; app pause and resume | Browsers and Electron hide/minimise done; rest open |
| Hidden window, background | `App.vue` (frame loop, `reportFrames`), `platform/background.ts`, `platform/telemetry.ts` | Electron never sets `document.hidden`: it keeps drawing when minimised and sends telemetry only on quit; phones stop the page in the background, and the flight pauses under the menu (hidden page, the Android app's pause) | Phones done; Electron open |
| Screen kept on | `platform/wakeLock.ts`, `dev/benchRunner.ts` | A phone flown with a controller dims and locks: Wake Lock in browsers (HTTPS), in the apps' WebViews to check, `powerSaveBlocker` in Electron | Browsers and Electron done; the apps to check |
| Back button | `platform/backButton.ts` | Browser back and Android back gesture handled; Capacitor's `backButton` event still to wire | Open (Mobile) |
| Controllers and radios | `input/gamepad.ts`, core `controllers/` | Layouts differ by browser and OS; Electron needs background input; the app WebViews untested | todo/controllers.md, todo/platforms.md (Electron prototype) |
| Touch sticks, pinch, one finger (or the mouse, left button held) to look around | `ui/VirtualStick.vue`, `input/touch.ts`, `platform/zoom.ts` | System edge gestures, iOS Safari's long-press and swipe back, many fingers in WebViews | Open |
| Saves | `platform/localProfileStore.ts`, `ui/osd/layout.ts` (`localStorage`), `platform/storage.ts` | Safari clears it after 7 days unvisited, unless kept (persistent storage, asked after a flight; Firefox asks the player); iOS can clear an app's WebView storage; Electron keeps it (smoke test) | Browsers done; the iOS app open |
| Cached places and tiles | `platform/places.ts`, `render/world*.ts` (Cache API) | Remote places need Electron's content security policy opened; offline only in the desktop app | Open |
| Saving and opening files | `ui/controllerFile.ts`, `ui/AccountPanel.vue`, `ui/SettingsScreen.vue` | `<a download>` does nothing in Android's WebView; file pickers in the apps, Electron, Quest | Open |
| Links out | `apps/desktop/main.cjs`, `platform/linksOut.ts` | Electron opens https links in the system browser; the Android app sends links to other sites (clicks and `window.open`) to the phone's browser with Capacitor Browser | Electron and Android done; iOS app to check |
| Sign-in | `platform/account.ts` | Google refuses embedded WebViews: the installed apps use the system browser and their own scheme (ACCOUNTS.md); Steam ticket | Windows and Android built, not tried with real accounts; iOS and the ticket open (todo/accounts.md) |
| Electron menu and shortcuts | `apps/desktop/main.cjs` | The default menu's Alt, reload, developer tools, zoom and close shortcuts stay in the packaged game | Open |
| Graphics preset and layout guess | `platform/device.ts` | Memory only in Chromium; iPads say Macintosh; the Steam Deck has a touch screen; driver blocklists in Electron | Open |
| Platform detection | core `runtime.ts`, `controllers/system.ts`, `platform/runtime.ts` | Telemetry sends the build (web, Quest browser, Electron, the apps). WebXR session state belongs to individual events. `browserSummary` still says Chrome in Electron for controller matching. | Steam flag and `device.ts` open |
| VR | `render/xr.ts` | Quest browser and Chrome/Edge on PC; Electron unproven; no WebXR in the phone apps or iOS | todo/platforms.md (Quest, Electron prototype) |
| Window size and monitors | `render/scene.ts` (resize, pixel ratio) | Steam Deck screen, several monitors in Electron | todo/platforms.md (Steam, Desktop) |
| Offline web | (no manifest or service worker) | Installable site on phones and computers, Quest PWA | Open |
| Browser tests | `apps/web/e2e/` | Playwright runs the smoke flight in Chromium, Firefox and WebKit on pull requests | Flight done; Full screen and reload open |

## Inside other sites' pages

Frank, 2026-12-28: other sites, such as itch.io, may show the game in their page. Not built: today the hosted game refuses every other
site's frame (`apps/web/securityHeaders.ts`). Work: todo/platforms.md, Platform differences.

There are two ways, and they need different things:

1. **A copy on their site.** itch.io takes a ZIP of the web build and shows it in a frame from its own servers, so our headers play no part. Its
   [limits](https://itch.io/docs/creators/html5): 1,000 files, 500 MB in all, 200 MB a file, and only relative paths. Each release is uploaded there too, or
   the copy grows old. Our API and map servers must accept its address.
2. **Our own address in their frame.** Always the newest version. We name each allowed site in `frame-ancestors`. "Everybody" is not an
   option: a page that hides the game under its own buttons could make a signed-in player press them.

Proposed order: itch.io by the first way, as it needs no change to our security. The second when a site asks for it.

What a frame may change. These are expected from how browsers work, and none is tried yet:

| Feature | In a frame |
| --- | --- |
| Controllers, full screen, VR, the screen kept on | Work only if the other site's frame allows each one |
| Keys and the mouse wheel | Nothing arrives before the player clicks into the game, and the page around it may scroll |
| Saves | Kept apart from those on our own site, and some browsers clear them or refuse them |
| Sign-in | Our cookie counts as another site's and may be blocked. Google refuses frames. So it opens in a tab of its own |
| Usage reports and the privacy notice | The same as on our site. The notice's link must work from there |
| Small frame | The game's phone layout may appear on a computer |
