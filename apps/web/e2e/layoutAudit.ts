// In the page, for layouts.ts: what is cut off, covered, overlaps or is small on the screen in front, and its controls.
// auditTools runs in the page alone: nothing of this file is there but what is inside it.

export interface Fault { kind: 'cut' | 'overlaps' | 'covered' | 'small'; where: string; id: string; what: string }
export interface Control { id: string; where: string; what: string; slides: boolean }
export interface AuditTools {
  audit(): Fault[];
  /** The controls of the screen in front: the topmost window, or else the start menu with the strip along the bottom, or else the flight. */
  controls(): Control[];
  /** The one with the focus, if it has it. */
  focused(): Control | undefined;
  focus(id: string): void;
  /** Frames drawn round these, for a picture. */
  mark(ids: string[]): void;
}

export function auditTools() {
  const CONTROL = 'button, a[href], input:not([type=hidden]), select, textarea, summary, [role=slider], [tabindex]:not([tabindex="-1"])';
  /** Less is rounding, or a letter's empty edge. */
  const SIDE = 2, HEIGHT = 3;
  const FINGER = 43.5;
  const inSight = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true }); };
  const front = () => [...document.querySelectorAll('[aria-modal=true]')].filter(inSight).at(-1) ?? [...document.querySelectorAll('.start')].find(inSight) ?? document.body;
  /** The strip along the bottom (BottomStrip.vue) is worked as a part of the menu, and shortens it. */
  const fronts = () => { const one = front(), strip = document.querySelector('section.strip'); return strip && inSight(strip) && one.matches('.start') ? [one, strip] : [one]; };
  const clean = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 60);
  const tag = (el: Element) => el.tagName.toLowerCase() + (typeof el.className === 'string' ? el.className : '').trim().split(/\s+/).filter((c) => c && !/^(on|hot|selected|active|ok|seen)$/.test(c)).map((c) => `.${c}`).join('');
  /** The same for each of a list, in every language and state: what the known faults are listed by. */
  const where = (el: Element) => (el.parentElement && el.parentElement !== document.body ? `${tag(el.parentElement)} > ` : '') + tag(el);
  let ids = 0;
  const idOf = (el: Element) => ((el as HTMLElement).dataset.audit ??= String(++ids));
  const sayOf = (el: Element) => clean(el.getAttribute('aria-label') ?? (el as HTMLElement).innerText ?? '') || tag(el);

  const styles = new Map<Element, CSSStyleDeclaration>();
  const style = (el: Element) => { let s = styles.get(el); if (!s) styles.set(el, s = getComputedStyle(el)); return s; };
  const clips = (el: Element, way: 'X' | 'Y') => style(el)[`overflow${way}`] !== 'visible';
  const scrolls = (el: Element, way: 'X' | 'Y') => /auto|scroll/.test(style(el)[`overflow${way}`])
    && (way === 'X' ? el.scrollWidth > el.clientWidth + 1 : el.scrollHeight > el.clientHeight + 1);

  interface Box { left: number; right: number; top: number; bottom: number }
  const width = (b: Box) => b.right - b.left, height = (b: Box) => b.bottom - b.top;
  /** What is left of a box inside all that clip it, and the screen. */
  function shownPart(el: Element, { left, right, top, bottom }: Box): Box {
    for (let e: Element | null = el; e; e = e.parentElement) {
      const b = e.getBoundingClientRect();
      if (clips(e, 'X')) { left = Math.max(left, b.left); right = Math.min(right, b.right); }
      if (clips(e, 'Y')) { top = Math.max(top, b.top); bottom = Math.min(bottom, b.bottom); }
      if (style(e).position === 'fixed') break;
    }
    return { left: Math.max(0, left), right: Math.min(innerWidth, right), top: Math.max(0, top), bottom: Math.min(innerHeight, bottom) };
  }
  const shows = (b: Box) => width(b) > 1 && height(b) > 1;
  const related = (a: Element, b: Element) => a.contains(b) || b.contains(a);
  /** One stays at the edge of the box that the other scrolls in: it is only ever over it for a while. */
  const pinned = (over: Element, under: Element) => {
    let sticky: Element | null = over;
    while (sticky && style(sticky).position !== 'sticky') sticky = sticky.parentElement;
    return !!sticky && !sticky.contains(under) && !!sticky.parentElement?.contains(under);
  };

  interface Text { el: Element; box: Box; text: string }
  function texts(root: Element): Text[] {
    const out: Text[] = [], walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const el = node.parentElement;
      if (!el || !node.textContent?.trim() || el.closest('option, svg, style, script') || !inSight(el)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const box of range.getClientRects()) if (box.width > 1 && box.height > 1) out.push({ el, box, text: clean(node.textContent) });
    }
    return out;
  }
  /** Out of the box it is in, with nothing that scrolls to get it; the words of why. */
  function cutBy({ el, box }: Text): string | undefined {
    let freeX = false, freeY = false;
    for (let e: Element | null = el; e; e = e.parentElement) {
      const b = e.getBoundingClientRect();
      freeX ||= scrolls(e, 'X');
      freeY ||= scrolls(e, 'Y');
      const x = Math.max(box.right - b.right, b.left - box.left), y = Math.max(box.bottom - b.bottom, b.top - box.top);
      if (!freeX && clips(e, 'X') && x > SIDE) return `${Math.round(x)} px sideways`;
      if (!freeY && clips(e, 'Y') && y > HEIGHT) return `${Math.round(y)} px in height`;
      if (style(e).position === 'fixed') break;
    }
    if (!freeX && (box.right > innerWidth + SIDE || box.left < -SIDE)) return 'beyond the side of the screen';
    if (!freeY && (box.bottom > innerHeight + SIDE || box.top < -SIDE)) return 'beyond the top or bottom of the screen';
    return undefined;
  }
  /** A number or a list's choice wider than its field: no text of the page, so measured apart. */
  const pen = document.createElement('canvas').getContext('2d')!;
  function fieldCut(el: Element): string | undefined {
    const field = el instanceof HTMLSelectElement || (el instanceof HTMLInputElement && /^(number|text|email)$/.test(el.type)) ? el : undefined;
    if (!field) return undefined;
    const s = style(field);
    const words = field instanceof HTMLSelectElement ? field.selectedOptions[0]?.text ?? '' : field.value;
    pen.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    const sides = [s.paddingLeft, s.paddingRight, s.borderLeftWidth, s.borderRightWidth].reduce((sum, v) => sum + parseFloat(v), 0);
    const arrow = field instanceof HTMLSelectElement && s.appearance !== 'none' ? 18 : 0; // Chromium's own arrow
    const over = pen.measureText(words).width + sides + arrow - field.getBoundingClientRect().width;
    return over > SIDE ? `${Math.round(over)} px of "${clean(words)}"` : undefined;
  }

  /** Not the view of the flight, which everything lies over, though it takes the focus. */
  const controlsIn = (root: Element) => [...root.querySelectorAll<HTMLElement>(CONTROL)].filter((el) => !el.matches('canvas') && inSight(el) && !(el as HTMLButtonElement).disabled && !el.closest('[inert]'));
  /** As large as a finger finds it: its label counts, and an invisible part that makes it larger. */
  function target(el: Element) {
    let w = 0, h = 0;
    for (const part of [el, el.closest('label')]) {
      if (!part) continue;
      const r = part.getBoundingClientRect();
      w = Math.max(w, r.width); h = Math.max(h, r.height);
    }
    for (const part of ['::before', '::after']) {
      const s = getComputedStyle(el, part);
      if (s.content !== 'none' && s.position === 'absolute' && parseFloat(s.width) > 0) { w = Math.max(w, parseFloat(s.width)); h = Math.max(h, parseFloat(s.height)); }
    }
    return { w, h };
  }
  /** Painted there: not only an invisible, larger target. */
  function paints(top: Element, under: Element, x: number, y: number) {
    for (let e: Element | null = top; e && !e.contains(under); e = e.parentElement) {
      const r = e.getBoundingClientRect(), alpha = /rgba?\((?:[\d.]+,\s*){3}([\d.]+)\)/.exec(style(e).backgroundColor)?.[1];
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom && style(e).backgroundColor !== 'transparent' && (alpha === undefined || Number(alpha) > 0.3)) return true;
    }
    return false;
  }

  function audit(): Fault[] {
    styles.clear();
    const roots = fronts(), found: Fault[] = [];
    const add = (kind: Fault['kind'], el: Element, what: string) => { if (!found.some((f) => f.kind === kind && f.id === idOf(el))) found.push({ kind, where: where(el), id: idOf(el), what }); };
    const all = roots.flatMap(texts), controls = roots.flatMap(controlsIn);
    for (const one of all) {
      const how = cutBy(one);
      if (how) add('cut', one.el, `"${one.text}" by ${how}`);
    }
    for (const el of controls) {
      const how = fieldCut(el);
      if (how) add('cut', el, how);
      const { w, h } = target(el);
      if (w < FINGER || h < FINGER) add('small', el, `"${sayOf(el)}" ${Math.round(w)} x ${Math.round(h)}`);
    }
    // Over one another: words with words, controls with controls.
    const words = all.map((one) => ({ ...one, box: shownPart(one.el, one.box) })).filter(({ box }) => shows(box));
    // The layout editor's elements are there to be moved about, its toolbar too.
    const boxes = controls.filter((el) => !(el.matches('input') && el.closest('label')) && !el.matches('.osd.editing > .item, .osd.editing .radio')).map((el) => ({ el, text: sayOf(el), box: shownPart(el, el.getBoundingClientRect()) })).filter(({ box }) => shows(box));
    for (const [list, x, y] of [[words, 3, 4], [boxes, 3, 3]] as const) {
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        const w = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left), h = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
        if (w < x || h < y || related(a.el, b.el) || pinned(a.el, b.el) || pinned(b.el, a.el)) continue;
        if (w * h < 0.12 * Math.min(width(a.box) * height(a.box), width(b.box) * height(b.box)) && list === words) continue;
        add('overlaps', b.el, `"${b.text}" with "${a.text}"`);
      }
    }
    // Under something else: near its ends and in the middle.
    for (const { el, text, box } of [...words, ...boxes]) {
      const y = (box.top + box.bottom) / 2, x = [box.left + 3, (box.left + box.right) / 2, box.right - 3];
      for (const at of x) {
        const top = document.elementFromPoint(at, y);
        if (!top || related(top, el) || top.closest('label')?.contains(el) || pinned(top, el) || !paints(top, el, at, y)) continue;
        add('covered', el, `"${text}" by "${sayOf(top)}"`);
        break;
      }
    }
    return found;
  }

  const told = (el: HTMLElement): Control => ({ id: idOf(el), where: where(el), what: sayOf(el), slides: el.matches('select, input[type=range]') });
  const tools: AuditTools = {
    audit,
    controls: () => fronts().flatMap(controlsIn).map(told),
    focused() {
      const el = document.activeElement as HTMLElement | null;
      return el && el !== document.body && el.matches(CONTROL) ? told(el) : undefined;
    },
    focus(id) { document.querySelector<HTMLElement>(`[data-audit="${id}"]`)?.focus(); },
    mark(marked) {
      for (const old of document.querySelectorAll('.audit-mark')) old.remove();
      const els = marked.flatMap((id) => document.querySelector(`[data-audit="${id}"]`) ?? []);
      els[0]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      for (const el of els) {
        const r = el.getBoundingClientRect(), box = document.createElement('div');
        box.className = 'audit-mark';
        box.style.cssText = `position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #ff2040;border-radius:3px;box-sizing:border-box;left:${r.left - 3}px;top:${r.top - 3}px;width:${r.width + 6}px;height:${r.height + 6}px`;
        document.body.append(box);
      }
    },
  };
  Object.assign(globalThis, { __audit: tools });
}
