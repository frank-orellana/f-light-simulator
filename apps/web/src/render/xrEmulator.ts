// The VR test on a computer with no headset (dev only, ?xr=1; docs/TOOLS.md, "VR on the
// computer"): Meta's Immersive Web Emulation Runtime (iwer) stands in for a Quest 3, so the
// game's own WebXR code runs and draws in the window as in the headset.
// While in VR the mouse is the head and the right remote:
// - drag: look around;
// - the right remote points where the cursor is, a click pulls its trigger (choose);
// - the right button held: its grip (carry a board).
// The keyboard flies as always. A strip along the bottom of the window says so.
import { t } from '../i18n';

/** Head turn per pixel dragged, radians. */
const LOOK_RATE = 0.004;
/** A press that moves less than this, px, is a click (the trigger), not a look. */
const CLICK_SLOP = 4;
/** How long a click holds the trigger, ms: a few frames, so the game sees it. */
const CLICK_HOLD = 120;
/** How far ahead the right remote's ray meets the cursor, m: where the menu is (xrPanels.ts). */
const AIM_DISTANCE = 0.8;
/** Where the remotes are held, from the eyes in the head's frame (x right, y up, z back), m. */
const HELD: Record<'left' | 'right', [number, number, number]> = {
  left: [-0.14, -0.22, -0.3], right: [0.14, -0.22, -0.3],
};

type V3 = [number, number, number];
type Q = [number, number, number, number];

const rotate = ([x, y, z, w]: Q, [vx, vy, vz]: V3): V3 => {
  // v + 2w(q×v) + 2q×(q×v)
  const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  return [vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx)];
};
const norm = ([x, y, z]: V3): V3 => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};
const cross = ([ax, ay, az]: V3, [bx, by, bz]: V3): V3 => [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];

/** The head turned yaw (left +) then pitched (up +): WebXR looks down -z. */
const headTurn = (yaw: number, pitch: number): Q => {
  const cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2), cp = Math.cos(pitch / 2), sp = Math.sin(pitch / 2);
  return [cy * sp, sy * cp, -sy * sp, cy * cp];
};

/** The turn whose -z points along forward, kept upright. */
function facing(forward: V3): Q {
  const z = norm([-forward[0], -forward[1], -forward[2]]);
  const x = norm(cross([0, 1, 0], z));
  const y = cross(z, x);
  // Rotation matrix columns x, y, z to a quaternion.
  const [m00, m10, m20] = x, [m01, m11, m21] = y, [m02, m12, m22] = z;
  const trace = m00 + m11 + m22;
  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1);
    return [(m21 - m12) * s, (m02 - m20) * s, (m10 - m01) * s, 0.25 / s];
  }
  if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    return [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  }
  if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    return [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s];
  }
  const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
  return [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
}

/**
 * Puts an emulated Quest 3 in the page when the browser has no immersive VR of its own (a
 * headset, or a computer with one attached, keeps it). Resolves once installed or not needed.
 */
export async function installXrEmulator(): Promise<void> {
  try {
    if (navigator.xr && await navigator.xr.isSessionSupported('immersive-vr')) return;
  } catch { /* none: emulate */ }
  const { XRDevice, metaQuest3 } = await import('iwer');
  const device = new XRDevice(metaQuest3, { stereoEnabled: false, visibilityMask: null });
  device.installRuntime({ forceInstall: true });

  let yaw = 0, pitch = 0;
  let cursor = { x: 0.5, y: 0.5 }; // in the window, 0..1
  const box = device.canvasContainer;

  /** The head, and the remotes where they are held; the right one aims at the cursor. */
  const pose = () => {
    const q = headTurn(yaw, pitch);
    device.quaternion.set(...q);
    const head: V3 = [device.position.x, device.position.y, device.position.z];
    const at = (hand: 'left' | 'right'): V3 => {
      const o = rotate(q, HELD[hand]);
      return [head[0] + o[0], head[1] + o[1], head[2] + o[2]];
    };
    const left = at('left'), right = at('right');
    const half = Math.tan(device.fovy / 2);
    const aspect = box.clientWidth / Math.max(1, box.clientHeight);
    // Under the cursor, on the plane AIM_DISTANCE ahead of the eyes.
    const d = AIM_DISTANCE;
    const look = rotate(q, [(cursor.x * 2 - 1) * half * aspect * d, (1 - cursor.y * 2) * half * d, -d]);
    const target: V3 = [head[0] + look[0], head[1] + look[1], head[2] + look[2]];
    const { left: l, right: r } = device.controllers;
    l?.position.set(...left);
    l?.quaternion.set(...facing(rotate(q, [0, 0, -1])));
    r?.position.set(...right);
    r?.quaternion.set(...facing([target[0] - right[0], target[1] - right[1], target[2] - right[2]]));
  };

  // What the mouse and keys do here: the emulated remotes have no buttons of their own.
  const legend = document.createElement('div');
  legend.textContent = t.vrEmulator.legend;
  Object.assign(legend.style, {
    position: 'absolute', left: '50%', bottom: '10px', transform: 'translateX(-50%)', zIndex: '1000',
    padding: '6px 12px', borderRadius: '8px', background: 'rgba(13, 20, 28, 0.85)', color: '#f4f6f8',
    font: '600 14px Barlow, system-ui, sans-serif', pointerEvents: 'none', whiteSpace: 'nowrap',
  });
  box.appendChild(legend);

  let press: { x: number; y: number; looking: boolean } | null = null;
  box.addEventListener('contextmenu', (e) => e.preventDefault());
  box.addEventListener('pointerdown', (e) => {
    if (e.button === 2) device.controllers.right?.updateButtonValue('squeeze', 1);
    if (e.button !== 0) return;
    press = { x: e.clientX, y: e.clientY, looking: false };
    box.setPointerCapture(e.pointerId);
  });
  box.addEventListener('pointermove', (e) => {
    cursor = { x: e.clientX / Math.max(1, box.clientWidth), y: e.clientY / Math.max(1, box.clientHeight) };
    if (press && (press.looking || Math.hypot(e.clientX - press.x, e.clientY - press.y) > CLICK_SLOP)) {
      press.looking = true;
      yaw += e.movementX * LOOK_RATE;
      pitch = Math.max(-1.4, Math.min(1.4, pitch + e.movementY * LOOK_RATE));
    }
    pose();
  });
  box.addEventListener('pointerup', (e) => {
    if (e.button === 2) device.controllers.right?.updateButtonValue('squeeze', 0);
    if (e.button !== 0 || !press) return;
    if (!press.looking) {
      const right = device.controllers.right;
      right?.updateButtonValue('trigger', 1);
      setTimeout(() => right?.updateButtonValue('trigger', 0), CLICK_HOLD);
    }
    press = null;
  });
  pose();
}
