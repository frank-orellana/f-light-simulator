// Spatial keyboard/controller focus navigation inside a menu container.
// Moves focus to the nearest visible, enabled interactive element in direction (dx, dy).

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href]';

function visibleElements(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });
}

function center(el: HTMLElement) {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** Focuses the primary or selected control inside root if nothing inside it has focus yet. */
export function ensureFocus(root: HTMLElement): HTMLElement | null {
  const active = document.activeElement as HTMLElement | null;
  if (active && root.contains(active) && visibleElements(root).includes(active)) return active;
  const preferred = root.querySelector<HTMLElement>('[aria-pressed="true"]:not(:disabled), .fly:not(:disabled)')
    ?? visibleElements(root)[0]
    ?? null;
  preferred?.focus();
  return preferred;
}

/**
 * Moves focus from the currently focused element in root along (dx, dy), where dx is right (+1)
 * or left (-1) and dy is down (+1) or up (-1). Returns true when focus landed on an element.
 * bar: a bar over root (UsageBar.vue), reached as if it lay between everything else and Fly.
 */
export function moveFocus(root: HTMLElement, dx: number, dy: number, bar?: HTMLElement): boolean {
  const active = document.activeElement as HTMLElement | null;
  const inBar = !!active && !!bar?.contains(active);
  if (inBar && dy > 0) {
    const fly = visibleElements(root).find((el) => el.matches('.fly'));
    fly?.focus();
    return !!fly;
  }
  const items = !inBar ? visibleElements(root) : dx ? visibleElements(bar!)
    : [active, ...visibleElements(root).filter((el) => !el.matches('.fly') && center(el).y < bar!.getBoundingClientRect().top)];
  if (!items.length) return false;
  if (!active || !items.includes(active)) {
    const first = ensureFocus(root);
    first?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    return !!first;
  }
  const from = center(active);
  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const el of items) {
    if (el === active) continue;
    const to = center(el);
    const vx = to.x - from.x;
    const vy = to.y - from.y;
    const along = vx * dx + vy * dy;
    if (along <= 2) continue;
    const cross = Math.abs(vx * dy - vy * dx);
    // Prefer controls aligned on the travel axis while still allowing diagonal jumps between panes.
    const score = along + cross * 2.4;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  if (bar && !inBar && (dy > 0 ? !active.matches('.fly') && (!best || best.matches('.fly')) : dy < 0 && active.matches('.fly'))) best = visibleElements(bar)[0] ?? best;
  if (!best) return false;
  best.focus();
  best.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  return true;
}
