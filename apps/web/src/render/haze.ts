/**
 * A material plugin's code (getCustomCode, fragment) for the scene's haze (linear: scene.ts) by the distance
 * the pixel is already known to be at. Babylon has each corner hand its pixels the same distance once more, and
 * each pixel find out which kind of haze it is: together a tenth of a frame over Boston on a BV4900 Pro.
 */
export const HAZE_FROM_EYE = {
  '!float fog=CalcFogFactor\\(\\);': 'float fog=clamp((vFogInfos.z-distance(vEyePosition.xyz,vPositionW))/(vFogInfos.z-vFogInfos.y),0.0,1.0);',
};
