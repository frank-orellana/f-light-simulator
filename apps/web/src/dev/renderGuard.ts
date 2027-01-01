// Dev and preview builds, in the game and the tools (preview reports it as a warning, with no
// cause, as Vue leaves that out of builds; Telemetry in the controller app shows it): finds parts of the interface that render again and
// again, as when a page's template reads a value that changes every frame. It loads the computer
// and makes open dropdowns flicker, and nothing shows it. Each such component is named once in the
// console, with what set it off; `pnpm renders` visits the screens and fails on any.
// What is meant to follow such values says so: <Live> (ui/Live.vue) around the part that shows
// them, or `defineOptions({ live: true })` in a small component that only shows them.
import type { App, ComponentPublicInstance, DebuggerEvent } from 'vue';

/** More renders than this in each of SECONDS seconds in a row is a component that never rests. */
export const PER_SECOND = 15, SECONDS = 2;

export interface RenderReport { component: string; file?: string; perSecond: number; cause?: string; problem: 'renders' | 'select' }

interface Count { from: number; renders: number; busy: number; cause?: string }

declare global { var __renderReports: RenderReport[] | undefined }

const advice = {
  renders: 'Put what changes in <Live> (ui/Live.vue), or mark a small display component with defineOptions({ live: true }).',
  select: 'It holds a plain <select>, which flickers while open: use ui/Dropdown.vue, or move it out of <Live>.',
};

export function installRenderGuard(app: App, { now = () => performance.now(), report = (r: RenderReport) => {
  console.warn(`[render guard] ${r.component} renders ${r.perSecond} times a second${r.cause ? ` (last because of "${r.cause}")` : ''}. ${advice[r.problem]} ${r.file ?? ''}`);
} } = {}) {
  const counts = new WeakMap<object, Count>();
  const told = new Set<string>();
  const reports: RenderReport[] = globalThis.__renderReports = [];
  // Dragging a slider or a window's edge renders with every movement, as it should.
  let held = false;
  // So is what is pressed or changed answered: by what renders before the browser's next task. Forty settings changed one after
  // another by the try that plays them (e2e/screens.ts) took, on a slow moment of GitHub's, just long enough to look like no rest.
  let answering = false;
  if (typeof window !== 'undefined') {
    for (const done of ['click', 'input', 'change', 'keydown']) window.addEventListener(done, () => { answering = true; setTimeout(() => { answering = false; }); }, true);
    window.addEventListener('pointerdown', () => { held = true; }, true);
    for (const end of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(end, () => { held = false; }, true);
  }

  /** Whether the component's own part of the page has a plain <select>. */
  function ownSelect(vm: ComponentPublicInstance) {
    const el = vm.$el as Node | null; // a part with several roots starts at a text node
    const around = el?.nodeType === 1 ? el as Element : el?.parentElement;
    if (!around?.querySelectorAll) return false;
    return [around, ...Array.from(around.querySelectorAll('select'))].some((s) => s.nodeName === 'SELECT'
      && (s as unknown as { __vueParentComponent?: unknown }).__vueParentComponent === vm.$);
  }

  app.mixin({
    renderTriggered(this: ComponentPublicInstance, e: DebuggerEvent) {
      const count = counts.get(this.$);
      if (count?.busy && e.key !== undefined) count.cause = String(e.key); // only while it is under suspicion
    },
    updated(this: ComponentPublicInstance) {
      if (answering) return;
      const t = now();
      let count = counts.get(this.$);
      if (!count) counts.set(this.$, count = { from: t, renders: 0, busy: 0 });
      if (held) { count.from = t; count.renders = count.busy = 0; return; }
      const passed = (t - count.from) / 1000;
      if (passed < 1) { count.renders++; return; }
      const perSecond = Math.round(count.renders / passed);
      count.busy = perSecond > PER_SECOND ? count.busy + 1 : 0;
      count.from = t; count.renders = 1;
      if (count.busy < SECONDS) return;
      const options = this.$options as { live?: boolean; __name?: string; name?: string; __file?: string };
      const component = options.__name ?? options.name ?? 'A component';
      const problem = options.live ? 'select' : 'renders';
      const key = `${problem} ${options.__file ?? component}`;
      if (told.has(key) || (options.live && !ownSelect(this))) return;
      told.add(key);
      const found: RenderReport = { component, file: options.__file, perSecond, cause: count.cause, problem };
      reports.push(found);
      report(found);
    },
  });
}
