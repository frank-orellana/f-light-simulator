# Decisions

Cheap to allow for now, expensive to retrofit. Check the sections for your area before building nearby code. Open questions first in each area, then what is decided (keep to these). The wording is as decided; reasoning lives in the area's design doc.

## Accounts

### Open

- **Accounts: email delivery.** Confirm sender domain and choose Resend (recommended for
  beta) or Postmark. As of 2026-12-15, [Workers Free](https://developers.cloudflare.com/changelog/post/2026-11-24-email-sending-workers-free/)
  sends only to verified destinations. [Resend](https://resend.com/pricing) offers 3,000/month
  with a 100/day cap, [Postmark](https://postmarkapp.com/pricing) 100/month free. Count retries
  and resets too. Recheck limits before launch and revisit SES at scale.
- **Accounts: launch review.** Review the seven-day deletion default and confirm age requirements
  with a privacy reviewer for each launch market and store before collecting account data.

### Decided

- **Accounts: email, Google and Steam** (2026-12-15): players may sign in with email, or with
  Google or Steam (OAuth on the web; Steam's own sign-in is OpenID and session tickets, not
  OAuth). Backend as planned: better-auth on Workers + D1, offline-first game, and signing in
  is never required to play. The work is under Accounts and online, "Accounts"; the choices
  still open are in Open above.
- **Accounts: email sign-in = one-time code first, optional password** (2026-12-15): players sign
  in with a 6-digit email one-time code (works everywhere including Electron, Capacitor and
  controllers) and may optionally set a password on their account (plus reset it via email code).
  Email delivery provider stays open in Open above.
- **Accounts: deterministic profile merger** (2026-12-15): offline edits across two devices and
  first-time guest sign-in both use a core merger (`packages/core/src/profileMerge.ts`) with
  per-category rules: monotonic `mergeProgress` for lessons, achievements and race bests; key-wise
  union / 3-way merge for `controllers` and `setups`; 3-way field-wise merge (newer `updatedAt`
  wins on same-field conflict) for preferences; `showWelcome` stays dismissed once dismissed
  anywhere. The scope and opt-out rules below take precedence over timestamps.
- **Accounts: unique `@handle` + free display name** (2026-12-15): like Steam, players have a
  free editable display name (never defaulting to their email) plus an optional unique `@handle`
  for leaderboards, multiplayer and shared tracks.
- **Account identity and linking** (2026-12-15). Only signed-in players can explicitly link
  another method. Never link by matching email. After verifying control of a matching email,
  tell the player "this email has an account, sign in to it and link from there."
  Keep one canonical `@handle` and `displayName`. Linking never overwrites either. Offer
  "Use Steam / Play Games name" when available and suggest an available sanitized handle
  during onboarding. Show both fields on cross-platform leaderboards, shared tracks and
  rooms. Use platform personas in store-native overlays.
- **Name moderation** (2026-12-15). Normalize look-alikes before checking both names against
  an open-source profanity list and reserving admin, official, support, staff, mod and f-light
  variants. Allow one handle change every 30 days. Hold the previous handle for 30 days.
- **Profile scope** (2026-12-15). Keep graphics and flight settings on each device. Sync touch
  and OSD separately for phone, tablet, desktop and XR. Key controller calibrations by
  controller, platform and transport. Telemetry opt-out wins. On sign-out clear account
  data from the device and retain device-local preferences.
- **Platform sign-in** (2026-12-15). Use the Steam session silently in the Steam build.
  Offer "Link email or Google" for cross-play in Settings only. Add Sign in with Apple
  before iOS launch. Play Games and Game Center initially provide achievements only.
- **Account lifecycle** (2026-12-15). Guests can play without registering. Target US 13+
  and country-specific EU thresholds (13-16), pending review. Provide JSON profile export
  and in-app deletion with a short grace period.

## Mobile

### Decided

- **Android 11 minimum** (2026-12-17). Ship and test the Capacitor app on API 30
  and newer. Keep the Android 10 BV4900Pro as the low-end browser benchmark only.

## Desktop

### Open

- **Desktop: operating systems.** Windows first, or Windows, Linux (Steam Deck) and macOS
  from the start. Each adds a build to test and sign; macOS needs an Apple developer account
  for notarisation, Windows a code-signing certificate to avoid SmartScreen warnings.
- **Desktop: distribution outside Steam.** Steam only, or also a direct download (itch.io or
  our own site) that then needs its own auto-update (electron-updater) and signing.
- **Desktop: Electron packaging tool.** Electron Forge or electron-builder. Forge is the
  official tool chain; electron-builder has more targets and its own auto-updater. Pick one
  with the two decisions above.
- **Desktop: PC VR route.** Electron's support for WebXR (PC VR through SteamVR's OpenXR) is
  not certain. If the prototype (todo/platforms.md, Desktop with Electron) shows it doesn't work, decide whether
  PC VR stays in Chrome and Edge only, or waits for a native client.

### Decided

- **Desktop packaging: Electron** (2026-12-15): the desktop and Steam builds wrap the web game
  in Electron. Prototype first what could still hurt it (Steam overlay and Steamworks, gamepads,
  WebXR, several windows); the work is under Platforms, "Desktop with Electron".

## Online

### Open

- **Player-created content policy.** Tracks are intended to be shared and rated
  (`RACING.md`); decide what players may publish (tracks first, maps later) and how publishing
  is governed: owner-curated only, review before publication, or open publication with reports
  and takedowns. Also decide who can remove content and what licence contributors grant.
- **Business model and content access.** Choose the launch model: free (possibly with
  affiliate links), paid up front, free with in-app purchases, or a subscription/supporter
  tier. Decide what stays free (aircraft, tracks, maps) and whether paid access can unlock
  higher-detail streamed map data; this affects accounts, stores and geodata delivery.

### Decided

- **Realtime networking** (2026-12-15). Use one Durable Object per room behind the Worker.
  Serialize joins, countdowns and results there. Keep room rules portable in core,
  with Cloudflare bindings in server index.ts. Use the same WebSocket relay for phone
  control. A short-lived single-use pairing code grants input for one pilot only.
  Discard stale sequences and release held controls on disconnect. Measure relay latency
  before adding direct WebRTC. Clients simulate locally and the room validates crossings
  as in RACING.md. D1 stores durable results, never per-frame input.

## Flight

### Decided

- **Full-size realism** (2026-12-15). Share the RC flight-time switch. Realistic
  defaults to finite fuel on models with a tank, Relaxed to unlimited. A fresh flight
  refills the tank. Keep checklists available in both modes. In Realistic, open the
  preflight checklist on a fresh ground start, never on resume or an airborne start.
  Allow dismissal without blocking controls. Grading belongs to training.
- **RC realism** (2026-12-15). Selecting Realistic should enable the existing finite
  flight time (`realBattery`), Relaxed should default to unlimited. Keep the individual
  override and preserve saved choices on migration. Both modes keep voltage sag and
  the elapsed timer. A fresh flight starts with a full pack.
- **Physics tests as data.** JSON cases (`packages/core/test/cases/`) that a port can rerun.
- **Core language: TypeScript.** Revisit (Rust or C++ to WebAssembly) only for a real
  console port or physics too slow in JS. Keep core small, pure and covered by the cases.
  Flight models are our own; JSBSim is a maybe for full-size aircraft (FLIGHT_MODEL.md).

## Maps and content

### Decided

- **One version of each file format until launch** (2026-12-16): when a format changes, replace
  it: change the writer and every reader, rebuild the files, and remove the old one. No second
  version beside it and no reader for old files. This changes once the game is live.
- **Aircraft catalogue format** (2026-12-15). Keep specs and flight factories in typed core
  TypeScript. A catalogue entry can select a model and its parameters together, and the
  model generator already consumes those specs. Keep names in locales and glTF independent
  of behaviour. If a second engine needs the data, export versioned JSON from the same
  source and validate it on import, without maintaining a second editable catalogue.
- **Coordinates for world-spanning content** (2026-12-15). Keep tracks, missions and room
  positions confined to one map in its fixed frame (map id, x east, y up, z north in metres,
  absolute y as in RACING.md). For routes and rooms spanning real maps, persist WGS84
  latitude and longitude in degrees and altitude in metres above mean sea level. Tag the
  frame in new formats. Convert near the active origin for physics, accounting for origin
  elevation. Never save or transmit a client's floating offset. Existing tracks need no
  migration. Fictional maps have no geographic frame.
- **Map content boundary** (2026-12-15). Keep terrain, imagery, surveyed buildings,
  runways and gates in the geodata build. Put authored props and reusable spawns in
  `maps/<id>/objects.json` (RACING.md). Tracks own their grids and missions own their
  triggers in separate versioned files. Resolve each against the stable map id (place id
  for a built POI), never a build timestamp. Reject missing references in the editor so
  rebuilding imagery cannot silently move a start or drop a trigger.
- **Engine-neutral content.** glTF models, JSON maps, places and tracks; no Babylon-only formats.

## Rendering and performance

### Decided

- **Multiple simultaneous views** (2026-12-15). Use one engine and scene per window.
  On web and mobile, add a radio render target only when visible in Ground view.
  Split goggles duplicate one image by default, with two camera viewports for stereo.
  WebXR owns the two eye views instead. Disable the radio pass in both headset modes
  to bound cost. On Electron, give each extra monitor its own window and scene fed
  by snapshots from the primary simulation. This avoids cross-window frame copies
  but duplicates GPU resources. Gate extra windows on the two-monitor prototype.
- **Performance budget.** A 2019 budget phone stays playable. Follow ARCHITECTURE.md
  "Performance"; anything that trades looks for speed joins the graphics presets.
- **Vegetation by distance, one forest for all.** Presets only move the detail rings and thin
  the far forest; every tree is solid, and near trees are drawn on every device (TREES.md).

## Screen

### Decided

- **OSD per aircraft category** (2026-12-13): airplanes, helicopters and drones each have their
  own elements and layout (core `OsdSettings.layouts`, `OSD_ITEM_CATEGORIES`). The drone OSD is
  drawn on a canvas so WebXR can reuse it. Open: are shown elements and flight data fields per
  kind too (now the same for every aircraft)?

## Controls

### Decided

- **Controller-first menus.** Every screen works with a gamepad alone (consoles, TVs, Steam
  Deck); touch and mouse are extras.
