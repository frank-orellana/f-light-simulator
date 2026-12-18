// One tooltip for the whole page: any element with data-tip shows it on hover (as the old tool did).
export function installTooltips(): void {
  const tip = document.createElement('div');
  tip.id = 'tip';
  document.body.appendChild(tip);
  let target: Element | null = null;
  const place = (e: MouseEvent) => {
    const w = tip.offsetWidth, h = tip.offsetHeight;
    let x = e.clientX + 12, y = e.clientY + 14;
    if (x + w + 10 > innerWidth) x = Math.max(8, e.clientX - w - 12);
    if (y + h + 10 > innerHeight) y = Math.max(8, e.clientY - h - 12);
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  };
  const hide = () => { target = null; tip.classList.remove('on'); };
  document.addEventListener('mouseover', (e) => {
    const el = (e.target as Element).closest?.('[data-tip]');
    const text = el?.getAttribute('data-tip');
    if (!el || !text) return hide();
    if (el === target) return;
    target = el;
    tip.textContent = text;
    tip.classList.add('on');
    place(e);
  });
  document.addEventListener('mousemove', (e) => {
    if (!target) return;
    if (!target.isConnected) return hide();
    place(e);
  });
  document.addEventListener('mousedown', hide);
}
