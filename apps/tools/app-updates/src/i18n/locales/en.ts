export const en = {
  title: 'Cadet Flight apps',
  about: 'The apps built on this computer. dev is the code of now and needs this computer; test has the maps of the Test store.',
  systems: { android: 'Android', windows: 'Windows' },
  how: {
    android: 'Tap one to download it, then open it to install: your settings and flights stay.',
    windows: 'The installer adds it to the Start menu; the portable file runs as it is. Both keep your settings and flights. If Windows says it protected your PC: More info, Run anyway.',
  },
  app: (name: string, system: string) => `${name} for ${system}`,
  build: (n: number) => `Build ${n}`,
  size: (mb: string) => `${mb} MB`,
  none: 'Not built yet.',
  download: 'Download', setup: 'Installer', portable: 'Portable',
  main: (n: number) => `The newest code is build ${n}.`,
  mainUnknown: 'The newest code could not be checked: is this computer online?',
  make: (app: string) => `Build the newest ${app}`,
  makeNote: 'Takes a few minutes. Only for devices paired with the developer dashboard: another one is sent there first.',
  making: (app: string, minutes: number) => `Building ${app}, for ${minutes} min so far. This page updates by itself.`,
  failed: (app: string) => `${app} could not be built. The dashboard shows why, in App updates.`,
};
export type Strings = typeof en;
