// The OSD in an RC aircraft's video, drawn like Betaflight's default one: craft name, artificial horizon, sidebars,
// crosshair, battery, current draw and mAh drawn, flight mode, timer and warnings in white with a black outline, no background.
// Drawn on a 2D canvas with no Vue or DOM beyond the context, so the same drawing can be shown
// as an OSD element (OsdDrone.vue) and, later, as a texture in front of the camera in WebXR.
import { HORIZON_MAX } from '@f-light/core/instruments';

export interface DroneOsdFrame {
  /** Degrees, as core droneHorizon gives them (nose up and right wing down positive). */
  pitch: number; roll: number;
  /** Battery volts; undefined for none. */
  volts?: number;
  /** Current draw, A, and what the flight has drawn from the pack, mAh; undefined for none. */
  amps?: number; drawn?: number;
  /** Betaflight's name of the flight mode (core BETAFLIGHT_MODES); undefined for none. */
  mode?: string;
  /** The craft name, shown at the top in capitals as Betaflight does; undefined for none. */
  name?: string;
  /** Above the ground, top left; speed: over it, or a helicopter's rotor's, top right. With their units; undefined for none. */
  height?: string; speed?: string;
  /** Home, for an aircraft with a GPS: how far, and how far to turn to it, rad (right positive). */
  home?: { distance: string; turn: number };
  /** The flight timer, "MM:SS". */
  time: string;
  /** A warning, drawn while blink is on. */
  warning?: string;
  blink: boolean;
}

/** Rows of characters the height holds: Betaflight's NTSC screen has 13. */
const ROWS = 13;
/** A small screen's at most: fewer, with thinner letters and lines, and no sidebars. */
export const SMALL_ROWS = 10;
/** Of a row: the black edge round everything, both sides together, and a line. */
const FULL = { weight: 700, edge: 0.22, line: 0.12 };
const THIN = { weight: 500, edge: 0.14, line: 0.075 };
const DEG = Math.PI / 180;

/** Draws one frame over the whole canvas; w and h: its size in the units the context draws in. */
export function drawDroneOsd(ctx: CanvasRenderingContext2D, w: number, h: number, f: DroneOsdFrame, rows = ROWS) {
  ctx.clearRect(0, 0, w, h);
  const row = h / rows;
  const style = rows === ROWS ? FULL : THIN;
  const pixel = 1 / ctx.getTransform().a; // thin lines still fill the screen's own pixels
  const outline = Math.max(style === THIN ? 2.4 * pixel : 2, row * style.edge), line = Math.max(style === THIN ? 1.3 * pixel : 0, row * style.line);
  ctx.font = `${style.weight} ${Math.round(row * 0.82)}px ui-monospace, Menlo, Consolas, monospace`;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const cx = w / 2, cy = h / 2;

  /** A white stroke with a black edge, as the OSD chip's characters have. */
  const stroke = (draw: () => void, width = line) => {
    ctx.beginPath();
    draw();
    ctx.strokeStyle = '#000';
    ctx.lineWidth = width + outline;
    ctx.stroke();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = width;
    ctx.stroke();
  };
  const text = (s: string, x: number, y: number, align: CanvasTextAlign) => {
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = outline;
    ctx.strokeText(s, x, y);
    ctx.fillStyle = '#fff';
    ctx.fillText(s, x, y);
  };

  // Artificial horizon: it turns against the roll and drops as the nose rises, 4 rows at the
  // pitch limit, drawn as dashes the way the chip's horizon characters look.
  const half = Math.min(w * 0.2, row * 5);
  const drop = f.pitch * (h * 4 / ROWS) / HORIZON_MAX.pitch;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-f.roll * DEG);
  ctx.setLineDash([row * 0.55, row * 0.3]);
  stroke(() => { ctx.moveTo(-half, drop); ctx.lineTo(half, drop); });
  ctx.restore();
  ctx.setLineDash([]);

  // Sidebars: fixed, three rows up and down, with a mark at the middle.
  const side = Math.min(w * 0.32, row * 8);
  for (const s of rows === ROWS ? [-1, 1] : []) {
    const x = cx + s * side;
    stroke(() => {
      ctx.moveTo(x, cy - row * 3); ctx.lineTo(x, cy + row * 3);
      for (let i = -3; i <= 3; i++) { ctx.moveTo(x, cy + i * row); ctx.lineTo(x - s * row * 0.25, cy + i * row); }
    }, row * 0.08);
    // Pointing in, towards the crosshair.
    stroke(() => { ctx.moveTo(x - s * row * 0.35, cy - row * 0.25); ctx.lineTo(x - s * row * 0.65, cy); ctx.lineTo(x - s * row * 0.35, cy + row * 0.25); });
  }

  // Crosshair: fixed in the middle.
  stroke(() => {
    ctx.moveTo(cx - row * 1.1, cy); ctx.lineTo(cx - row * 0.35, cy);
    ctx.moveTo(cx + row * 0.35, cy); ctx.lineTo(cx + row * 1.1, cy);
    ctx.moveTo(cx, cy - row * 0.35); ctx.lineTo(cx, cy - row * 0.7);
  });

  // Bottom row: battery left, flight mode in the middle, timer right.
  const bottom = h - row * 0.6;
  const margin = row * 0.4;
  if (f.volts !== undefined) text(`${f.volts.toFixed(1)}V`, margin, bottom, 'left');
  if (f.mode) text(f.mode, cx, bottom, 'center');
  text(f.time, w - margin, bottom, 'right');
  // The row above: current draw over the battery, mAh drawn over the timer.
  if (f.amps !== undefined) text(`${f.amps.toFixed(1)}A`, margin, bottom - row, 'left');
  if (f.drawn !== undefined) text(`${Math.round(f.drawn)}mAh`, w - margin, bottom - row, 'right');

  // Height and distance home top left, speed top right, and the arrow home over the flight mode, as on iNav's.
  if (f.height) text(f.height, margin, row * 0.6, 'left');
  if (f.speed) text(f.speed, w - margin, row * 0.6, 'right');
  if (f.home) {
    text(f.home.distance, margin + row * 0.9, row * 1.6, 'left');
    // A little house before it.
    const x = margin, y = row * 1.6, a = row * 0.3;
    stroke(() => { ctx.moveTo(x, y); ctx.lineTo(x + a, y - a); ctx.lineTo(x + 2 * a, y); ctx.moveTo(x + a * 0.4, y); ctx.lineTo(x + a * 0.4, y + a); ctx.lineTo(x + a * 1.6, y + a); ctx.lineTo(x + a * 1.6, y); }, line * 0.75);
    ctx.save();
    ctx.translate(cx, bottom - row * 1.15);
    ctx.rotate(f.home.turn);
    stroke(() => { ctx.moveTo(0, row * 0.4); ctx.lineTo(0, -row * 0.4); ctx.moveTo(-row * 0.28, -row * 0.1); ctx.lineTo(0, -row * 0.4); ctx.lineTo(row * 0.28, -row * 0.1); });
    ctx.restore();
  }

  // Craft name: top row, centred. Upright on a phone the flight data lies over the middle of that row: at the right, under the speed.
  const narrow = w < h * 1.3;
  if (f.name) text(f.name.toUpperCase(), narrow ? w - margin : cx, row * (narrow && f.speed ? 1.6 : 0.6), narrow ? 'right' : 'center');

  // Warnings: under the crosshair, blinking.
  if (f.warning && f.blink) text(f.warning, cx, cy + (rows === ROWS ? row * 4.2 : row * 1.3), 'center');
}
