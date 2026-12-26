# History: docs/TOOLS.md

Moved out of docs/TOOLS.md on 2026-12-26. Not default reading.

From "Android debug build" (the USB smoke test): Timings include adb and test setup.

### Android device results, 2026-12-17

Debug APK 0.2.0, 46,004,521 bytes. Elapsed seconds below are one repeat run
from process stop through menu detection and flight canvas visibility. The test
also waited five seconds before checking WebGL. First launches can take longer.

| Device | Android / WebView | Menu | Flight | Result |
|---|---|---:|---:|---|
| Samsung SM-G998U1 | 15 / 159 | 1.71 s | 4.57 s | WebGL 2, both sticks, audio suspension, resume and Back passed |
| kPad | 11 / 157 | 2.22 s | 6.94 s | WebGL 2, both sticks, audio suspension, resume and Back passed |

