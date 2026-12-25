/**
 * A material plugin's code (getCustomCode, fragment) for haze by the distance the pixel is already known
 * to be at. Babylon has each corner hand its pixels the same distance once more, which costs phones
 * more than it looks: a tenth of a frame over Boston on a BV4900 Pro.
 */
export const HAZE_FROM_EYE = { '!float fogDistance=length\\(vFogDistance\\);': 'float fogDistance=distance(vEyePosition.xyz,vPositionW);' };
