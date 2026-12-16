import type { Effect } from '@babylonjs/core/Materials/effect';
import type { Scene } from '@babylonjs/core/scene';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh';

interface Bench {
  scene(): Scene;
  follow(): Promise<number>;
}

// Runs in the disposable profiling page. Keep the two probes separate from timing and sampling.
export async function submissions({ moving, fences }: { moving: boolean; fences: boolean }) {
  const bench = (globalThis as unknown as { __bench: Bench }).__bench;
  const scene = bench.scene(), engine = scene.getEngine();
  const gl = (engine as unknown as { _gl: WebGL2RenderingContext })._gl;
  const run = () => moving ? bench.follow() : new Promise<number>((resolve) => {
    let frames = 0;
    const observer = engine.onEndFrameObservable.add(() => {
      if (++frames === 240) {
        engine.onEndFrameObservable.remove(observer);
        resolve(frames);
      }
    });
  });
  if (fences) {
    if (!gl.fenceSync) return { unsupported: true };
    const samples: { interval: number; pending: boolean }[] = [];
    let fence: WebGLSync | null = null, last = 0;
    const start = engine.onBeginFrameObservable.add(() => {
      const now = performance.now();
      if (fence) {
        const state = gl.clientWaitSync(fence, 0, 0);
        gl.deleteSync(fence);
        fence = null;
        if (state !== gl.WAIT_FAILED) samples.push({ interval: now - last, pending: state === gl.TIMEOUT_EXPIRED });
      }
      last = now;
    });
    const end = engine.onEndFrameObservable.add(() => { fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); });
    try {
      const frames = await run();
      return { frames, samples, pending: samples.filter(s => s.pending).length };
    } finally {
      engine.onBeginFrameObservable.remove(start);
      engine.onEndFrameObservable.remove(end);
      if (fence) gl.deleteSync(fence);
    }
  }

  const counts = new Map<string, { name: string; draws: number; switches: number; matrices: number; repeated: number; uniforms: number; programs: number }>();
  function row(name: string) {
    if (!counts.has(name)) counts.set(name, { name, draws: 0, switches: 0, matrices: 0, repeated: 0, uniforms: 0, programs: 0 });
    return counts.get(name)!;
  }
  let current = row('(outside SubMesh.render)'), previous: ReturnType<SubMesh['getMaterial']> | undefined;
  const sub = scene.meshes.find(m => m.subMeshes?.length)!.subMeshes[0];
  const proto = Object.getPrototypeOf(sub) as SubMesh;
  const render = proto.render;
  proto.render = function (...args) {
    const parent = current, material = this.getMaterial();
    current = row(material?.name || '(unnamed)');
    if (previous !== material) current.switches++;
    previous = material;
    try { return render.apply(this, args); } finally { current = parent; }
  };
  // A location belongs to one linked program. Compare only single mat4 writes.
  const locations = new WeakMap<WebGLUniformLocation, string>();
  const uniforms = new Map<string, { material: string; name: string; writes: number; repeated: number }>();
  const lastMatrix = new WeakMap<WebGLUniformLocation, Float32Array>();
  type MatrixArgs = [WebGLUniformLocation | null, boolean, ArrayLike<number>, number?, number?];
  function checkMatrix([location, , data, start = 0, length = 0]: MatrixArgs) {
    if (!location) return;
    if ((length || data.length - start) !== 16) {
      lastMatrix.delete(location);
      return;
    }
    let previous = lastMatrix.get(location);
    let same = !!previous;
    if (!previous) lastMatrix.set(location, previous = new Float32Array(16));
    for (let i = 0; i < 16; i++) {
      const value = Math.fround(data[start + i]);
      if (!Object.is(previous[i], value)) same = false;
      previous[i] = value;
    }
    let name = locations.get(location);
    if (!name) {
      const effect = (engine as unknown as { _currentEffect?: Effect })._currentEffect;
      name = effect?.getUniformNames().find(key => effect.getUniform(key) === location) ?? '(unknown)';
      locations.set(location, name);
    }
    const key = JSON.stringify([current.name, name]);
    if (!uniforms.has(key)) uniforms.set(key, { material: current.name, name, writes: 0, repeated: 0 });
    const count = uniforms.get(key)!;
    count.writes++;
    if (same) {
      current.repeated++;
      count.repeated++;
    }
  }
  const restore: (() => void)[] = [];
  // Count actual WebGL calls, including those outside normal mesh submission.
  for (const key in gl) {
    const kind = key === 'useProgram' ? 'programs' : /^draw(Arrays|Elements)(Instanced)?$/.test(key) ? 'draws'
      : key === 'uniformMatrix4fv' ? 'matrices' : /^uniform(\d|Matrix)/.test(key) ? 'uniforms' : undefined;
    if (!kind) continue;
    const fn = Reflect.get(gl, key);
    const descriptor = Object.getOwnPropertyDescriptor(gl, key);
    restore.push(() => {
      if (descriptor) Object.defineProperty(gl, key, descriptor);
      else Reflect.deleteProperty(gl, key);
    });
    Reflect.set(gl, key, (...args: unknown[]) => {
      current[kind]++;
      if (kind === 'matrices') checkMatrix(args as MatrixArgs);
      return Reflect.apply(fn, gl, args);
    });
  }
  try {
    const frames = await run();
    const materials = [...counts.values()].sort((a, b) => b.draws - a.draws);
    return { frames, materials, uniforms: [...uniforms.values()].sort((a, b) => b.repeated - a.repeated) };
  } finally {
    proto.render = render;
    restore.forEach(undo => undo());
  }
}
