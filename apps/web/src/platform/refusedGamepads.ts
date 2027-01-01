// Another site's page round the game may keep controllers from it (docs/PLATFORMS.md, Inside other sites' pages). To ask for them is then an error,
// each time and for everyone: Babylon asks as it makes a scene, and nothing was drawn. So such a page has no controllers.
// The first import of main.ts.
try {
  navigator.getGamepads?.();
} catch {
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [] });
}

export {};
