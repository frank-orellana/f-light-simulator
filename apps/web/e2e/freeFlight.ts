import type { Frame, Page } from 'playwright';

/** The game in a window of its own, or in a frame of another page (framed.ts). */
type Game = Page | Frame;
const pageOf = (game: Game) => ('page' in game ? game.page() : game);

/** Start from a fresh profile with English menus in any Playwright window: over once the flight's loading screen has gone. */
export async function flyFromWelcome(page: Game, onMenu?: () => Promise<void>) {
  // A new player: the welcome screen, then the start menu on the flight modes.
  // It moves on by itself after ten seconds, on a slow computer even in the middle of the click.
  const go = page.locator('button.continue');
  const freeFlight = page.getByRole('button', { name: /Free flight/ });
  await go.or(freeFlight).first().waitFor();
  await Promise.race([go.click(), go.waitFor({ state: 'detached' })]);
  await onMenu?.();
  await freeFlight.click();
  const flyButton = page.getByRole('button', { name: 'Fly', exact: true });
  await flyButton.click();
  // The start menu closes once the map and aircraft are loaded and the flight starts.
  await flyButton.waitFor({ state: 'detached' });
  await page.locator('.race-loading').waitFor({ state: 'detached' });
}

const SHADES = 12; // a sky, ground and trees have far more; a picture with nothing in it has one
const MOVED = 5; // in the player's unit, metres or feet
const STEP_MS = 30_000; // a computer with no GPU draws a few pictures a second, each at most 0.1 s of flight

/** Fails unless the game's canvas is on screen with a picture in it, not one flat colour. */
export async function checkPicture(page: Game) {
  if (await page.locator('.graphics-error').isVisible()) throw new Error('the 3D view could not be drawn (graphics error shown)');
  const canvas = page.locator('canvas').first(); // the game's; the radio's screen has one too
  if (!(await canvas.isVisible())) throw new Error('no canvas on the page');
  // Read in the frame that drew it, after the game's own callback: the browser empties the canvas once it is shown.
  const shades = await canvas.evaluate((game: HTMLCanvasElement, { enough, ms }) => new Promise<number>((done) => {
    const small = Object.assign(document.createElement('canvas'), { width: 64, height: 40 });
    const pen = small.getContext('2d', { willReadFrequently: true })!, until = performance.now() + ms;
    let most = 0;
    const look = () => {
      pen.clearRect(0, 0, small.width, small.height);
      pen.drawImage(game, 0, 0, small.width, small.height);
      const { data } = pen.getImageData(0, 0, small.width, small.height), seen = new Set<number>();
      for (let i = 0; i < data.length; i += 4) seen.add((data[i] >> 4) << 8 | (data[i + 1] >> 4) << 4 | data[i + 2] >> 4);
      most = Math.max(most, seen.size);
      if (most >= enough || performance.now() > until) done(most);
      else requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  }), { enough: SHADES, ms: STEP_MS });
  if (shades < SHADES) throw new Error(`the 3D view is blank: ${shades} shade${shades === 1 ? '' : 's'} in the picture`);
}

/** Holds the throttle key, and fails unless the aircraft gets away from where it stood, as the flight data tells. */
export async function checkFlight(page: Game) {
  const distance = page.locator('.osd .flightData dt', { hasText: 'Distance' }).locator('xpath=following-sibling::dd[1]');
  const read = async () => parseFloat(await distance.innerText());
  const from = await read(), until = Date.now() + STEP_MS;
  const { keyboard } = pageOf(page);
  await keyboard.down('KeyW');
  try {
    let now = from;
    while (!(Math.abs(now - from) >= MOVED)) {
      if (Date.now() > until) throw new Error(`the aircraft does not move at full throttle: ${from} away at first, then ${now}`);
      await page.waitForTimeout(100);
      now = await read();
    }
  } finally { await keyboard.up('KeyW'); }
}
