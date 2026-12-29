// The RC pilot's radio in VR's Ground view: what it shows. The radio itself is a model
// (radioModel.ts), held low in front of the pilot (xrPanels.ts), its sticks following the controls
// being flown. Its screen has the telemetry large where the flat screen's radio
// (ui/osd/OsdRadioScreen.vue) has its video, which would draw the scene a second time.

/** One frame of the radio: each gimbal's stick (x right, y up, -1..1), and the screen's lines. */
export interface VrRadio {
  gimbals: readonly [{ x: number; y: number }, { x: number; y: number }];
  lines: readonly string[];
}

const SCREEN = '#0b1a2a', TEXT = '#e8f1ff';

/** The telemetry on a w by h screen: two readings a row, as large as fits. */
export function drawTelemetry(ctx: CanvasRenderingContext2D, w: number, h: number, lines: readonly string[]) {
  ctx.fillStyle = SCREEN;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = TEXT;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  const rows = Math.ceil(lines.length / 2);
  for (let i = 0; i < rows; i++) {
    const text = lines.slice(i * 2, i * 2 + 2).join('   ');
    let size = Math.min(96, Math.floor(h / rows * 0.8));
    ctx.font = `600 ${size}px ui-monospace, monospace`;
    while (size > 16 && ctx.measureText(text).width > w - 28) ctx.font = `600 ${--size}px ui-monospace, monospace`;
    ctx.fillText(text, w / 2, h * (i + 0.5) / rows);
  }
}
