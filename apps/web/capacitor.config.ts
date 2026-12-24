import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.flightsimulator.flight',
  appName: 'f-light simulator',
  webDir: 'dist',
  plugins: {
    SystemBars: {
      style: 'DARK', // light clock and icons over the game's dark menus, whatever the phone's theme
      initialViewportFitValueHint: 'cover', // as index.html, so nothing jumps at the start
    },
  },
};

export default config;
