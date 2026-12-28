// The lesson each storyboard (storyboards.ts) plays, by its name. A run's board records it, and
// `pnpm lessons --open` matches a picture to a lesson's step by this and the step's id.
export const BOARD_LESSON: Record<string, string> = {
  'how-to-fly': 'rc-plane-controller',
  'how-to-fly-vr': 'rc-plane-controller',
  'how-to-fly-real-plane': 'real-plane-controller',
  'how-to-fly-real-plane-vr': 'real-plane-controller',
  'how-to-fly-rc-heli': 'rc-heli-controller',
  'how-to-fly-rc-heli-vr': 'rc-heli-controller',
  'how-to-fly-real-heli': 'real-heli-controller',
  'how-to-fly-real-heli-vr': 'real-heli-controller',
  'how-to-fly-drone': 'fpv-drone-controller',
  'how-to-fly-drone-vr': 'fpv-drone-controller',
  'rc-taxi': 'rc-plane-controls',
  'rc-takeoff': 'rc-plane-takeoff',
  'rc-turns': 'rc-plane-turns',
  'rc-landing': 'rc-plane-landing',
};
