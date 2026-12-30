// How the pilot sees the flat Ground view's radio, for what draws it (radioScreen.ts) and for what the page
// lays over its screen (ui/osd/OsdRadioScreen.vue): the two agree to the pixel. No Babylon here.

/** The radio's screen, height over width: the model's. */
export const RADIO_SHAPE = 5 / 9;
/** The eye's distance from the middle of the screen, in screen widths. Near, so that the lean shows. */
export const RADIO_EYE = 3;
/** How far the radio leans back, its top away from the pilot, degrees. */
export const RADIO_LEAN = 23;
/** The same view in CSS, for an element that fills the screen's box; --w: the box's width. */
export const RADIO_TILT = `perspective(calc(var(--w) * ${RADIO_EYE})) rotateX(${RADIO_LEAN}deg)`;

/** Where the radio is on the page: the middle of its screen and the screen's width, before the lean, px of the window. */
export interface RadioAt { x: number; y: number; width: number }
