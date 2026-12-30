/** How far outside its frame a finger still takes a touch stick, px: less on a narrow screen, where the two are close. */
export const stickReach = () => Math.min(32, innerWidth * 0.06);
