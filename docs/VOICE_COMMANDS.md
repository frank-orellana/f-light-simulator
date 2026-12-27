# Voice commands: can they work? (findings, 2026-12-27)

> **For agents.** Frank's question (2026-12-26, todo/controllers.md): can spoken commands such as
> "cadet: look left", "open menu", "mode acro", "speed 4x" work, with downloadable recognition files
> or the platform's own recognition, without costing performance? Read "In short", then the
> platform you work on. Nothing is built yet.

## In short

Yes, on most platforms, if the game keeps to a short list of commands and listens only while a
button is held (push to talk). There is no single recognizer for every build, so the game needs one
seam with a recognizer per platform behind it, and its own matching of words to commands in core,
the same for all.

- **Chrome and Edge on a computer:** the browser's own recognition (the Web Speech API). Since
  Chrome 138 it can run on the device (`processLocally`, with `SpeechRecognition.available()` and
  `install()`): a language pack of about 60 MB, downloaded once with the player's consent. Without
  it, Chrome sends the audio to Google's servers, so it needs a connection.
- **The Android app:** Android's own recognizer, through a Capacitor plugin such as
  `@capacitor-community/speech-recognition` (Android and iOS, partial results, the RECORD_AUDIO
  permission). The Android WebView has no Web Speech recognition of its own, and Chrome's
  on-device recognition is for desktop only.
- **The desktop app (Electron):** no built-in recognition. Electron's Web Speech has no Google key,
  and its on-device recognition is a stub that answers "unavailable" (Electron PR 52955). So it
  needs recognition of its own, from files: Vosk compiled to WebAssembly (`vosk-browser`), which
  runs in a Web Worker and loads a model from a `.tar.gz`.
- **Firefox:** no speech recognition. Vosk, as in Electron, or no voice there.
- **Safari and iOS:** Safari has `webkitSpeechRecognition` (Apple's servers); the iOS app would use
  the same Capacitor plugin as Android. Untried.
- **Quest 3 (browser and WebXR):** not known; to try on the headset.

## The commands

A few dozen phrases, not dictation: an aircraft's name, a verb and a value ("cadet: look left",
"open menu", "mode acro", "speed 4x"). Matching is plain code in core (words to an action in
`AUX_CONTROLS` or a menu step, with numbers and synonyms per language), tested like the rest, and
the same whichever recognizer heard the words. A short list may also be given to a recognizer that
takes one, to be more accurate (whether `vosk-browser` and the Web Speech API do: below, Not checked).

## Performance

- **Push to talk:** the microphone and the recognizer run only while a button (a controller's, or a
  key) is held, so nothing listens or costs anything the rest of the time, and no word from the room
  starts a command by accident.
- **Off the main thread:** the browser's and Android's recognizers run outside the page; Vosk runs in
  its own Web Worker. The flight step and drawing stay as they are.
- **To measure before building:** the frame rate on the kPad (Low, 60 fps) while the Android
  recognizer listens; Vosk's model load time and memory in Electron, with a small English and a
  small Spanish model; how long a command takes from the end of the word to the action (aim: under
  half a second).

## What it needs elsewhere

- The microphone is allowed by the hosted game's headers (`apps/web/securityHeaders.ts` leaves it out
  of `UNUSED_FEATURES` for this). The desktop app's permission rules (`apps/desktop/policy.cjs`) and
  the Android manifest (RECORD_AUDIO) would need it added.
- The privacy text: audio stays on the device where it can (on-device Chrome, Vosk, Android's
  offline languages); where it cannot (Chrome without the pack, Safari), the player is told first.
- Vosk's models are separate downloads with their own licences, to check per model before bundling
  any (todo/geodata.md's licence rule applies the same way).

## Not checked here

Vosk's model sizes and its grammar support in `vosk-browser` (its README does not say), the
Capacitor plugin's offline mode and licence, Quest and Safari. Each is a short trial on the device.

## Sources (read 2026-12-27)

- Chrome's intent to ship on-device Web Speech (Chrome 138, desktop): https://groups.google.com/a/chromium.org/g/blink-dev/c/VNOok2dbmHM
- MDN, `SpeechRecognition.processLocally`: https://developer.mozilla.org/docs/Web/API/SpeechRecognition/processLocally
- Electron PR 52955, the on-device stub: https://releases.electronjs.org/pr/52955
- vosk-browser: https://github.com/ccoreilly/vosk-browser
- @capacitor-community/speech-recognition: https://github.com/capacitor-community/speech-recognition
