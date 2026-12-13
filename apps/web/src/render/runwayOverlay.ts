// Procedural runway overlay meshes driven by Structure.runway metadata (from place.json / FAA NASR).
// Renders crisp pavement grain, tire rubber marks, edge lines, threshold piano keys, displaced
// threshold bars/arrows, aiming points, centreline dashes and runway numbers as a single draw call
// per runway on top of the flattened terrain / aerial imagery.
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { Scene } from '@babylonjs/core/scene';
import type { Structure } from '@f-light/core/map';

const TEX_W = 512;
const TEX_H = 2048;

/** Number of FAA threshold piano-key stripes based on runway width (m). */
function pianoKeyCount(widthM: number): number {
  if (widthM < 18) return 4;
  if (widthM < 23) return 6;
  if (widthM < 30) return 8;
  if (widthM < 45) return 12;
  return 16;
}

/** Paints a procedural runway texture onto a 2D canvas (u: across width, v: along length). */
function paintRunwayTexture(s: Structure, ctx: CanvasRenderingContext2D): void {
  const W = TEX_W, H = TEX_H;
  const len = Math.max(20, s.length);
  const wid = Math.max(6, s.width);
  const pxPerM_X = W / wid;
  const pxPerM_Y = H / len;
  const isGrass = s.surface === 'grass';
  const isConcrete = s.surface === 'concrete';

  ctx.clearRect(0, 0, W, H);

  if (!isGrass) {
    // Base pavement fill
    ctx.fillStyle = isConcrete ? '#9a9d99' : '#35383c';
    ctx.fillRect(0, 0, W, H);

    // Subtle longitudinal aggregate / paving strips for close-up surface richness
    for (let i = 0; i < 64; i++) {
      const x = (i / 64) * W;
      const shade = isConcrete
        ? (i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.035)')
        : (i % 2 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.04)');
      ctx.fillStyle = shade;
      ctx.fillRect(x, 0, W / 64, H);
    }

    // Concrete transverse expansion joints
    if (isConcrete) {
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      const jointStep = Math.max(6, Math.round(7.5 * pxPerM_Y));
      for (let y = 0; y < H; y += jointStep) ctx.fillRect(0, y, W, 1);
    }

    // Subtle feathered shoulder edge blend
    const edgeGradL = ctx.createLinearGradient(0, 0, Math.max(6, 0.8 * pxPerM_X), 0);
    edgeGradL.addColorStop(0, 'rgba(0,0,0,0.28)');
    edgeGradL.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = edgeGradL;
    ctx.fillRect(0, 0, Math.max(6, 0.8 * pxPerM_X), H);
    const edgeGradR = ctx.createLinearGradient(W, 0, W - Math.max(6, 0.8 * pxPerM_X), 0);
    edgeGradR.addColorStop(0, 'rgba(0,0,0,0.28)');
    edgeGradR.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = edgeGradR;
    ctx.fillRect(W - Math.max(6, 0.8 * pxPerM_X), 0, Math.max(6, 0.8 * pxPerM_X), H);
  }

  const paintWhite = isGrass ? 'rgba(245,245,240,0.85)' : 'rgba(240,242,245,0.92)';
  const paintMuted = 'rgba(240,242,245,0.72)';

  const ends = s.runway?.ends ?? [
    { id: '', displacedThreshold_m: 0 },
    { id: '', displacedThreshold_m: 0 },
  ];
  const dt0 = Math.max(0, Math.min(len * 0.35, ends[0].displacedThreshold_m || 0));
  const dt1 = Math.max(0, Math.min(len * 0.35, ends[1].displacedThreshold_m || 0));

  if (isGrass) {
    // Grass/turf strip: crisp white corner L-markers and edge ticks
    ctx.fillStyle = paintWhite;
    const edgeW = Math.max(4, 0.45 * pxPerM_X);
    const markLen = Math.max(8, 6 * pxPerM_Y);
    const step = Math.max(40, 60 * pxPerM_Y);
    for (let y = 0; y < H; y += step) {
      ctx.fillRect(edgeW, y, edgeW * 1.4, markLen);
      ctx.fillRect(W - edgeW * 2.4, y, edgeW * 1.4, markLen);
    }
    ctx.fillRect(edgeW, 2, W - edgeW * 2, Math.max(4, 1.5 * pxPerM_Y));
    ctx.fillRect(edgeW, H - Math.max(4, 1.5 * pxPerM_Y) - 2, W - edgeW * 2, Math.max(4, 1.5 * pxPerM_Y));
    return;
  }

  // Touchdown rubber skid marks (subtle dark streaks past each threshold)
  const paintSkids = (threshY: number, dir: 1 | -1) => {
    const startY = threshY + dir * Math.min(180, len * 0.18) * pxPerM_Y;
    const endY = threshY + dir * Math.min(340, len * 0.32) * pxPerM_Y;
    const y0 = Math.min(startY, endY), y1 = Math.max(startY, endY);
    if (y1 - y0 < 8) return;
    const grad = ctx.createLinearGradient(0, y0, 0, y1);
    grad.addColorStop(0, 'rgba(15,16,18,0)');
    grad.addColorStop(0.35, 'rgba(15,16,18,0.28)');
    grad.addColorStop(0.7, 'rgba(15,16,18,0.18)');
    grad.addColorStop(1, 'rgba(15,16,18,0)');
    ctx.fillStyle = grad;
    const trackOffset = W * 0.085;
    const trackW = W * 0.14;
    ctx.fillRect(W / 2 - trackOffset - trackW / 2, y0, trackW, y1 - y0);
    ctx.fillRect(W / 2 + trackOffset - trackW / 2, y0, trackW, y1 - y0);
  };
  // Note: Plane UV v=0 is -z (ends[0]), v=1 is +z (ends[1]); canvas y=0 is top (v=1, ends[1]),
  // canvas y=H is bottom (v=0, ends[0]).
  const yThresh0 = H - dt0 * pxPerM_Y; // ends[0] (-z) is at bottom of canvas
  const yThresh1 = dt1 * pxPerM_Y;     // ends[1] (+z) is at top of canvas
  if (len >= 400) {
    paintSkids(yThresh0, -1);
    paintSkids(yThresh1, 1);
  }

  // Side edge lines
  ctx.fillStyle = paintMuted;
  const edgeMargin = Math.max(6, 0.9 * pxPerM_X);
  const edgeW = Math.max(3, 0.45 * pxPerM_X);
  ctx.fillRect(edgeMargin, 0, edgeW, H);
  ctx.fillRect(W - edgeMargin - edgeW, 0, edgeW, H);

  // Displaced threshold bars & lead-in arrows
  const paintDisplaced = (dtM: number, isBottom: boolean) => {
    if (dtM <= 2) return;
    const barH = Math.max(4, 3.0 * pxPerM_Y);
    const barY = isBottom ? H - dtM * pxPerM_Y - barH : dtM * pxPerM_Y;
    ctx.fillStyle = paintWhite;
    ctx.fillRect(edgeMargin, barY, W - edgeMargin * 2, barH);

    // Lead-in arrows along centreline inside the displaced area
    const arrowSpacing = Math.max(24, 30 * pxPerM_Y);
    const arrowLen = Math.max(10, 12 * pxPerM_Y);
    const arrowHalfW = Math.max(5, 1.4 * pxPerM_X);
    const dir = isBottom ? -1 : 1; // points toward the threshold
    const startY = isBottom ? H - 10 * pxPerM_Y : 10 * pxPerM_Y;
    const endY = isBottom ? barY + barH + 8 * pxPerM_Y : barY - 8 * pxPerM_Y;
    ctx.strokeStyle = paintWhite;
    ctx.lineWidth = Math.max(3, 0.45 * pxPerM_X);
    for (let y = startY; isBottom ? y > endY : y < endY; y += dir * arrowSpacing) {
      const tipY = y + dir * arrowLen;
      ctx.beginPath();
      ctx.moveTo(W / 2, y);
      ctx.lineTo(W / 2, tipY);
      ctx.moveTo(W / 2 - arrowHalfW, tipY - dir * arrowLen * 0.4);
      ctx.lineTo(W / 2, tipY);
      ctx.lineTo(W / 2 + arrowHalfW, tipY - dir * arrowLen * 0.4);
      ctx.stroke();
    }
  };
  paintDisplaced(dt0, true);
  paintDisplaced(dt1, false);

  // Threshold piano keys, aiming points, and runway designation numbers
  const paintEndMarkings = (endId: string, dtM: number, isBottom: boolean) => {
    const dir = isBottom ? -1 : 1; // inward along the runway
    const threshY = isBottom ? H - dtM * pxPerM_Y : dtM * pxPerM_Y;

    // Piano keys
    const nKeys = pianoKeyCount(wid);
    const halfKeys = nKeys / 2;
    const keyLen = Math.max(12, Math.min(45, len * 0.055) * pxPerM_Y);
    const keyStart = threshY + dir * (6 * pxPerM_Y);
    const keyY = isBottom ? keyStart - keyLen : keyStart;
    const usableHalf = W / 2 - edgeMargin - edgeW - Math.max(8, 1.2 * pxPerM_X);
    const centerGap = Math.max(10, 1.8 * pxPerM_X);
    const pitch = (usableHalf - centerGap) / halfKeys;
    const keyW = Math.max(3, pitch * 0.56);

    ctx.fillStyle = paintWhite;
    for (let i = 0; i < halfKeys; i++) {
      const offset = centerGap + i * pitch + (pitch - keyW) / 2;
      ctx.fillRect(W / 2 - offset - keyW, keyY, keyW, keyLen);
      ctx.fillRect(W / 2 + offset, keyY, keyW, keyLen);
    }

    // Runway designation number (oriented for an aircraft approaching this end)
    if (endId) {
      const numDist = (Math.min(45, len * 0.055) + 22) * pxPerM_Y;
      const numY = threshY + dir * numDist;
      const fontPx = Math.max(28, Math.min(110, Math.round(wid * 0.34 * pxPerM_X)));
      ctx.save();
      ctx.translate(W / 2, numY);
      if (!isBottom) ctx.rotate(Math.PI);
      // Stretch vertically so numbers match FAA elongated runway stencil proportions
      const stretchY = Math.max(0.45, Math.min(2.2, (pxPerM_Y / pxPerM_X) * 1.65));
      ctx.scale(1, stretchY);
      ctx.fillStyle = paintWhite;
      ctx.font = `700 ${fontPx}px "Barlow Condensed", "Arial Narrow", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(endId, 0, 0);
      ctx.restore();
    }

    // Aiming point bars (two bold white rectangles at ~300 m / 1000 ft past threshold, or 22% for shorter strips)
    if (len >= 550) {
      const aimDist = Math.min(300, (len - dt0 - dt1) * 0.24) * pxPerM_Y;
      const aimLen = Math.max(14, 45 * pxPerM_Y);
      const aimW = Math.max(12, Math.min(6, wid * 0.16) * pxPerM_X);
      const aimOffset = Math.max(24, wid * 0.22 * pxPerM_X);
      const aimCenterY = threshY + dir * aimDist;
      ctx.fillStyle = paintWhite;
      ctx.fillRect(W / 2 - aimOffset - aimW / 2, aimCenterY - aimLen / 2, aimW, aimLen);
      ctx.fillRect(W / 2 + aimOffset - aimW / 2, aimCenterY - aimLen / 2, aimW, aimLen);
    }
  };

  paintEndMarkings(ends[0].id, dt0, true);
  paintEndMarkings(ends[1].id, dt1, false);

  // Centreline dashes between the two runway number blocks
  const clearM = Math.min(45, len * 0.055) + 46;
  const dashStartY = (dt1 + clearM) * pxPerM_Y;
  const dashEndY = H - (dt0 + clearM) * pxPerM_Y;
  const dashLen = Math.max(10, 36 * pxPerM_Y);
  const dashGap = Math.max(8, 24 * pxPerM_Y);
  const dashW = Math.max(4, Math.min(0.9, wid * 0.03) * pxPerM_X);
  ctx.fillStyle = paintWhite;
  for (let y = dashStartY; y + dashLen <= dashEndY; y += dashLen + dashGap) {
    ctx.fillRect(W / 2 - dashW / 2, y, dashW, dashLen);
  }
}

/**
 * Builds a single frozen procedural overlay mesh for a runway structure, sitting 6 mm above
 * its physical top surface so markings stay crisp over both aerial photos and plain ground.
 */
export function buildRunwayOverlay(scene: Scene, s: Structure, index: number): Mesh {
  const name = `runwayOverlay_${s.runway?.id ?? index}`;
  const tex = new DynamicTexture(`${name}_tex`, { width: TEX_W, height: TEX_H }, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  paintRunwayTexture(s, ctx);
  tex.hasAlpha = s.surface === 'grass';
  tex.anisotropicFilteringLevel = 8;
  tex.update(true);

  const mat = new StandardMaterial(`${name}_mat`, scene);
  mat.diffuseTexture = tex;
  mat.useAlphaFromDiffuseTexture = s.surface === 'grass';
  mat.specularColor = Color3.Black();
  // Both slope-scaled and constant depth bias keep the runway cleanly in front of the ground
  // at grazing angles and long distances; stagger by index so intersecting runways never fight.
  mat.zOffset = -2;
  mat.zOffsetUnits = -8 - index * 2;
  mat.freeze();

  const mesh = MeshBuilder.CreateGround(name, { width: s.width, height: s.length, subdivisions: 1 }, scene);
  mesh.position.set(s.x, s.top + 0.015 + index * 0.004, s.z);
  mesh.rotation.y = s.heading ?? 0;
  mesh.material = mat;
  mesh.isPickable = false;
  mesh.freezeWorldMatrix();
  return mesh;
}
