// A picture of what is on the screen, for a bug report: the 3D view as it draws its next frame, and the page over it. A page may
// not photograph itself, so its elements are copied with their styles into an SVG picture and that is drawn (foreignObject).
// Where the browser refuses that (Safari), the 3D view alone.
import { logLine } from './bugLog';

/** Longest side of the picture, pixels. */
const MOST = 2560;
/** For the next frame: a view that stopped (a lost graphics context) draws none. */
const FRAME_MS = 700;

/** WebGL clears a canvas once shown: it can only be copied right after its frame is drawn. */
async function copyOfView(canvas: HTMLCanvasElement): Promise<HTMLCanvasElement | undefined> {
  const { EngineStore } = await import('@babylonjs/core/Engines/engineStore');
  const scenes = EngineStore.Instances.find((e) => e.getRenderingCanvas() === canvas)?.scenes.filter((s) => !s.isDisposed) ?? [];
  const copy = document.createElement('canvas');
  copy.width = canvas.width;
  copy.height = canvas.height;
  const draw = () => copy.getContext('2d')?.drawImage(canvas, 0, 0);
  if (!scenes.length) { draw(); return copy; } // a 2D canvas
  return new Promise((resolve) => {
    let copying = false;
    const done = (drawn: boolean) => {
      clearTimeout(late);
      for (const [scene, observer] of watched) scene.onAfterRenderObservable.remove(observer);
      if (drawn) draw();
      resolve(drawn ? copy : undefined);
    };
    const late = setTimeout(() => done(false), FRAME_MS);
    // The microtask runs once the whole frame is drawn (every scene, every camera), and before the browser shows it.
    const watched = scenes.map((scene) => [scene, scene.onAfterRenderObservable.add(() => {
      if (!copying) queueMicrotask(() => done(true));
      copying = true;
    })] as const);
  });
}

const dataUrls = new Map<string, Promise<string>>();
/** A file as a data: address, the only kind an SVG picture may use. */
function inlined(url: string): Promise<string> {
  let found = dataUrls.get(url);
  if (!found) {
    found = fetch(url).then((r) => r.blob()).then((blob) => new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(reader.error ?? new Error(url));
      reader.readAsDataURL(blob);
    })).catch(() => 'data:,');
    dataUrls.set(url, found);
  }
  return found;
}

const URLS = /url\((["']?)(?!data:|#)([^"')]+)\1\)/g;
async function withInlined(css: string, base: string): Promise<string> {
  const urls = [...new Set([...css.matchAll(URLS)].map((m) => m[2]))];
  const data = new Map(await Promise.all(urls.map(async (url) => [url, await inlined(new URL(url, base).href)] as const)));
  return css.replace(URLS, (_all, _quote, url: string) => `url("${data.get(url)}")`);
}

async function pageStyles(): Promise<string> {
  const loaded = new Set([...document.fonts].filter((f) => f.status === 'loaded').map((f) => `${f.family.replace(/["']/g, '')} ${f.weight} ${f.unicodeRange}`));
  const parts: Promise<string>[] = [];
  for (const sheet of document.styleSheets) {
    let rules: CSSRuleList;
    try { rules = sheet.cssRules; } catch { continue; } // another site's
    const base = sheet.href ?? document.baseURI;
    for (const rule of rules) {
      if (rule instanceof CSSFontFaceRule) {
        const of = (name: string) => rule.style.getPropertyValue(name).replace(/["']/g, '');
        if (!loaded.has(`${of('font-family')} ${of('font-weight') || 'normal'} ${of('unicode-range') || 'U+0-10FFFF'}`)) continue;
      }
      parts.push(withInlined(rule.cssText, base));
    }
  }
  return (await Promise.all(parts)).join('\n').replaceAll(':root', 'html');
}

/** The page as it is now, without what is private: the copy changes no more, however long the rest takes. */
function copyOfPage(view: HTMLCanvasElement | null) {
  const root = document.documentElement.cloneNode(true) as HTMLElement;
  const from = [document.documentElement, ...document.documentElement.querySelectorAll<HTMLElement>('*')];
  const to = [root, ...root.querySelectorAll<HTMLElement>('*')];
  const canvases: [HTMLCanvasElement, HTMLElement][] = [];
  for (const [i, el] of from.entries()) {
    const copy = to[i];
    if (el instanceof HTMLCanvasElement) canvases.push([el, copy]);
    else if (el instanceof HTMLInputElement) {
      const hidden = ['email', 'password'].includes(el.type) || el.hasAttribute('data-private');
      copy.setAttribute('value', hidden ? '•'.repeat(el.value.length) : el.value);
      copy.toggleAttribute('checked', el.checked);
    } else if (el instanceof HTMLTextAreaElement) copy.textContent = el.value;
    else if (el instanceof HTMLOptionElement) copy.toggleAttribute('selected', el.selected);
    if (el.scrollTop || el.scrollLeft) {
      for (const child of copy.children) if ('style' in child) (child as HTMLElement).style.translate = `${-el.scrollLeft}px ${-el.scrollTop}px`;
    }
  }
  for (const el of root.querySelectorAll<HTMLElement>('[data-private]')) el.textContent = '•••';
  for (const el of root.querySelectorAll('script, link, style, title, meta, video, audio, iframe, [data-bug-ui]')) el.remove();
  return { root, main: view, others: canvases.filter(([canvas]) => canvas !== view) };
}

async function drawPage({ root, others }: ReturnType<typeof copyOfPage>, width: number, height: number): Promise<HTMLImageElement> {
  const [styles] = await Promise.all([
    pageStyles(),
    ...[...root.querySelectorAll('img')].map(async (img) => { if (img.getAttribute('src')) img.setAttribute('src', await inlined(new URL(img.getAttribute('src')!, document.baseURI).href)); }),
    ...[...root.querySelectorAll('image')].map(async (img) => {
      const href = img.getAttribute('href');
      if (href && !href.startsWith('data:')) img.setAttribute('href', await inlined(new URL(href, document.baseURI).href));
    }),
    ...[...root.querySelectorAll<HTMLElement>('[style*="url("]')].map(async (el) => { el.setAttribute('style', await withInlined(el.getAttribute('style')!, document.baseURI)); }),
    ...others.map(async ([canvas, copy]) => {
      const picture = await copyOfView(canvas), img = document.createElement('img');
      for (const { name, value } of canvas.attributes) if (name !== 'width' && name !== 'height') img.setAttribute(name, value);
      img.style.width = `${canvas.clientWidth}px`;
      img.style.height = `${canvas.clientHeight}px`;
      if (picture) img.src = picture.toDataURL('image/png');
      copy.replaceWith(img);
    }),
  ]);
  const style = document.createElement('style');
  // The 3D view is drawn under this picture. Animations would start again, most of them from nothing.
  style.textContent = `${styles}\nhtml, body { background: transparent !important; } *, *::before, *::after { animation: none !important; transition: none !important; }`;
  root.querySelector('head')!.append(style);
  const page = new XMLSerializer().serializeToString(root);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%">${page}</foreignObject></svg>`;
  const image = new Image();
  // Not a blob: address: Chrome lets no canvas be read that such a picture was drawn on.
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();
  return image;
}

/** Takes the copy of the page at once; the picture itself is ready a moment later. */
export async function screenPicture(): Promise<HTMLCanvasElement> {
  const view = document.querySelector<HTMLCanvasElement>('#app > canvas');
  const page = copyOfPage(view), { innerWidth: width, innerHeight: height } = window;
  const scale = Math.min(devicePixelRatio, MOST / Math.max(width, height));
  const make = () => {
    const out = document.createElement('canvas');
    out.width = Math.round(width * scale);
    out.height = Math.round(height * scale);
    const to = out.getContext('2d')!;
    to.fillStyle = getComputedStyle(document.documentElement).backgroundColor;
    to.fillRect(0, 0, out.width, out.height);
    return { out, to };
  };
  const [drawn, over] = await Promise.all([
    view ? copyOfView(view) : undefined,
    drawPage(page, width, height).catch((err: unknown) => { logLine('warn', 'bug report: the page could not be drawn', err); return undefined; }),
  ]);
  const under = make();
  if (drawn) under.to.drawImage(drawn, 0, 0, under.out.width, under.out.height);
  if (!over) return under.out;
  const whole = make();
  whole.to.drawImage(under.out, 0, 0);
  whole.to.drawImage(over, 0, 0, whole.out.width, whole.out.height);
  try {
    whole.to.getImageData(0, 0, 1, 1); // throws where the browser lets no page picture be read (Safari)
    return whole.out;
  } catch {
    logLine('warn', 'bug report: this browser pictures the 3D view only');
    return under.out;
  }
}
