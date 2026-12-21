// The RC pilot's transmitter in VR's Ground view (docs/todo/platforms.md, "The radio in VR"):
// what the flat screen's radio shows (ui/osd/OsdRadioScreen.vue) without its video, which
// would draw the scene a second time: the body with its two gimbals following the controls
// being flown, and the telemetry large on the screen where the picture would be. A board of
// xrPanels.ts, held low in front of the pilot.

/** One frame of the radio: each gimbal's stick (x right, y up, -1..1), and the screen's lines. */
export interface VrRadio {
  gimbals: readonly [{ x: number; y: number }, { x: number; y: number }];
  lines: readonly string[];
}

const BODY = '#2c3037', EDGE = '#4a505a', SCREEN = '#0b1a2a', TEXT = '#e8f1ff', STICK = '#c9ced6';

export function drawRadio(ctx: CanvasRenderingContext2D, w: number, h: number, r: VrRadio) {
  ctx.clearRect(0, 0, w, h);
  // The screen, on its mount above the body.
  const sw = w * 0.8, sh = h * 0.42, sx = (w - sw) / 2, sy = 8;
  ctx.fillStyle = '#111';
  ctx.fillRect(w / 2 - w * 0.04, sy + sh, w * 0.08, h * 0.06);
  ctx.fillStyle = SCREEN;
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.roundRect(sx, sy, sw, sh, 12);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = TEXT;
  ctx.textBaseline = 'middle';
  // Two readings a row, as large as the screen allows.
  const rows: string[][] = [];
  for (let i = 0; i < r.lines.length; i += 2) rows.push(r.lines.slice(i, i + 2) as string[]);
  const start = 40;
  rows.forEach((row, i) => {
    const text = row.join('   ');
    let size = start;
    ctx.font = `600 ${size}px ui-monospace, monospace`;
    while (size > 16 && ctx.measureText(text).width > sw - 28) ctx.font = `600 ${--size}px ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.fillText(text, w / 2, sy + sh * (i + 0.5) / rows.length);
  });
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  // The body: a wide trapezoid, the two gimbals in it.
  const by = sy + sh + h * 0.06, bh = h - by - 6;
  ctx.fillStyle = BODY;
  ctx.strokeStyle = EDGE;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(w * 0.14, by);
  ctx.lineTo(w * 0.86, by);
  ctx.lineTo(w * 0.98, by + bh);
  ctx.lineTo(w * 0.02, by + bh);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  const gr = Math.min(bh * 0.36, w * 0.12);
  r.gimbals.forEach((g, i) => {
    const cx = w * (i ? 0.74 : 0.26), cy = by + bh * 0.52;
    ctx.fillStyle = '#16191e';
    ctx.beginPath();
    ctx.arc(cx, cy, gr, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = EDGE;
    ctx.stroke();
    ctx.fillStyle = STICK;
    ctx.beginPath();
    ctx.arc(cx + g.x * gr * 0.7, cy - g.y * gr * 0.7, gr * 0.3, 0, Math.PI * 2);
    ctx.fill();
  });
  // The two switches above the gimbals, as on the flat radio.
  ctx.fillStyle = '#8a9099';
  for (const x of [0.12, 0.88]) {
    ctx.beginPath();
    ctx.roundRect(w * x - 6, by + 8, 12, bh * 0.3, 5);
    ctx.fill();
  }
}
