// The code a flight loads only once it draws, loaded while the menu is up: Babylon's shaders, and the workers. From then on neither a bad
// line nor a newer version on the server, without this one's files, can keep a flight from starting. Nothing is built or made with it.
const SHADERS = [
  () => import('@babylonjs/core/Shaders/default.vertex'), () => import('@babylonjs/core/Shaders/default.fragment'),
  () => import('@babylonjs/core/Shaders/shadowMap.vertex'), () => import('@babylonjs/core/Shaders/shadowMap.fragment'),
  () => import('@babylonjs/core/Shaders/depthBoxBlur.fragment'), () => import('@babylonjs/core/Shaders/ShadersInclude/shadowMapFragmentSoftTransparentShadow'),
  () => import('@babylonjs/core/Shaders/fxaa.vertex'), () => import('@babylonjs/core/Shaders/fxaa.fragment'),
  () => import('@babylonjs/core/Misc/dumpTools.pure'), // every texture drawn into asks for it
];

const MAKE = {
  ground: () => new Worker(new URL('./groundWorker.ts', import.meta.url), { type: 'module' }),
  photo: () => new Worker(new URL('./photoWorker.ts', import.meta.url), { type: 'module' }),
  png: () => new Worker(new URL('./pngWorker.ts', import.meta.url), { type: 'module' }),
  airliner: () => new Worker(new URL('./airlinerWorker.ts', import.meta.url), { type: 'module' }),
};
type Work = keyof typeof MAKE;
/** Started in the menu, until they are taken. */
const spare = new Map<Work, Worker>(), taken = new Set<Work>();
/** A worker for this: the one started in the menu, or a new one. */
export function takeWorker(work: Work): Worker {
  const one = spare.get(work);
  spare.delete(work);
  taken.add(work);
  return one ?? MAKE[work]();
}
function startWorker(work: Work) {
  if (taken.has(work) || spare.has(work)) return;
  const one = MAKE[work]();
  spare.set(work, one);
  one.onerror = () => spare.delete(work); // the flight tries again
}

const idle = () => new Promise<void>((next) => { if ('requestIdleCallback' in globalThis) requestIdleCallback(() => next(), { timeout: 1000 }); else setTimeout(next, 50); });
let loading = false;
/** One piece after the other, when the page has nothing else to do. What fails, the flight asks for itself. */
export async function loadFlightCode(): Promise<void> {
  if (loading) return;
  loading = true;
  for (const shader of SHADERS) {
    await idle();
    await shader().catch(() => { loading = false; }); // the next time the menu is up it is tried again
  }
  for (const work of Object.keys(MAKE) as Work[]) {
    await idle();
    startWorker(work);
  }
}
