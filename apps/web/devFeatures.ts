// The developer features of a preview build: its options (preview.ts) and what they are built in as
// (vite.config.ts; read in src/platform/devFeatures.ts). They go from one to the other in
// F_LIGHT_DEV_FEATURES, so any build in preview mode can have them (the desktop prototype's too).
export const DEV_FEATURES = { drafts: 'DEV_DRAFTS', 'flight-log': 'DEV_FLIGHT_LOG', 'frame-rate': 'DEV_FRAME_RATE', vr: 'DEV_VR' } as const;

const known = (name: string) => {
  if (!Object.hasOwn(DEV_FEATURES, name)) throw new Error(`Unknown developer feature "${name}": use ${Object.keys(DEV_FEATURES).join(', ')}, or dev for all`);
  return name;
};

/** What the options ask for: --dev is all of them, --drafts and so on one each. */
export function devFeaturesOf(args: readonly string[]): string[] {
  const names = args.filter((a) => a !== '--').map((a) => {
    if (!a.startsWith('--')) throw new Error(`Unknown option "${a}"`);
    return a.slice(2);
  });
  return names.includes('dev') ? Object.keys(DEV_FEATURES) : [...new Set(names.map(known))];
}

/** Vite's define entries for a list of names, comma-separated. */
export function devFeatureDefines(list: string | undefined): Record<string, string> {
  const on = (list ?? '').split(',').filter(Boolean).map(known);
  return Object.fromEntries(Object.entries(DEV_FEATURES).map(([name, key]) => [`import.meta.env.${key}`, String(on.includes(name))]));
}
