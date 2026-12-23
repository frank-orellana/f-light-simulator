// Dev-only 3D POI Preview markers for the aircraft start (orange + heading arrow) and RC pilot
// (green), matching the 2D geodata map markers. Scales smoothly with camera distance so pins stay
// readable both up close on the runway and zoomed out to several kilometres.
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { heightAt, type FieldMap } from '@f-light/core/map';
import { inFront } from './field';

interface Pin {
  root: TransformNode;
  scaled: TransformNode;
  anchor: Vector3;
}

function unlit(scene: Scene, name: string, hex: string, front = false): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.disableLighting = true;
  mat.emissiveColor = Color3.FromHexString(hex);
  mat.diffuseColor = Color3.Black();
  mat.specularColor = Color3.Black();
  if (front) inFront(mat);
  mat.freeze(); // never changed
  return mat;
}

function makeLabel(scene: Scene, name: string, text: string, accentHex: string): { mesh: Mesh; mat: StandardMaterial; tex: DynamicTexture } {
  const w = 512, h = 96;
  const tex = new DynamicTexture(`${name}Tex`, { width: w, height: h }, scene, true);
  tex.hasAlpha = true;
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, w, h);

  // Rounded dark pill with colored border
  const pad = 8, r = 22;
  ctx.beginPath();
  ctx.roundRect(pad, pad, w - pad * 2, h - pad * 2, r);
  ctx.fillStyle = 'rgba(13, 20, 28, 0.9)';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = accentHex;
  ctx.stroke();

  // Accent dot
  ctx.beginPath();
  ctx.arc(46, h / 2, 13, 0, Math.PI * 2);
  ctx.fillStyle = accentHex;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();

  // Label text
  ctx.fillStyle = '#eef3f7';
  ctx.font = 'bold 34px system-ui, -apple-system, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(text, 74, h / 2 + 1);
  tex.update();

  const mat = new StandardMaterial(`${name}Mat`, scene);
  mat.disableLighting = true;
  mat.diffuseTexture = tex;
  mat.emissiveTexture = tex;
  mat.useAlphaFromDiffuseTexture = true;
  mat.backFaceCulling = false;
  mat.freeze(); // never changed: the label is drawn once

  const mesh = MeshBuilder.CreatePlane(name, { width: 12.8, height: 2.4 }, scene);
  mesh.material = mat;
  mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
  mesh.isPickable = false;
  mesh.receiveShadows = false;
  return { mesh, mat, tex };
}

export function createPreviewMarkers(scene: Scene) {
  let root: TransformNode | undefined;
  let pins: Pin[] = [];
  let disposables: { dispose(): void }[] = [];
  let visible = false;

  function clear() {
    for (const d of disposables) d.dispose();
    disposables = [];
    pins = [];
    root?.dispose();
    root = undefined;
  }

  function addPin(
    name: string,
    anchor: Vector3,
    hex: string,
    label: string,
    heading?: number,
  ) {
    const pinRoot = new TransformNode(`previewPin_${name}`, scene);
    pinRoot.parent = root!;
    pinRoot.position.copyFrom(anchor);

    const scaled = new TransformNode(`previewPinScale_${name}`, scene);
    scaled.parent = pinRoot;

    const accentMat = unlit(scene, `pm_${name}_accent`, hex);
    const ringOuterMat = unlit(scene, `pm_${name}_ringOuter`, '#ffffff', true);
    const ringInnerMat = unlit(scene, `pm_${name}_ringInner`, hex, true);
    disposables.push(accentMat, ringOuterMat, ringInnerMat);

    // Ground circle (white border + colored fill, matching 2D Leaflet circleMarker)
    const outer = MeshBuilder.CreateDisc(`pm_${name}_outer`, { radius: 2.4, tessellation: 24 }, scene);
    outer.rotation.x = Math.PI / 2;
    outer.position.y = 0.08;
    outer.material = ringOuterMat;
    outer.parent = scaled;

    const inner = MeshBuilder.CreateDisc(`pm_${name}_inner`, { radius: 1.75, tessellation: 24 }, scene);
    inner.rotation.x = Math.PI / 2;
    inner.position.y = 0.12;
    inner.material = ringInnerMat;
    inner.parent = scaled;

    // Vertical stem + head sphere
    const stem = MeshBuilder.CreateCylinder(`pm_${name}_stem`, { height: 7.5, diameter: 0.32, tessellation: 10 }, scene);
    stem.position.y = 3.75;
    stem.material = ringOuterMat;
    stem.parent = scaled;

    const head = MeshBuilder.CreateSphere(`pm_${name}_head`, { diameter: 2.2, segments: 12 }, scene);
    head.position.y = 8.0;
    head.material = accentMat;
    head.parent = scaled;

    const meshes: Mesh[] = [outer, inner, stem, head];

    // Optional heading arrow along startHeading (0 = +Z north, clockwise toward +X east)
    if (heading !== undefined) {
      const arrow = new TransformNode(`pm_${name}_arrow`, scene);
      arrow.parent = scaled;
      arrow.rotation.y = heading;

      const shaft = MeshBuilder.CreateCylinder(`pm_${name}_shaft`, { height: 4.6, diameter: 0.48, tessellation: 10 }, scene);
      shaft.rotation.x = Math.PI / 2;
      shaft.position.set(0, 0.35, 3.8);
      shaft.material = accentMat;
      shaft.parent = arrow;

      const tip = MeshBuilder.CreateCylinder(`pm_${name}_tip`, { height: 2.2, diameterTop: 0, diameterBottom: 1.6, tessellation: 12 }, scene);
      tip.rotation.x = Math.PI / 2;
      tip.position.set(0, 0.35, 7.1);
      tip.material = accentMat;
      tip.parent = arrow;

      meshes.push(shaft, tip);
      disposables.push(arrow);
    }

    const lbl = makeLabel(scene, `pm_${name}_label`, label, hex);
    lbl.mesh.position.y = 11.4;
    lbl.mesh.parent = scaled;
    meshes.push(lbl.mesh);
    disposables.push(lbl.mat, lbl.tex, scaled, pinRoot);

    for (const m of meshes) {
      m.isPickable = false;
      m.receiveShadows = false;
      disposables.push(m);
    }

    pins.push({ root: pinRoot, scaled, anchor: anchor.clone() });
  }

  return {
    setMap(map: FieldMap) {
      clear();
      root = new TransformNode('previewMarkers', scene);
      const [sx, , sz] = map.start;
      const startY = heightAt(map, sx, sz);
      const hdgDeg = ((Math.round((map.startHeading * 180) / Math.PI) % 360) + 360) % 360;
      addPin('start', new Vector3(sx, startY, sz), '#ff8a3d', `Aircraft start (${String(hdgDeg).padStart(3, '0')}°)`, map.startHeading);

      const [px, , pz] = map.pilot;
      const pilotY = heightAt(map, px, pz);
      addPin('pilot', new Vector3(px, pilotY, pz), '#1a7f37', 'RC pilot');

      root.setEnabled(visible);
    },
    setVisible(on: boolean) {
      visible = on;
      root?.setEnabled(on);
    },
    update(eye: Vector3) {
      if (!visible || !pins.length) return;
      for (const pin of pins) {
        const dist = Vector3.Distance(eye, pin.anchor);
        const s = Math.max(0.45, Math.min(20, dist / 160));
        pin.scaled.scaling.set(s, s, s);
      }
    },
    dispose() {
      clear();
    },
  };
}
