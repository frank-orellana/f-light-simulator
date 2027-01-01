// Temporary: every screen, by keyboard alone and by a gamepad alone, and what is cut, overlaps or is small. node uiWalk.ts <lang> <width>x<height> [words]
import { defaultProfile, type Profile } from '@f-light/core/profile';
import type { Page } from 'playwright';
import { devServer, launch, withoutWorld } from './game.ts';

const [lang, size, only = ''] = process.argv.slice(2), [width, height] = size.split('x').map(Number), phone = Math.min(width, height) < 500;
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const server = await devServer(), browser = await launch(true);

function pretend() {
  Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
  const page = globalThis as unknown as { __axes: number[]; __down: number[]; __padOn: boolean };
  page.__axes = [0, 0, 0, 0]; page.__down = [];
  navigator.sendBeacon = () => true;
  navigator.getGamepads = () => (page.__padOn === false ? [] : [{
    id: 'Xbox 360 Controller (XInput STANDARD GAMEPAD)', index: 0, mapping: 'standard', connected: true, timestamp: performance.now(), axes: [...page.__axes],
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: page.__down.includes(i), touched: false, value: page.__down.includes(i) ? 1 : 0 })),
  }]) as unknown as Gamepad[];
}
/** In the page: what this looks with. */
function tools() {
  const INTERACTIVE = 'button, a[href], input:not([type=hidden]), select, textarea, summary, [role=slider], [tabindex]:not([tabindex="-1"])';
  const seen = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true }); };
  const layer = () => {
    const modals = [...document.querySelectorAll('[aria-modal=true], .welcome [role=dialog]')].filter(seen);
    return modals.at(-1) ?? [...document.querySelectorAll('.start')].find(seen) ?? document.body;
  };
  const clean = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 70);
  const nameOf = (el: Element) => clean(el.getAttribute('aria-label') ?? (el as HTMLElement).innerText ?? '') || (el as HTMLInputElement).placeholder || el.tagName.toLowerCase() + (el.className ? `.${String(el.className).split(' ')[0]}` : '');
  const where = (el: Element) => { const out: string[] = []; for (let e: Element | null = el; e && out.length < 4 && e !== document.body; e = e.parentElement) out.unshift(e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className ? `.${e.className.trim().split(/\s+/).join('.')}` : '')); return out.join('>'); };
  let ids = 0;
  const idOf = (el: Element) => { const e = el as HTMLElement; e.dataset.walk ??= String(++ids); return e.dataset.walk; };
  const controls = () => [...layer().querySelectorAll<HTMLElement>(INTERACTIVE)].filter((el) => seen(el) && !(el as HTMLButtonElement).disabled && !el.closest('[inert]'));
  const scrolls = (el: Element, axis: 'x' | 'y') => { const s = getComputedStyle(el), o = axis === 'x' ? s.overflowX : s.overflowY; return (o === 'auto' || o === 'scroll') && (axis === 'x' ? el.scrollWidth > el.clientWidth + 1 : el.scrollHeight > el.clientHeight + 1); };
  const texts = () => {
    const out: { el: Element; rects: DOMRect[]; text: string }[] = [], walk = document.createTreeWalker(layer(), NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const el = node.parentElement;
      if (!el || !node.textContent?.trim() || !seen(el) || el.closest('option, svg, style, script')) continue;
      const range = document.createRange(); range.selectNodeContents(node);
      const rects = [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 1);
      if (rects.length) out.push({ el, rects, text: clean(node.textContent) });
    }
    return out;
  };
  const audit = () => {
    const found: { kind: string; text: string; where: string; id: string; note: string }[] = [], root = layer(), all = texts();
    const add = (kind: string, el: Element, text: string, note: string) => { if (!found.some((f) => f.kind === kind && f.id === idOf(el))) found.push({ kind, text, where: where(el), id: idOf(el), note }); };
    for (const { el, rects, text } of all) {
      for (const r of rects) {
        let freeX = false, freeY = false;
        for (let e: Element | null = el; e; e = e.parentElement) {
          const s = getComputedStyle(e), b = e.getBoundingClientRect();
          if (scrolls(e, 'x')) freeX = true;
          if (scrolls(e, 'y')) freeY = true;
          const clipsX = s.overflowX !== 'visible', clipsY = s.overflowY !== 'visible';
          if (!freeX && clipsX && (r.right > b.right + 2 || r.left < b.left - 2)) { add('cut', el, text, `sideways by ${Math.round(Math.max(r.right - b.right, b.left - r.left))} px in ${where(e).split('>').at(-1)}`); break; }
          if (!freeY && clipsY && (r.bottom > b.bottom + 3 || r.top < b.top - 3)) { add('cut', el, text, `in height by ${Math.round(Math.max(r.bottom - b.bottom, b.top - r.top))} px in ${where(e).split('>').at(-1)}`); break; }
          if (s.position === 'fixed') break;
        }
        if (!freeX && (r.right > innerWidth + 2 || r.left < -2)) add('cut', el, text, 'beyond the side of the screen');
        if (!freeY && (r.bottom > innerHeight + 2 || r.top < -2) && document.documentElement.scrollHeight <= innerHeight + 2) add('cut', el, text, 'beyond the top or bottom of the screen');
      }
    }
    const boxes = all.flatMap((t) => t.rects.map((rect) => {
      let { left, right, top, bottom } = rect;
      for (let e: Element | null = t.el; e; e = e.parentElement) {
        const s = getComputedStyle(e), b = e.getBoundingClientRect();
        if (s.overflowX !== 'visible') { left = Math.max(left, b.left); right = Math.min(right, b.right); }
        if (s.overflowY !== 'visible') { top = Math.max(top, b.top); bottom = Math.min(bottom, b.bottom); }
        if (s.position === 'fixed') break;
      }
      return { ...t, r: { left, right, top, bottom, width: right - left, height: bottom - top } };
    })).filter(({ r }) => r.width > 1 && r.height > 1);
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (w < 3 || h < 4 || w * h < 0.12 * Math.min(a.r.width * a.r.height, b.r.width * b.r.height)) continue;
      const x = Math.max(a.r.left, b.r.left) + w / 2, y = Math.max(a.r.top, b.r.top) + h / 2;
      if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
      const stack = document.elementsFromPoint(x, y).filter((e) => root.contains(e));
      if (!stack.some((e) => e.contains(a.el) || a.el.contains(e)) || !stack.some((e) => e.contains(b.el) || b.el.contains(e))) continue;
      // One under the other's own solid box is hidden there, not mixed with it: said all the same, as covered.
      add('overlap', a.el, a.text, `with "${b.text}" (${where(b.el).split('>').at(-1)})`);
    }
    for (const el of controls()) {
      const r = el.getBoundingClientRect(), label = el.closest('label')?.getBoundingClientRect();
      let w = Math.max(r.width, label?.width ?? 0), h = Math.max(r.height, label?.height ?? 0);
      for (const part of ['::before', '::after']) { // a bigger target to tap, drawn nowhere
        const p = getComputedStyle(el, part);
        if (p.content !== 'none' && p.position === 'absolute' && parseFloat(p.width) > 0) { w = Math.max(w, parseFloat(p.width)); h = Math.max(h, parseFloat(p.height)); }
      }
      if (w < 43.5 || h < 43.5) add('small', el, nameOf(el), `${Math.round(w)} x ${Math.round(h)}`);
    }
    return found;
  };
  const modal = () => layer().matches('[aria-modal=true], .welcome [role=dialog]');
  const focused = () => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return { id: '', name: 'nothing', inside: !modal(), marked: true, view: true };
    const s = getComputedStyle(el), r = el.getBoundingClientRect();
    const marked = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none';
    return { id: idOf(el), name: nameOf(el), inside: layer().contains(el) || !modal() || !!el.closest('.bug'), marked, view: r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth };
  };
  const box = (ids: string[]) => {
    for (const old of document.querySelectorAll('.walk-box')) old.remove();
    const els = ids.map((id) => document.querySelector(`[data-walk="${id}"]`)).filter((e) => !!e);
    els[0]?.scrollIntoView({ block: 'center', inline: 'nearest' });
    for (const el of els) {
      const r = el.getBoundingClientRect(), b = document.createElement('div');
      b.className = 'walk-box';
      b.style.cssText = `position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #ff2040;border-radius:3px;left:${r.left - 3}px;top:${r.top - 3}px;width:${r.width + 6}px;height:${r.height + 6}px;box-sizing:border-box`;
      document.body.append(b);
    }
    const r = els[0]?.getBoundingClientRect();
    return r && { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };
  Object.assign(globalThis, { __walk: {
    audit, focused, box, modal, list: () => controls().map((el) => ({ id: idOf(el), name: nameOf(el), where: where(el).split('>').slice(-2).join('>') })),
    focus: (id: string) => { document.querySelector<HTMLElement>(`[data-walk="${id}"]`)?.focus(); }, title: () => where(layer()).split('>').at(-1) + ' ' + clean(layer().querySelector('h1, h2')?.textContent ?? ''),
  } });
}
const walk = <T>(page: Page, name: string, arg?: unknown) => page.evaluate(([n, a]) => (globalThis as unknown as { __walk: Record<string, (x: unknown) => unknown> }).__walk[n as string](a), [name, arg] as const) as Promise<T>;
const frames = (page: Page, n = 2) => page.evaluate((count) => new Promise<void>((done) => { let left = count; const step = () => { if (left-- > 0) requestAnimationFrame(step); else done(); }; step(); }), n);
const padPress = async (page: Page, button: number) => {
  await page.evaluate((b) => { (globalThis as unknown as { __down: number[] }).__down = [b]; }, button);
  await frames(page);
  await page.evaluate(() => { (globalThis as unknown as { __down: number[] }).__down = []; });
  await frames(page);
};
type Focus = { id: string; name: string; inside: boolean; marked: boolean; view: boolean };
type Control = { id: string; name: string; where: string };
type Found = { kind: string; text: string; where: string; id: string; note: string };

let pictures = 0;
async function picture(page: Page, name: string, ids: string[]) {
  const at = await walk<{ x: number; y: number } | undefined>(page, 'box', ids);
  await page.waitForTimeout(50);
  const w = Math.min(width, 1000), h = Math.min(height, 620), x = Math.max(0, Math.min(width - w, (at?.x ?? 0) - w / 2)), y = Math.max(0, Math.min(height - h, (at?.y ?? 0) - h / 2));
  const shot = await page.screenshot({ type: 'jpeg', quality: 55, ...(!phone && { clip: { x, y, width: w, height: h } }) });
  await walk(page, 'box', []);
  const text = shot.toString('base64'), id = `${lang}-${size}-${String(++pictures).padStart(3, '0')}`;
  console.log(`PICTURE ${id} ${name}`);
  for (let i = 0; i < text.length; i += 4000) console.log(`PIC ${id} ${text.slice(i, i + 4000)}`);
  return id;
}
const say = (what: object) => { console.log(`FOUND ${JSON.stringify({ lang, size, ...what })}`); };

async function keys(page: Page, screen: string) {
  const all = await walk<Control[]>(page, 'list'), first = await walk<Focus>(page, 'focused'), visited = new Map<string, Focus>(), outside: string[] = [], unmarked: string[] = [], away: string[] = [];
  let lost = 0;
  if (first.id) visited.set(first.id, first);
  for (let i = 0; i < Math.min(all.length + 12, 170); i++) {
    await page.keyboard.press('Tab');
    const now = await walk<Focus>(page, 'focused');
    if (!now.id) { lost++; if (lost > 2) break; continue; }
    if (visited.has(now.id) && (i > 2 || now.id !== first.id)) break;
    visited.set(now.id, now);
    if (!now.inside) outside.push(now.name);
    if (!now.marked) unmarked.push(now.name);
    if (!now.view) away.push(now.name);
  }
  const never = (await walk<Control[]>(page, 'list')).filter((c) => !visited.has(c.id) && all.some((a) => a.id === c.id));
  say({ screen, by: 'keyboard', controls: all.length, reached: visited.size, focusAtOpen: first.id ? first.name : 'nothing', insideAtOpen: first.inside, outside, unmarked, away, never: never.map((c) => `${c.name} [${c.where}]`) });
  if (never.length) await picture(page, `${screen}: not reached by Tab`, never.map((c) => c.id));
  if (outside.length) await picture(page, `${screen}: Tab leaves it for what is behind`, [[...visited.values()].find((f) => !f.inside)!.id]);
}
async function pad(page: Page, screen: string) {
  const all = await walk<Control[]>(page, 'list');
  await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); });
  const was = await walk<string>(page, 'title');
  for (const b of [13, 12]) await padPress(page, b);
  const first = await walk<Focus>(page, 'focused');
  if (!first.id) {
    await picture(page, `${screen}: the d-pad moves nothing`, []);
    const closes: Record<string, boolean> = {};
    for (const [name, b] of [['A', 0], ['B', 1], ['Start', 9]] as const) { await padPress(page, b); await page.waitForTimeout(300); closes[name] = await walk<string>(page, 'title') !== was; if (closes[name]) break; }
    say({ screen, by: 'gamepad', controls: all.length, reached: 0, never: ['all: the d-pad moves nothing'], changes: closes });
    return;
  }
  const visited = new Map([[first.id, first]]), queue = [first.id];
  while (queue.length && visited.size < 70) {
    const from = queue.shift()!;
    for (const b of [12, 13, 14, 15]) {
      await walk(page, 'focus', from);
      await padPress(page, b);
      const to = await walk<Focus>(page, 'focused');
      if (to.id && !visited.has(to.id)) { visited.set(to.id, to); queue.push(to.id); }
    }
  }
  const never = all.filter((c) => !visited.has(c.id));
  say({ screen, by: 'gamepad', controls: all.length, reached: visited.size, from: first.name, never: visited.size >= 70 ? [] : never.map((c) => `${c.name} [${c.where}]`), unmarked: [...visited.values()].filter((f) => !f.marked).map((f) => f.name) });
  if (never.length && visited.size < 70) await picture(page, `${screen}: not reached by the d-pad`, never.map((c) => c.id));
}
async function layout(page: Page, screen: string) {
  const found = await walk<Found[]>(page, 'audit');
  for (const kind of ['cut', 'overlap', 'small']) {
    const its = found.filter((f) => f.kind === kind);
    if (!its.length) continue;
    say({ screen, by: kind, count: its.length, list: its.slice(0, 40).map(({ text, where, note }) => `${text} | ${note} | ${where.split('>').slice(-2).join('>')}`) });
    if (kind === 'small') await picture(page, `${screen}: small`, its.map((f) => f.id));
    else for (const one of its.slice(0, 5)) await picture(page, `${screen}: ${kind}: ${one.text}: ${one.note}`, [one.id]);
  }
}

const click = async (page: Page, selector: string, nth = 0) => { await page.locator(selector).filter({ visible: true }).nth(nth).click({ timeout: 20_000 }); await page.waitForTimeout(400); };
const keeps = new Set<Page>(), NOTE = '.calibrate-prompt button'; // where the note on a new controller is left
const answered = async (page: Page) => {
  await page.locator('.start .pad-hints').waitFor({ timeout: 30_000 }).catch(() => console.log('no pad hints'));
  if (!keeps.has(page)) await page.locator(NOTE).filter({ visible: true }).nth(1).click({ timeout: 10_000 }).catch(() => console.log('no note'));
  else await page.locator(NOTE).first().waitFor();
};
const toModes = async (page: Page) => {
  await page.locator('.start').waitFor();
  await page.waitForTimeout(1200);
  await answered(page);
  if (!await page.locator('.start .modes').isVisible()) await click(page, '.start header button.icon');
  await page.locator('.start .modes').waitFor();
};
const mode = (nth: number) => async (page: Page) => { await toModes(page); await click(page, '.start .modes > button', nth); };
const settings = (tab: number) => async (page: Page) => { await toModes(page); await click(page, '.start header button.text:not(.back)'); await page.locator('.settings[role=dialog]').waitFor(); await click(page, '.settings [role=tab]', tab); };
const fly = (nth: number) => async (page: Page) => {
  await mode(nth)(page);
  await page.locator('.start .bar button.fly').last().click({ timeout: 60_000 });
  await page.locator('.start').waitFor({ state: 'detached', timeout: 120_000 });
  await page.locator('.race-loading').waitFor({ state: 'detached', timeout: 120_000 });
  await page.waitForTimeout(1500);
};
const flown = (then: (page: Page) => Promise<unknown>, nth = 1) => async (page: Page) => { await fly(nth)(page); await then(page); await page.waitForTimeout(700); };
const lessonOver = async (page: Page) => {
  await fly(0)(page);
  for (let i = 0; i < 60 && !await page.locator('.backdrop[role=dialog]').count(); i++) {
    await page.locator('.training-hud button').filter({ hasText: /^(Skip|Saltar|Omitir)/, visible: true }).first().click({ timeout: 4000 }).catch(() => {});
    await page.waitForTimeout(250);
  }
  await page.locator('.backdrop[role=dialog]').waitFor();
};
interface Screen { name: string; open(page: Page): Promise<unknown>; profile?: Partial<Profile>; note?: true }
const SCREENS: Screen[] = [
  { name: 'welcome', profile: { showWelcome: true }, open: (page) => page.locator('.welcome').waitFor() },
  { name: 'menu, flight modes', open: toModes },
  { name: 'menu, training', open: mode(0) },
  { name: 'menu, free flight', open: mode(1) },
  { name: 'menu, race', open: mode(2) },
  { name: 'menu, mission', open: mode(3) },
  { name: 'menu, maps', open: async (page) => { await mode(1)(page); await click(page, '.start .thumb button'); } },
  { name: 'menu, where to start', open: async (page) => { await mode(1)(page); await click(page, '.start .start-place'); await page.waitForTimeout(1500); } },
  { name: 'aircraft setup', open: async (page) => { await mode(1)(page); await click(page, '.start .configure'); await page.locator('.setup[role=dialog]').waitFor(); } },
  { name: 'aircraft setup, quad', profile: { flight: { aircraft: 'racer', mode: 'freeflight', map: 'town' } }, open: async (page) => { await mode(1)(page); await click(page, '.start .configure'); await page.locator('.setup[role=dialog]').waitFor(); } },
  ...['general', 'controls', 'graphics', 'flight display', 'account'].map((tab, i): Screen => ({ name: `settings, ${tab}`, open: settings(i) })),
  { name: 'controller setup', open: async (page) => { await settings(1)(page); await click(page, '.settings .main .card button.ctl'); await page.locator('.cs').waitFor(); } },
  { name: 'controller setup, guided', open: async (page) => { await settings(1)(page); await click(page, '.settings .main .card button.ctl'); await page.locator('.cs').waitFor(); await click(page, '.cs button.accent'); await page.locator('.gc').waitFor(); } },
  { name: 'flight display, edit layout', open: async (page) => { await settings(3)(page); await click(page, '.settings .main button.ctl:not(.seg *)', -1); } },
  { name: 'report a bug', open: async (page) => { await toModes(page); await page.keyboard.press('F9'); await page.locator('.bug .dlg').waitFor(); } },
  { name: 'flight, free', open: fly(1) },
  { name: 'flight, controls card', open: flown((page) => click(page, '.controls-help')) },
  { name: 'flight, paused', open: flown(async (page) => { await page.keyboard.press('Escape'); await page.locator('.start').waitFor(); }) },
  { name: 'flight, lesson', open: fly(0) },
  { name: 'flight, race', open: fly(2) },
  { name: 'flight, mission', open: fly(3) },
  { name: 'flight, free, quad', profile: { flight: { aircraft: 'racer', mode: 'freeflight', map: 'town' } }, open: fly(1) },
  { name: 'lesson, its result', open: lessonOver },
  { name: 'a new controller, over the menu', note: true, open: mode(1) },
  { name: 'a new controller, in flight', note: true, open: fly(1) },
  { name: 'a new controller, over a result', note: true, open: lessonOver },
];

async function play({ name, open, profile, note }: Screen) {
  const context = await browser.newContext({ viewport: { width, height }, locale: lang === 'es' ? 'es-ES' : 'en-US', userAgent: WINDOWS, hasTouch: phone, isMobile: phone }), page = await context.newPage();
  page.setDefaultTimeout(60_000);
  if (note) keeps.add(page);
  await page.addInitScript(pretend);
  await page.addInitScript(tools);
  const saved = { ...defaultProfile(), updatedAt: 1, showWelcome: false, language: lang, flight: { aircraft: 'cadet', mode: 'freeflight', map: 'marshfield' }, ...profile };
  await page.addInitScript((text) => { if (!localStorage.getItem('f-light.profile')) localStorage.setItem('f-light.profile', text); }, JSON.stringify(saved));
  await withoutWorld(page, server.url);
  await page.route('**/v1/auth/providers', (route) => route.fulfill({ json: { configured: true, emailPassword: true, emailOtp: true, google: true, steam: true }, headers: { 'access-control-allow-origin': server.url.replace(/\/$/, ''), 'access-control-allow-credentials': 'true', 'access-control-allow-headers': '*' } }));
  const started = Date.now();
  try {
    await page.goto(server.url);
    await open(page);
    await page.waitForTimeout(600);
    console.log(`SCREEN ${name}: ${await walk<string>(page, 'title')}`);
    if (lang === 'en') await picture(page, `${name}: as it opens`, []);
    await layout(page, name);
    await keys(page, name);
    await page.evaluate(() => { scrollTo(0, 0); });
    await pad(page, name);
  } catch (e) {
    console.log(`NOT OPENED ${name}: ${String(e).split('\n').slice(0, 3).join(' | ')}`);
    await picture(page, `${name}: not opened`, []).catch(() => {});
  }
  console.log(`DONE ${name} ${Math.round((Date.now() - started) / 1000)} s`);
  await context.close();
}
const todo = SCREENS.filter((s) => !only || s.name.includes(only));
// Two at a time: GitHub's computers have four cores, and no graphics card.
await Promise.all([0, 1].map(async () => { for (let s = todo.shift(); s; s = todo.shift()) await play(s); }));
await browser.close();
server.close();
process.exit(0);
