import type { Page } from 'playwright';

/** Start from a fresh profile with English menus in any Playwright window. */
export async function flyFromWelcome(page: Page, onMenu?: () => Promise<void>) {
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
  await page.waitForTimeout(5000);

  if (await page.locator('.graphics-error').isVisible()) throw new Error('the 3D view could not be drawn (graphics error shown)');
  if (!(await page.locator('canvas').first().isVisible())) throw new Error('no canvas on the page'); // the game's; the radio's screen has one too
}
