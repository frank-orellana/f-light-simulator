export const en = {
  title: 'f-light apps',
  about: 'The Android apps built on this computer. Tap one to download it, then open it to install: your settings and flights stay.',
  build: (n: number) => `Build ${n}`,
  size: (mb: string) => `${mb} MB`,
  none: 'Not built yet.',
  download: 'Download',
  main: (n: number) => `The newest code is build ${n}.`,
  mainUnknown: 'The newest code could not be checked: is this computer online?',
  make: (app: string) => `Build the newest ${app}`,
  makeNote: 'Takes a few minutes. Only for devices paired with the developer dashboard: another one is sent there first.',
  making: (app: string, minutes: number) => `Building ${app}, for ${minutes} min so far. This page updates by itself.`,
  failed: (app: string) => `${app} could not be built. The dashboard shows why, in App updates.`,
};
export type Strings = typeof en;
