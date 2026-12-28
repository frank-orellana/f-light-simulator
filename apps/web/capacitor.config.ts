import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.flightsimulator.flight',
  appName: 'f-light simulator',
  webDir: 'dist-android', // of its own: dist is the preview's, which may be in use
  backgroundColor: '#10192a', // before the page draws: the opening screen's, not white
  // Its log would hold every call to a plugin with what it carries, the session's token too, and a bug report keeps the log.
  loggingBehavior: 'none',
  // The dev app's page is http, as this computer's servers are: one of https may not ask them for anything.
  ...(process.env.F_LIGHT_APP_BUILD === 'dev' && { server: { androidScheme: 'http' } }),
  plugins: {
    SystemBars: {
      style: 'DARK', // light clock and icons over the game's dark menus, whatever the phone's theme
      initialViewportFitValueHint: 'cover', // as index.html, so nothing jumps at the start
    },
  },
};

export default config;
