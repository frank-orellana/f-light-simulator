// Babylon writes into every shader how its mesh's index buffer is read by a WebGPU shader that fetches its own vertices. Nothing
// we draw does, yet the same shader was made twice for meshes with few and with many points: four at Boston, 0.2 s of Firefox's
// one thread for them, which the menu's aircraft waits for.
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';

const UNUSED = /^#define VERTEX_PULLING_(?:USE_INDEX_BUFFER|INDEX_BUFFER_32BITS)\b.*\n?/gm;
export const withoutUnused = (defines: string) => defines.includes('#define USE_VERTEX_PULLING') ? defines : defines.replace(UNUSED, '');

export function shareShaders(engine: AbstractEngine) {
  const make = engine.createEffect.bind(engine) as (...all: unknown[]) => never;
  engine.createEffect = (name: unknown, options: unknown, ...rest: unknown[]) => {
    const asked = options as { defines?: string | null };
    if (asked.defines) asked.defines = withoutUnused(asked.defines);
    return make(name, options, ...rest);
  };
}
